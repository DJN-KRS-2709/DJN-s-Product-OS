const { autoUpdater } = require('electron-updater');
const { dialog, BrowserWindow } = require('electron');

let mainWindow = null;
let updateCheckInProgress = false;

function initAutoUpdater(window) {
  mainWindow = window;

  // Configure auto-updater
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;

  // Logging
  autoUpdater.logger = require('electron-log');
  autoUpdater.logger.transports.file.level = 'info';

  // Event handlers
  autoUpdater.on('checking-for-update', () => {
    console.log('Checking for update...');
    sendStatus('checking');
  });

  autoUpdater.on('update-available', (info) => {
    console.log('Update available:', info.version);
    sendStatus('available', info);

    // Notify the renderer
    if (mainWindow) {
      mainWindow.webContents.send('update-available', {
        version: info.version,
        releaseNotes: info.releaseNotes,
        releaseDate: info.releaseDate
      });
    }

    // Show dialog
    dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: 'Update Available',
      message: `A new version (${info.version}) is available.`,
      detail: 'Would you like to download it now?',
      buttons: ['Download', 'Later'],
      defaultId: 0
    }).then(({ response }) => {
      if (response === 0) {
        autoUpdater.downloadUpdate();
      }
    });
  });

  autoUpdater.on('update-not-available', (info) => {
    console.log('Update not available');
    sendStatus('not-available', info);
  });

  autoUpdater.on('error', (err) => {
    console.error('Update error:', err);
    sendStatus('error', { message: err.message });
  });

  autoUpdater.on('download-progress', (progress) => {
    const log = `Download speed: ${progress.bytesPerSecond} - ` +
      `Downloaded ${progress.percent}% (${progress.transferred}/${progress.total})`;
    console.log(log);

    sendStatus('downloading', {
      percent: progress.percent,
      bytesPerSecond: progress.bytesPerSecond,
      transferred: progress.transferred,
      total: progress.total
    });
  });

  autoUpdater.on('update-downloaded', (info) => {
    console.log('Update downloaded:', info.version);
    sendStatus('downloaded', info);

    // Notify the renderer
    if (mainWindow) {
      mainWindow.webContents.send('update-downloaded', {
        version: info.version,
        releaseNotes: info.releaseNotes
      });
    }

    // Show restart dialog
    dialog.showMessageBox(mainWindow, {
      type: 'info',
      title: 'Update Ready',
      message: 'Update downloaded and ready to install.',
      detail: 'The update will be installed when you restart the app.',
      buttons: ['Restart Now', 'Later'],
      defaultId: 0
    }).then(({ response }) => {
      if (response === 0) {
        autoUpdater.quitAndInstall();
      }
    });
  });
}

function sendStatus(status, data = {}) {
  if (mainWindow) {
    mainWindow.webContents.send('update-status', { status, ...data });
  }
}

async function checkForUpdates() {
  if (updateCheckInProgress) {
    console.log('Update check already in progress');
    return { status: 'in-progress' };
  }

  updateCheckInProgress = true;
  try {
    const result = await autoUpdater.checkForUpdates();
    return {
      status: 'success',
      updateInfo: result?.updateInfo
    };
  } catch (error) {
    console.error('Check for updates failed:', error);
    return {
      status: 'error',
      message: error.message
    };
  } finally {
    updateCheckInProgress = false;
  }
}

function downloadUpdate() {
  autoUpdater.downloadUpdate();
}

function installUpdate() {
  autoUpdater.quitAndInstall();
}

module.exports = {
  initAutoUpdater,
  checkForUpdates,
  downloadUpdate,
  installUpdate
};
