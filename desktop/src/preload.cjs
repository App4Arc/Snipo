const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('snipoApp', {
  ask: (type, data) => ipcRenderer.invoke('ask', type, data),
  onChanged: (fn) => { ipcRenderer.on('changed', () => fn()); },
  onGo: (fn) => { ipcRenderer.on('go', (e, hash) => fn(hash)); },
  onList: (fn) => { ipcRenderer.on('list', (e, ...a) => fn(...a)); },
  pick: (row) => ipcRenderer.send('list-pick', row),
  size: (turn, w, h) => ipcRenderer.send('list-size', turn, w, h),
});
