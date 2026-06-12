# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**词屿 (Lyric Isle)** — Windows 桌面悬浮歌词小工具（Electron），风格参考 macOS Dynamic Island。通过 Windows SMTC 读取网易云音乐 PC 端当前播放信息，从网易云 API 获取同步滚动歌词，带 Canvas 音乐律动可视化。

## Build & Development

```bash
npm install          # 安装依赖
npm start            # 启动 Electron 窗口（electron .）
npm run build:win    # 构建单个 exe（electron-builder → dist/词屿-Portable.exe）
node test-smtc.js    # 单独测试 SMTC PowerShell 查询是否正常
```

**打包说明**：
- 使用 `electron-builder`（`npm run build:win`），产物为单个 `词屿-Portable.exe`（~70MB）
- 需要 `ELECTRON_BUILDER_BINARIES_MIRROR=https://npmmirror.com/mirrors/electron-builder-binaries/`（已内置在 build:win 脚本中）避免 GitHub 不可达
- `signAndEditExecutable: false` 跳过 winCodeSign（避免 macOS symlink 解压失败问题），exe 使用默认图标
- `electronDist: "node_modules/electron/dist"` 使用本地 Electron，避免从 GitHub 下载

## Architecture

```
main.js               # Electron 主进程：透明无边框窗口、SMTC 轮询、IPC、媒体控制、全局快捷键、系统托盘、窗口位置记忆、自动隐藏
preload.js            # contextBridge 暴露 bridge API 给渲染进程
scripts/
  build.js            # electron-packager 构建脚本
lib/
  smtc-query.ps1      # PowerShell 脚本，调用 WinRT API 读取 SMTC 媒体信息
  smtc-reader.js      # EventEmitter 封装，定时 spawn powershell 执行 smtc-query.ps1（setTimeout 链式轮询）
  smtc-control.ps1    # PowerShell 脚本，执行 SMTC 媒体控制（Play/Pause/Next/Previous）
  volume-query.ps1    # PowerShell 脚本，查询系统主音量/静音状态（Core Audio API COM）
  lrc-parser.js       # LRC 歌词解析（[mm:ss.ms]text 格式 → [{time, text}]）
  lru-cache.js        # LRU 缓存（Map 实现，用于歌词/封面缓存，上限 50）
  lyrics-fetcher.js   # 网易云音乐 API：搜索歌曲 + 获取歌词 + 下载封面
  qq-lyrics-fetcher.js # QQ 音乐 API（备选）：搜索歌曲 + 获取歌词 + 下载封面
  logger.js           # 文件日志（logs/app.log），含时间戳/级别/来源
renderer/
  index.html          # 岛屿 UI 结构 + 完整歌词弹窗
  styles.css          # 玻璃拟态样式 + 展开/收起动画 + 弹窗/音量条样式
  app.js              # 渲染进程逻辑：歌词同步、进度条、Visualizer 类（3 个实例）、封面颜色提取、歌词弹窗、音量显示
```

### 核心数据流

1. `SmtcReader._poll()` 每 1.2s spawn PowerShell 执行 `smtc-query.ps1`，获取当前 SMTC 歌曲信息（JSON）
2. 曲目变化时 `emit('track-change')` → main.js 先查网易云 API，失败则降级到 QQ 音乐 API
3. main.js 通过 `webContents.send('smtc:update')` 将数据（含歌词 + 封面图片 base64 data URL）推送到渲染进程
4. 渲染进程 `app.js` 更新 UI：歌词滚动、进度条、Canvas 可视化、封面颜色提取
5. 鼠标移入/移出通过 `setIgnoreMouseEvents` 控制穿透（收缩态穿透，悬停态可交互）

### 关键设计细节

- **客户端时间追踪**：SMTC 不提供可靠的时间线数据，渲染进程用 `Date.now()` 自行计时播放进度（`_trackStartTime` + `_trackBasePos`），SMTC tick 用于同步校正
- **SMTC 的 position 值不可靠**：tick 中只在 `data.position > 0` 时同步，避免覆盖本地时钟
- **歌词偏移**：支持 +0.1s/-0.1s 微调，分为"本首"（切歌重置）和"全局"（持久化）两种模式
- **三种可视化器实例**：主展开（28 bars）、收缩圆形（6 bars）、收缩音波（18 bars），各自独立 RAF 循环，setActive 控制启停以节省 CPU
- **封面颜色提取**：将封面缩放到 20x20，在 HSL 空间计算加权主色调，跳过过暗/过亮/低饱和像素，输出 colorA（主色）和 colorB（偏移 25°）用于律动条渐变
- **系统托盘**：关闭窗口最小化到托盘（不退出），托盘菜单"退出"或 Ctrl+Shift+Q 才真正退出，首次最小化显示气泡提示
- **自动隐藏**：SMTC stopped 事件后 60 秒自动隐藏窗口，track-change 或 tick(Playing) 时恢复显示；暂停不触发隐藏
- **窗口位置记忆**：拖拽位置持久化到 `%APPDATA%/ciyu/window-pos.json`，启动时恢复，多显示器边界校验
- **全局媒体热键**：MediaPlayPause/Next/Previous 原生虚拟键 + Ctrl+Alt+方向键降级方案

### IPC 通道

| 方向 | 通道 | 用途 |
|------|------|------|
| Main → Renderer | `smtc:update` | 曲目变化（含歌词 + 封面 data URL） |
| Main → Renderer | `smtc:tick` | 定时轮询（播放进度） |
| Main → Renderer | `smtc:stopped` | 播放停止 |
| Renderer → Main | `island:expand` / `island:collapse` | 展开/收起状态通知 |
| Renderer → Main | `island:close` | 关闭应用 |
| Renderer → Main | `set-ignore-mouse` | 鼠标穿透控制 |
| Renderer → Main | `media:play-pause` / `media:next` / `media:previous` | 媒体控制（→ SMTC） |
| Main → Renderer | `volume:update` | 系统音量/静音状态 |
| Renderer → Main | `log` | 渲染进程日志转发到主进程 |

### 第三方 API 注意事项

- **网易云 & QQ 音乐均为非官方公开 API**，无认证，可能被限流或接口变更
- 歌词获取：网易云优先，失败时自动降级到 QQ 音乐
- 两个 fetcher 各自有 LRU 缓存（上限 50，`lib/lru-cache.js`），同首歌不重复请求

## Technical Constraints

- **仅支持 Windows**：SMTC 通过 PowerShell 调用 Windows Runtime API，macOS/Linux 不可用
- 需要 Windows 10 1809+ 且网易云音乐 PC 版已开启 SMTC（设置 → 系统媒体传输控件）
- Electron 32.x，Node.js 18+
- 打包使用 `electron-packager`（`scripts/build.js`），产物为文件夹形式
- 不要用 electron-builder：winCodeSign 7z 包内含 macOS symlink，Windows 普通权限下 7za 解压失败
