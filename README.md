# 网易云灵动岛歌词 · Lyrics Island

Windows 桌面悬浮歌词小工具，风格参考 macOS Dynamic Island。

## 功能

- 通过 Windows SMTC 自动读取网易云音乐 PC 端当前播放信息
- 从网易云 API 自动获取并同步滚动歌词
- Canvas 音乐律动可视化（多层正弦波合成）
- 玻璃拟态 + 弹性展开/收起动画
- 顶部屏幕居中悬浮，鼠标穿透，不影响其他操作

## 运行

```bash
cd tools/netease-lyrics-island
npm install
npm start
```

## 操作

| 操作 | 说明 |
|------|------|
| 悬停 | 鼠标移入岛屿区域，激活交互 |
| 点击 ▼ | 展开/收起歌词面板 |
| 点击 ✕ | 关闭（悬停时可见） |
| Ctrl+Shift+Q | 全局快捷键关闭 |

## 前置条件

- Windows 10 1809+ / Windows 11
- 网易云音乐 PC 版已开启 SMTC（设置 → 开启系统媒体传输控件）
- Node.js 18+

## 项目结构

```
├── main.js              Electron 主进程
├── preload.js           IPC 桥接
├── lib/
│   ├── smtc-query.ps1   PowerShell SMTC 查询脚本
│   ├── smtc-reader.js   SMTC 轮询封装
│   └── lyrics-fetcher.js 网易云歌词 API
└── renderer/
    ├── index.html
    ├── styles.css
    └── app.js           UI + 可视化
```
