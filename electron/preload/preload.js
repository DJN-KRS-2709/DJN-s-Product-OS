const { contextBridge, ipcRenderer } = require('electron');

// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld('electronAPI', {
  // App info
  getAppInfo: () => ipcRenderer.invoke('get-app-info'),
  getServerPort: () => ipcRenderer.invoke('get-server-port'),
  getServerStatus: () => ipcRenderer.invoke('get-server-status'),
  restartServer: () => ipcRenderer.invoke('restart-server'),

  // External actions
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  showItemInFolder: (filePath) => ipcRenderer.invoke('show-item-in-folder', filePath),

  // Platform detection
  platform: process.platform,
  isElectron: true,

  // Event listeners for main process events
  onServerReady: (callback) => {
    ipcRenderer.on('server-ready', callback);
    return () => ipcRenderer.removeListener('server-ready', callback);
  },

  onUpdateAvailable: (callback) => {
    ipcRenderer.on('update-available', callback);
    return () => ipcRenderer.removeListener('update-available', callback);
  },

  onUpdateDownloaded: (callback) => {
    ipcRenderer.on('update-downloaded', callback);
    return () => ipcRenderer.removeListener('update-downloaded', callback);
  },

  // Menu actions (invoked from main process)
  onMenuAction: (callback) => {
    ipcRenderer.on('menu-action', (event, action) => callback(action));
    return () => ipcRenderer.removeListener('menu-action', callback);
  },

  // Preferences
  getPreferences: () => ipcRenderer.invoke('get-preferences'),
  setPreferences: (prefs) => ipcRenderer.invoke('set-preferences', prefs),

  // Check for updates
  checkForUpdates: () => ipcRenderer.invoke('check-for-updates'),
  installUpdate: () => ipcRenderer.invoke('install-update'),

  // Setup wizard
  checkSetupStatus: () => ipcRenderer.invoke('check-setup-status'),
  checkCliTools: () => ipcRenderer.invoke('check-cli-tools'),
  selectWorkspaceFolder: () => ipcRenderer.invoke('select-workspace-folder'),
  completeSetup: (config) => ipcRenderer.invoke('complete-setup', config),

  // Native notifications
  showNotification: (options) => ipcRenderer.invoke('show-notification', options),

  // Dock badge (macOS)
  setBadgeCount: (count) => ipcRenderer.invoke('set-badge-count', count),

  // Window management
  focusWindow: () => ipcRenderer.invoke('focus-window')
});

// Expose version info
contextBridge.exposeInMainWorld('versions', {
  node: process.versions.node,
  chrome: process.versions.chrome,
  electron: process.versions.electron
});
