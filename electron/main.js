const { app, BrowserWindow, Menu, screen } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const fs = require('fs');

const PACKAGED_ZOOM_FACTOR = 0.75;

let mainWindow = null;
let backendProcess = null;

function startBackend() {
  const jarPath = app.isPackaged
    ? path.join(process.resourcesPath, 'backend', 'billing-0.0.1-SNAPSHOT.jar')
    : path.join(__dirname, '..', 'backend', 'target', 'billing-0.0.1-SNAPSHOT.jar');

  if (fs.existsSync(jarPath)) {
    console.log('[ELECTRON] Found backend JAR at:', jarPath);
    try {
      backendProcess = spawn('java', ['-jar', jarPath], {
        detached: false,
        stdio: 'ignore'
      });
      backendProcess.on('error', (err) => {
        console.warn('[ELECTRON] Backend auto-launch skipped (Java might not be in PATH):', err.message);
      });
      console.log('[ELECTRON] Background backend process started (PID: ' + (backendProcess.pid || 'N/A') + ')');
    } catch (e) {
      console.warn('[ELECTRON] Failed to spawn java process:', e.message);
    }
  } else {
    console.log('[ELECTRON] No local JAR at', jarPath, '- expecting server connection at localhost:8080');
  }
}

function stopBackend() {
  if (backendProcess) {
    try {
      console.log('[ELECTRON] Stopping backend process...');
      backendProcess.kill();
      backendProcess = null;
    } catch (e) {}
  }
}

function configurePackagedZoom(win) {
  const wc = win.webContents;

  const applyZoom = (force = false) => {
    if (!win || win.isDestroyed() || wc.isDestroyed()) return;
    if (force || Math.abs(wc.getZoomFactor() - PACKAGED_ZOOM_FACTOR) > 0.001) {
      wc.setZoomFactor(PACKAGED_ZOOM_FACTOR);
    }
    wc.setVisualZoomLevelLimits(1, 1).catch(() => {});
  };

  const forceApplyZoom = () => applyZoom(true);

  forceApplyZoom();

  // Re-apply across navigation/loading events because Chromium's HostZoomMap
  // resets file:// zoom factor on in-page HashRouter transitions.
  for (const eventName of [
    'dom-ready',
    'did-finish-load',
    'did-frame-finish-load',
    'did-navigate',
    'did-navigate-in-page',
    'did-stop-loading',
    'zoom-changed'
  ]) {
    wc.on(eventName, forceApplyZoom);
  }

  wc.on('before-input-event', (event, input) => {
    if ((input.control || input.meta) && !input.alt) {
      if (input.key === '=' || input.key === '+' || input.key === '-' || input.key === '_' || input.key === '0') {
        event.preventDefault();
        forceApplyZoom();
      }
    }
  });

  // Re-apply across window state transitions and display scaling changes.
  for (const eventName of ['ready-to-show', 'show', 'restore', 'maximize', 'unmaximize']) {
    win.on(eventName, forceApplyZoom);
  }
  for (const eventName of ['resize', 'focus']) {
    win.on(eventName, () => applyZoom(false));
  }

  const onDisplayMetricsChanged = () => forceApplyZoom();
  screen.on('display-metrics-changed', onDisplayMetricsChanged);
  win.on('closed', () => {
    screen.removeListener('display-metrics-changed', onDisplayMetricsChanged);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    title: 'Ceylon Electricity Board - Customer Billing Management System',
    backgroundColor: '#0B0F19',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: false,
      zoomFactor: app.isPackaged ? PACKAGED_ZOOM_FACTOR : 1.0
    }
  });

  if (app.isPackaged) {
    configurePackagedZoom(mainWindow);
  }

  Menu.setApplicationMenu(null);

  const indexPath = app.isPackaged
    ? path.join(__dirname, 'dist', 'index.html')
    : path.join(__dirname, '..', 'frontend', 'dist', 'index.html');

  mainWindow.loadFile(indexPath).catch(err => {
    console.error('[ELECTRON] Failed to load UI:', err);
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(() => {
  startBackend();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('will-quit', () => {
  stopBackend();
});

app.on('window-all-closed', () => {
  stopBackend();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

