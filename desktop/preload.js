// 预加载脚本：在页面和主进程之间暴露一组很窄的接口。页面拿不到 Node，也拿不到 Electron。
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('quad', {
  // 数据：读写用户目录下的 data.json
  loadState: () => ipcRenderer.invoke('state:load'),
  saveStateNow: (state) => ipcRenderer.sendSync('state:save-sync', state),
  // 窗口
  getWindowPrefs: () => ipcRenderer.invoke('window:get'),
  setPinned: (pinned) => ipcRenderer.send('window:pin', pinned),
  setChrome: (dark) => ipcRenderer.send('window:chrome', dark),
  onPinned: (callback) => ipcRenderer.on('window:pinned', (_event, pinned) => callback(pinned)),
  // 描述里的链接交给系统浏览器打开
  openExternal: (url) => ipcRenderer.send('open-external', url),
});
