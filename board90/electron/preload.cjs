const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('board90', {
  printToPDF: (name) => ipcRenderer.invoke('printToPDF', name),
  saveFile: (name, content) => ipcRenderer.invoke('saveFile', name, content),
  openFile: () => ipcRenderer.invoke('openFile'),
  ai: (req) => ipcRenderer.invoke('ai', req),
  onMenu: (cb) => ipcRenderer.on('menu', (_e, ch) => cb(ch)),
  appVersion: '0.1.0',
});
