const { app, BrowserWindow, ipcMain, shell, nativeTheme, dialog, Notification } = require('electron');
const path = require('path');
const { execSync } = require('child_process');
const fs = require('fs');
const ServerManager = require('./server-manager');
const { createMenu } = require('./menu');
const { setCredential, getCredential, CREDENTIAL_KEYS } = require('./credentials');
const { initAutoUpdater, checkForUpdates, installUpdate } = require('./auto-updater');

// Keep a global reference of the window object
let mainWindow = null;
let serverManager = null;
const SERVER_PORT = 31415;

// Determine if we're in development or production
const isDev = process.env.NODE_ENV === 'development' || !app.isPackaged;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 700,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 16 },
    vibrancy: 'sidebar',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1a1a2e' : '#ffffff',
    webPreferences: {
      preload: path.join(__dirname, '../preload/preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: false // Required for node-pty integration
    }
  });

  // Auto-approve microphone permission requests for voice dictation
  mainWindow.webContents.session.setPermissionRequestHandler((wc, permission, cb) => {
    cb(['media', 'microphone'].includes(permission));
  });

  // Create native menu
  createMenu(mainWindow);

  // Load the app
  if (isDev) {
    // In development, load from Vite dev server
    mainWindow.loadURL('http://localhost:5847');
    mainWindow.webContents.openDevTools();
  } else {
    // In production, load from built files served by Express
    mainWindow.loadURL(`http://localhost:${SERVER_PORT}`);
  }

  // Handle external links
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  // Handle navigation to external URLs
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const parsedUrl = new URL(url);
    if (parsedUrl.origin !== `http://localhost:${SERVER_PORT}` &&
        parsedUrl.origin !== 'http://localhost:5847') {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Restore window state
  mainWindow.on('ready-to-show', () => {
    mainWindow.show();
  });

  // Initialize auto-updater (only in production)
  if (!isDev) {
    initAutoUpdater(mainWindow);
    // Check for updates after a short delay
    setTimeout(() => {
      checkForUpdates().catch(console.error);
    }, 5000);
  }
}

async function initializeApp() {
  // Initialize server manager
  serverManager = new ServerManager({
    port: SERVER_PORT,
    workspaceRoot: process.env.WORKSPACE_ROOT || path.join(app.getPath('home'), 'workspace')
  });

  try {
    await serverManager.start();
    createWindow();
  } catch (error) {
    console.error('Failed to start server:', error);

    const result = await dialog.showMessageBox({
      type: 'error',
      title: 'Server Error',
      message: 'Failed to start the PM OS server.',
      detail: error.message,
      buttons: ['Retry', 'Quit']
    });

    if (result.response === 0) {
      // Retry
      await initializeApp();
    } else {
      app.quit();
    }
  }
}

// App lifecycle
app.whenReady().then(initializeApp);

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    if (serverManager && serverManager.isReady) {
      createWindow();
    } else {
      initializeApp();
    }
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  if (serverManager) {
    serverManager.stop();
  }
});

app.on('will-quit', () => {
  // Extra cleanup in case before-quit didn't finish
  if (serverManager) {
    serverManager.stop();
  }
});

// IPC handlers
ipcMain.handle('get-app-info', () => {
  return {
    version: app.getVersion(),
    name: app.getName(),
    isDev,
    platform: process.platform,
    arch: process.arch
  };
});

ipcMain.handle('get-server-status', () => {
  return serverManager ? serverManager.getStatus() : null;
});

ipcMain.handle('restart-server', async () => {
  if (serverManager) {
    serverManager.restart();
    return { success: true };
  }
  return { success: false };
});

ipcMain.handle('get-server-port', () => SERVER_PORT);

ipcMain.handle('open-external', (event, url) => {
  shell.openExternal(url);
});

ipcMain.handle('show-item-in-folder', (event, filePath) => {
  shell.showItemInFolder(filePath);
});

ipcMain.handle('select-workspace-folder', async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    properties: ['openDirectory', 'createDirectory'],
    title: 'Select Workspace Folder',
    message: 'Choose a folder for your PM workspace'
  });

  if (result.canceled) {
    return null;
  }

  return result.filePaths[0];
});

