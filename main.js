const { app, BrowserWindow, ipcMain, screen, globalShortcut, Tray, Menu, systemPreferences } = require('electron');
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const SmtcReader = require('./lib/smtc-reader');
const LyricsFetcher = require('./lib/lyrics-fetcher');
const QQLyricsFetcher = require('./lib/qq-lyrics-fetcher');
const Logger = require('./lib/logger');

const logger = new Logger(path.join(__dirname, 'logs'));

let mainWindow = null;
let smtcReader = null;
let neteaseFetcher = null;
let qqFetcher = null;
let currentTrackKey = null;
let fetchSeq = 0;
let isExpanded = false;
let tray = null;
let willRealQuit = false;
let firstMinimizeShown = false;
let idleTimer = null;
let volumeTimer = null;
let moveDebounce = null;

const IDLE_TIMEOUT = 60 * 1000;
const CONTROL_SCRIPT = path.join(__dirname, 'lib', 'smtc-control.ps1');
const VOLUME_SCRIPT = path.join(__dirname, 'lib', 'volume-query.ps1');
const POS_FILE = path.join(app.getPath('userData'), 'window-pos.json');

const WIN_W = 660;
const WIN_H = 420;

/* ─── Media control ─── */

function sendMediaCommand(action) {
  execFile('powershell.exe', [
    '-NoProfile', '-NonInteractive',
    '-ExecutionPolicy', 'Bypass',
    '-File', CONTROL_SCRIPT,
    '-Action', action,
  ], { timeout: 5000 }, (err) => {
    if (err) {
      logger.error('mediaControl', `${action} failed: ${err.message}`);
    }
  });
}

/* ─── Window position persistence ─── */

function loadWindowPos() {
  try {
    if (fs.existsSync(POS_FILE)) {
      const { x, y } = JSON.parse(fs.readFileSync(POS_FILE, 'utf8'));
      const displays = screen.getAllDisplays();
      const onDisplay = displays.some(d => {
        const { x: dx, y: dy, width, height } = d.bounds;
        return x >= dx - 100 && x <= dx + width + 100 &&
               y >= dy - 100 && y <= dy + height + 100;
      });
      if (onDisplay) return { x, y };
    }
  } catch {}
  return null;
}

function saveWindowPos() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const [x, y] = mainWindow.getPosition();
  try { fs.writeFileSync(POS_FILE, JSON.stringify({ x, y })); } catch {}
}

function onWindowMove() {
  clearTimeout(moveDebounce);
  moveDebounce = setTimeout(() => { saveWindowPos(); moveDebounce = null; }, 500);
}

/* ─── Idle auto-hide ─── */

function clearIdleTimer() {
  if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
}

function startIdleTimer() {
  clearIdleTimer();
  idleTimer = setTimeout(() => {
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible()) {
      logger.info('main:idle', 'auto-hiding window after 60s idle');
      mainWindow.hide();
    }
  }, IDLE_TIMEOUT);
}

/* ─── Volume polling ─── */

function pollVolume() {
  execFile('powershell.exe', [
    '-NoProfile', '-NonInteractive',
    '-ExecutionPolicy', 'Bypass',
    '-File', VOLUME_SCRIPT,
  ], { timeout: 5000 }, (err, stdout) => {
    if (err) return;
    try {
      const data = JSON.parse((stdout || '').trim());
      if (!data.error && mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('volume:update', data);
      }
    } catch {}
  });
}

/* ─── Window creation ─── */

function createWindow() {
  const display = screen.getPrimaryDisplay();
  const { width: sw } = display.workAreaSize;
  const saved = loadWindowPos();

  mainWindow = new BrowserWindow({
    width: WIN_W,
    height: WIN_H,
    x: saved ? saved.x : Math.round((sw - WIN_W) / 2),
    y: saved ? saved.y : 0,
    transparent: true,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    hasShadow: false,
    focusable: false,
    type: 'toolbar',
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.setIgnoreMouseEvents(true, { forward: true });
  mainWindow.on('move', onWindowMove);

  // Capture renderer console errors
  mainWindow.webContents.on('console-message', (e, level, message) => {
    logger.info('renderer:console', `[L${level}] ${message}`);
  });
}

/* ─── Tray ─── */

function createTray() {
  const iconPath = path.join(__dirname, 'icon.ico');
  try {
    tray = new Tray(iconPath);
  } catch (e) {
    logger.error('main:tray', `Failed to create tray: ${e.message}`);
    return;
  }
  tray.setToolTip('词屿');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: '显示/隐藏',
      click: () => {
        if (mainWindow && !mainWindow.isDestroyed()) {
          mainWindow.isVisible() ? mainWindow.hide() : mainWindow.show();
        }
      },
    },
    { type: 'separator' },
    {
      label: '退出',
      click: () => {
        willRealQuit = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.isVisible() ? mainWindow.hide() : mainWindow.show();
    }
  });
}

/* ─── SMTC ─── */

