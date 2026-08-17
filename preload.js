// preload.js — 安全桥接：渲染层只能通过白名单 API 与主进程通信
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hina', {
  // 主进程 -> 渲染层
  onState: (cb) => {
    const h = (_e, payload) => cb(payload);
    ipcRenderer.on('pet:state', h);
    return () => ipcRenderer.removeListener('pet:state', h);
  },
  onAction: (cb) => {
    const h = (_e, payload) => cb(payload);
    ipcRenderer.on('pet:action', h);
    return () => ipcRenderer.removeListener('pet:action', h);
  },
  onSettings: (cb) => {
    const h = (_e, payload) => cb(payload);
    ipcRenderer.on('pet:settings', h);
    return () => ipcRenderer.removeListener('pet:settings', h);
  },
  // 渲染层 -> 主进程
  drag: (x, y) => ipcRenderer.send('pet:drag', { x, y }),
  dragBy: (dx, dy) => ipcRenderer.send('pet:drag-by', { dx, dy }),
  dragTo: (x, y) => ipcRenderer.send('pet:drag-to', { x, y }),
  dragStart: () => ipcRenderer.send('pet:drag-start'),
  dragEnd: () => ipcRenderer.send('pet:drag-end'),
  getWindowPos: () => ipcRenderer.invoke('pet:get-window-pos'),
  diag: () => ipcRenderer.invoke('pet:diag'),
  hide: () => ipcRenderer.send('pet:hide'),
  quit: () => ipcRenderer.send('pet:quit'),
  openSettings: () => ipcRenderer.send('pet:open-settings'),
  getConfig: () => ipcRenderer.invoke('pet:get-config'),
  getSettings: () => ipcRenderer.invoke('pet:get-settings'),
  saveSettings: (partial) => ipcRenderer.invoke('pet:save-settings', partial),
  voiceList: () => ipcRenderer.invoke('pet:voice-list'),
});
