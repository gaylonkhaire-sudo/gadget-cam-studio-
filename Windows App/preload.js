// Safe bridge between the app page and Windows (files, FFmpeg, hotkeys).
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mcrNative', {
  platform: process.platform,
  getFolder: () => ipcRenderer.invoke('getFolder'),
  chooseFolder: () => ipcRenderer.invoke('chooseFolder'),
  openFolder: () => ipcRenderer.invoke('openFolder'),
  trash: paths => ipcRenderer.invoke('trash', paths),
  openFile: (name, where) => ipcRenderer.invoke('openFile', name, where),
  patch: (path, pos, arrayBuffer) => ipcRenderer.invoke('patch', path, pos, arrayBuffer),
  getBackupFolder: () => ipcRenderer.invoke('getBackupFolder'),
  chooseBackupFolder: () => ipcRenderer.invoke('chooseBackupFolder'),
  clearBackupFolder: () => ipcRenderer.invoke('clearBackupFolder'),
  backupFreeSpace: () => ipcRenderer.invoke('backupFreeSpace'),
  appVersion: () => ipcRenderer.invoke('appVersion'),
  checkUpdates: () => ipcRenderer.invoke('checkUpdates'),
  installUpdate: () => ipcRenderer.invoke('installUpdate'),
  onUpdate: cb => ipcRenderer.on('update', (_, u) => cb(u)),
  write: (id, arrayBuffer) => ipcRenderer.invoke('write', id, arrayBuffer),
  close: id => ipcRenderer.invoke('close', id),
  writeText: (name, text) => ipcRenderer.invoke('writeText', name, text),
  freeSpace: () => ipcRenderer.invoke('freeSpace'),
  finalize: (items, opts) => ipcRenderer.invoke('finalize', items, opts),
  onHotkey: cb => ipcRenderer.on('hotkey', (_, k) => cb(k)),
  rnnoise: () => ipcRenderer.invoke('rnnoise'),
});
