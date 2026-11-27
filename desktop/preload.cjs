const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('__NEXUS_DESKTOP__', true);
contextBridge.exposeInMainWorld('nexusDesktop', {
  minimizeToTray: () => ipcRenderer.send('nexus:minimize-tray'),
  toggleAutoStart: (enable) => ipcRenderer.invoke('nexus:toggle-autostart', Boolean(enable)),
});