// Notification support
ipcMain.handle('show-notification', (event, { title, body, icon }) => {
  if (Notification.isSupported()) {
    const notification = new Notification({
      title,
      body,
      icon: icon || undefined,
      silent: false
    });
    notification.show();
    return true;
  }
  return false;
});

// Dock badge (macOS)
ipcMain.handle('set-badge-count', (event, count) => {
  if (process.platform === 'darwin') {
    app.dock.setBadge(count > 0 ? String(count) : '');
    return true;
  }
  return false;
});

// Focus window
ipcMain.handle('focus-window', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }
    mainWindow.focus();
    return true;
  }
  return false;
});

// CLI tools checking
function checkCommand(command) {
  try {
    execSync(`which ${command}`, { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

function getCommandVersion(command, versionFlag = '--version') {
  try {
    const output = execSync(`${command} ${versionFlag} 2>&1`, {
      stdio: 'pipe',
      encoding: 'utf8'
    });
    // Extract first line and clean it up
    return output.split('\n')[0].trim().slice(0, 50);
  } catch {
    return null;
  }
}

ipcMain.handle('check-cli-tools', async () => {
  const tools = [
    { name: 'git', required: true, description: 'Version control' },
    { name: 'gcloud', required: false, description: 'Google Cloud SDK' },
    { name: 'grpcurl', required: false, description: 'gRPC CLI client' },
    { name: 'python3', required: false, description: 'Python interpreter' },
    { name: 'claude', required: false, description: 'Claude CLI assistant' },
    { name: 'node', required: true, description: 'Node.js runtime' }
  ];

  const results = tools.map(tool => ({
    ...tool,
    installed: checkCommand(tool.name),
    version: getCommandVersion(tool.name)
  }));

  return {
    tools: results,
    allRequiredInstalled: results.filter(t => t.required).every(t => t.installed),
    allOptionalInstalled: results.filter(t => !t.required).every(t => t.installed)
  };
});

// Setup completion
ipcMain.handle('complete-setup', async (event, config) => {
  const Store = require('electron-store');
  const store = new Store();

  // Save workspace path
  if (config.workspacePath) {
    store.set('workspacePath', config.workspacePath);
    process.env.WORKSPACE_ROOT = config.workspacePath;
  }

  // Save credentials to keychain
  if (config.credentials) {
    for (const [key, value] of Object.entries(config.credentials)) {
      if (value) {
        await setCredential(key, value);
      }
    }
  }

  // Mark setup as complete
  store.set('setupComplete', true);
  store.set('setupVersion', app.getVersion());

  return { success: true };
});

// Check if setup is needed
ipcMain.handle('check-setup-status', async () => {
  const Store = require('electron-store');
  const store = new Store();

  const setupComplete = store.get('setupComplete', false);
  const workspacePath = store.get('workspacePath');
  const setupVersion = store.get('setupVersion');

  // Check if workspace exists
  let workspaceExists = false;
  if (workspacePath) {
    try {
      fs.accessSync(workspacePath);
      workspaceExists = true;
    } catch {
      workspaceExists = false;
    }
  }

  return {
    setupComplete: setupComplete && workspaceExists,
    workspacePath,
    workspaceExists,
    setupVersion,
    currentVersion: app.getVersion()
  };
});

// Get/set preferences
ipcMain.handle('get-preferences', async () => {
  const Store = require('electron-store');
  const store = new Store();

  return {
    workspacePath: store.get('workspacePath'),
    theme: store.get('theme', 'system'),
    autoUpdate: store.get('autoUpdate', true)
  };
});

ipcMain.handle('set-preferences', async (event, prefs) => {
  const Store = require('electron-store');
  const store = new Store();

  for (const [key, value] of Object.entries(prefs)) {
    store.set(key, value);
  }

  return { success: true };
});

// Update handlers
ipcMain.handle('check-for-updates', async () => {
  return await checkForUpdates();
});

ipcMain.handle('install-update', () => {
  installUpdate();
});
