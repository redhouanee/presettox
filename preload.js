const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('presettox', {
  isElectron: true,
  openFiles: (kind) => ipcRenderer.invoke('open-files', kind),
  openPresetFolder: () => ipcRenderer.invoke('open-preset-folder'),
  chooseFolder: () => ipcRenderer.invoke('choose-folder'),
  folderAllowed: (folder) => ipcRenderer.invoke('folder-allowed', folder),
  saveFile: (folder, name, data) => ipcRenderer.invoke('save-file', folder, name, data),
  reveal: (p) => ipcRenderer.invoke('reveal', p),
  onOpenFiles: (cb) => ipcRenderer.on('open-files', (_e, items) => cb(items)),
});
