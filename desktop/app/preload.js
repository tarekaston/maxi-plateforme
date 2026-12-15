'use strict';
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('maxi', {
  config: () => ipcRenderer.invoke('maxi:config'),
  version: () => ipcRenderer.invoke('maxi:version'),
  notify: n => ipcRenderer.send('maxi:notify', n),
  badge: n => ipcRenderer.send('maxi:badge', n),
  archive: job => ipcRenderer.invoke('maxi:archive', job),
  openPath: p => ipcRenderer.invoke('maxi:open-path', p),
  saveFile: f => ipcRenderer.invoke('maxi:save-file', f),
  openFile: f => ipcRenderer.invoke('maxi:open-file', f),
  onArchiveProgress: cb => ipcRenderer.on('maxi:archive-progress', (e, d) => cb(d)),
  onOpenMessage: cb => ipcRenderer.on('maxi:open-message', (e, id) => cb(id)),
  onCompose: cb => ipcRenderer.on('maxi:compose', () => cb()),
});
