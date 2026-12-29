const { contextBridge, ipcRenderer } = require('electron');

if (location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('desktop', { connect: (url) => ipcRenderer.invoke('connect', url) });
}