function startSmtc() {
  smtcReader = new SmtcReader(1200, logger);
  neteaseFetcher = new LyricsFetcher();
  qqFetcher = new QQLyricsFetcher();

  function send(channel, payload) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(channel, payload);
    }
  }

  smtcReader.on('track-change', async (data) => {
    logger.info('smtc:event', `track-change: ${data.title} - ${data.artist}`);
    clearIdleTimer();
    if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
      mainWindow.show();
    }

    const key = `${data.title}|${data.artist}`;
    if (key !== currentTrackKey) {
      currentTrackKey = key;
      const seq = ++fetchSeq;
      let lyrics = [];
      let picDataUrl = null;

      let result = null;
      try { result = await neteaseFetcher.fetch(data.title, data.artist); } catch (e) {
        logger.warn('fetch:netease', `${data.title} - ${data.artist}: ${e.message}`);
      }
      if (!result?.lyrics?.length) {
        try { result = await qqFetcher.fetch(data.title, data.artist); } catch (e) {
          logger.warn('fetch:qq', `${data.title} - ${data.artist}: ${e.message}`);
        }
      }
      if (seq !== fetchSeq) return;

      lyrics = result?.lyrics || [];
      picDataUrl = result?.picDataUrl || null;

      logger.info('smtc:event', `smtc:update sending: ${data.title}, lyrics=${lyrics.length}, pic=${!!picDataUrl}`);
      send('smtc:update', { ...data, lyrics, picDataUrl });
    }
  });

  smtcReader.on('tick', (data) => {
    if (data.status === 'Playing') {
      clearIdleTimer();
      if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
        mainWindow.show();
      }
    }
    send('smtc:tick', data);
  });

  smtcReader.on('stopped', () => {
    currentTrackKey = null;
    send('smtc:stopped');
    startIdleTimer();
  });

  smtcReader.start();
}

/* ─── IPC ─── */

ipcMain.on('island:expand', () => { isExpanded = true; });
ipcMain.on('island:collapse', () => { isExpanded = false; });

ipcMain.on('island:close', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.hide();
    if (!firstMinimizeShown && tray) {
      try {
        tray.displayBalloon({
          title: '词屿',
          content: '已最小化到系统托盘，双击图标可重新显示',
        });
      } catch {}
      firstMinimizeShown = true;
    }
  }
});

ipcMain.on('set-ignore-mouse', (_, ignore) => {
  if (!mainWindow) return;
  mainWindow.setIgnoreMouseEvents(ignore, { forward: true });
});

ipcMain.on('media:play-pause', () => sendMediaCommand('Play'));
ipcMain.on('media:next', () => sendMediaCommand('Next'));
ipcMain.on('media:previous', () => sendMediaCommand('Previous'));

ipcMain.on('log', (_, level, source, msg) => {
  if (level === 'error') logger.error(source, msg);
  else if (level === 'warn') logger.warn(source, msg);
  else logger.info(source, msg);
});

ipcMain.handle('get-system-accent', () => {
  try {
    return systemPreferences.getAccentColor();
  } catch { return null; }
});

/* ─── Global error handlers ─── */

process.on('uncaughtException', (err) => {
  logger.error('main:uncaughtException', err.stack || err.message);
});
process.on('unhandledRejection', (reason) => {
  logger.error('main:unhandledRejection', reason?.stack || reason?.message || String(reason));
});

/* ─── App lifecycle ─── */

app.on('before-quit', (event) => {
  if (!willRealQuit) {
    event.preventDefault();
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.hide();
    }
  }
});

app.whenReady().then(() => {
  logger.info('main:lifecycle', 'app ready');
  createWindow();
  createTray();
  startSmtc();

  // Global quit shortcut
  globalShortcut.register('CommandOrControl+Shift+Q', () => {
    willRealQuit = true;
    app.quit();
  });

  // Media hotkeys (native virtual keys + fallback combos)
  const mediaKeys = [
    ['MediaPlayPause', 'Play'],
    ['MediaNextTrack', 'Next'],
    ['MediaPreviousTrack', 'Previous'],
  ];
  const fallbackKeys = [
    ['CommandOrControl+Alt+Down', 'Play'],
    ['CommandOrControl+Alt+Right', 'Next'],
    ['CommandOrControl+Alt+Left', 'Previous'],
  ];
  for (const [key, action] of [...mediaKeys, ...fallbackKeys]) {
    const ok = globalShortcut.register(key, () => sendMediaCommand(action));
    if (!ok) logger.warn('main:shortcut', `failed to register "${key}"`);
  }

  // Volume polling
  pollVolume();
  volumeTimer = setInterval(pollVolume, 3000);

  // Memory monitoring (every 5 min)
  setInterval(() => {
    const mem = process.memoryUsage();
    logger.info('main:memory', `rss=${(mem.rss/1024/1024).toFixed(1)}MB heap=${(mem.heapUsed/1024/1024).toFixed(1)}/${(mem.heapTotal/1024/1024).toFixed(1)}MB ext=${(mem.external/1024/1024).toFixed(1)}MB`);
  }, 5 * 60 * 1000);
});

app.on('will-quit', () => {
  logger.info('main:lifecycle', 'will-quit');
  globalShortcut.unregisterAll();
  smtcReader?.stop();
  if (volumeTimer) clearInterval(volumeTimer);
  clearIdleTimer();
  logger.close();
});
