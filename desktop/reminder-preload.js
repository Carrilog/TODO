// 提醒卡片的预加载脚本：只暴露收内容、报高度和几个按钮动作。
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('reminder', {
  onShow: (callback) => ipcRenderer.on('reminder:show', (_event, payload) => callback(payload)),
  sized: (size) => ipcRenderer.send('reminder:sized', size),
  open: (taskId) => ipcRenderer.send('reminder:open', taskId),
  snooze: () => ipcRenderer.send('reminder:snooze'),
  muteToday: () => ipcRenderer.send('reminder:mute'),
  close: () => ipcRenderer.send('reminder:close'),
});
