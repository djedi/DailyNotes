const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('dailyNotesDesktop', {
  getConfig: () => ipcRenderer.invoke('desktop:get-config'),
  startLocalMode: () => ipcRenderer.invoke('desktop:start-local'),
  testRemoteUrl: (url) => ipcRenderer.invoke('desktop:test-remote', url),
  startRemoteMode: (url) => ipcRenderer.invoke('desktop:start-remote', url),
  openDataFolder: () => ipcRenderer.invoke('desktop:open-data-folder'),
});
