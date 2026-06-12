const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('bridge', {
  onUpdate: (cb) => ipcRenderer.on('smtc:update', (_, d) => cb(d)),
  onTick: (cb) => ipcRenderer.on('smtc:tick', (_, d) => cb(d)),
  onStopped: (cb) => ipcRenderer.on('smtc:stopped', () => cb()),
  expand: () => ipcRenderer.send('island:expand'),
  collapse: () => ipcRenderer.send('island:collapse'),
  close: () => ipcRenderer.send('island:close'),
  setIgnoreMouse: (v) => ipcRenderer.send('set-ignore-mouse', v),
  mediaPlayPause: () => ipcRenderer.send('media:play-pause'),
  mediaNext: () => ipcRenderer.send('media:next'),
  mediaPrevious: () => ipcRenderer.send('media:previous'),
  log: (level, source, msg) => ipcRenderer.send('log', level, source, msg),
  onVolume: (cb) => ipcRenderer.on('volume:update', (_, d) => cb(d)),
  getSystemAccent: () => ipcRenderer.invoke('get-system-accent'),
});
