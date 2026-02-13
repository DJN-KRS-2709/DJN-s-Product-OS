const { app, Menu, shell, BrowserWindow } = require('electron');

function createMenu(mainWindow) {
  const isMac = process.platform === 'darwin';

  const template = [
    // App menu (macOS only)
    ...(isMac ? [{
      label: app.name,
      submenu: [
        { role: 'about' },
        { type: 'separator' },
        {
          label: 'Preferences...',
          accelerator: 'Cmd+,',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('menu-action', 'preferences');
            }
          }
        },
        { type: 'separator' },
        { role: 'services' },
        { type: 'separator' },
        { role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { role: 'quit' }
      ]
    }] : []),

    // File menu
    {
      label: 'File',
      submenu: [
        {
          label: 'New Terminal',
          accelerator: isMac ? 'Cmd+T' : 'Ctrl+T',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('menu-action', 'new-terminal');
            }
          }
        },
        {
          label: 'Toggle Terminal',
          accelerator: 'Ctrl+`',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('menu-action', 'toggle-terminal');
            }
          }
        },
        { type: 'separator' },
        {
          label: 'Refresh Workspace',
          accelerator: isMac ? 'Cmd+R' : 'Ctrl+R',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('menu-action', 'refresh');
            }
          }
        },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' }
      ]
    },

    // Edit menu
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        ...(isMac ? [
          { role: 'pasteAndMatchStyle' },
          { role: 'delete' },
          { role: 'selectAll' },
          { type: 'separator' },
          {
            label: 'Speech',
            submenu: [
              { role: 'startSpeaking' },
              { role: 'stopSpeaking' }
            ]
          }
        ] : [
          { role: 'delete' },
          { type: 'separator' },
          { role: 'selectAll' }
        ])
      ]
    },

    // View menu
    {
      label: 'View',
      submenu: [
        {
          label: 'Back',
          accelerator: isMac ? 'Cmd+[' : 'Alt+Left',
          click: () => {
            if (mainWindow && mainWindow.webContents.canGoBack()) {
              mainWindow.webContents.goBack();
            }
          }
        },
        {
          label: 'Forward',
          accelerator: isMac ? 'Cmd+]' : 'Alt+Right',
          click: () => {
            if (mainWindow && mainWindow.webContents.canGoForward()) {
              mainWindow.webContents.goForward();
            }
          }
        },
        { type: 'separator' },
        {
          label: 'Dashboard',
          accelerator: isMac ? 'Cmd+1' : 'Ctrl+1',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('menu-action', 'navigate-dashboard');
            }
          }
        },
        {
          label: 'Tasks',
          accelerator: isMac ? 'Cmd+2' : 'Ctrl+2',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('menu-action', 'navigate-tasks');
            }
          }
        },
        {
          label: 'Goals',
          accelerator: isMac ? 'Cmd+3' : 'Ctrl+3',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('menu-action', 'navigate-goals');
            }
          }
        },
        {
          label: 'Calendar',
          accelerator: isMac ? 'Cmd+4' : 'Ctrl+4',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('menu-action', 'navigate-calendar');
            }
          }
        },
        {
          label: 'Slack',
          accelerator: isMac ? 'Cmd+5' : 'Ctrl+5',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('menu-action', 'navigate-slack');
            }
          }
        },
        {
          label: 'Metrics',
          accelerator: isMac ? 'Cmd+6' : 'Ctrl+6',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('menu-action', 'navigate-metrics');
            }
          }
        },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },

    // Window menu
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac ? [
          { type: 'separator' },
          { role: 'front' },
          { type: 'separator' },
          { role: 'window' }
        ] : [
          { role: 'close' }
        ])
      ]
    },

    // Help menu
    {
      label: 'Help',
      submenu: [
        {
          label: 'PM OS Documentation',
          click: async () => {
            await shell.openExternal('https://pm-os.spotify.net/docs');
          }
        },
        {
          label: 'Keyboard Shortcuts',
          accelerator: isMac ? 'Cmd+/' : 'Ctrl+/',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('menu-action', 'show-shortcuts');
            }
          }
        },
        { type: 'separator' },
        {
          label: 'Check for Updates...',
          click: () => {
            if (mainWindow) {
              mainWindow.webContents.send('menu-action', 'check-updates');
            }
          }
        },
        { type: 'separator' },
        {
          label: 'Report Issue...',
          click: async () => {
            await shell.openExternal('https://ghe.spotify.net/pm-os/pm-os/issues');
          }
        }
      ]
    }
  ];

  const menu = Menu.buildFromTemplate(template);
  Menu.setApplicationMenu(menu);

  return menu;
}

module.exports = { createMenu };
