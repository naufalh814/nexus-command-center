const { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, shell } = require('electron');
const { execFile, spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');

let mainWindow = null;
let tray = null;
let backendProc = null;
let isQuitting = false;
let activePort = 3000;

// 16x16 emerald square tray icon PNG (avoids missing external icon files during packaging)
const TRAY_ICON_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAKUlEQVR42mNgGGjACMWMWPQA/2FhYfwHxQyjLhi1gEEXMKgRNI0BAwAAf1gE8e6W9uIAAAAASUVORK5CYII=';

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (!mainWindow.isVisible()) mainWindow.show();
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

function findAvailablePort(preferred = 3000) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => {
      const anySrv = net.createServer();
      anySrv.listen(0, '127.0.0.1', () => {
        const addr = anySrv.address();
        const port = typeof addr === 'object' && addr ? addr.port : 3000;
        anySrv.close(() => resolve(port));
      });
    });
    srv.listen(preferred, '127.0.0.1', () => {
      srv.close(() => resolve(preferred));
    });
  });
}

function waitForServer(port, retries = 45) {
  return new Promise((resolve, reject) => {
    let attempts = 0;
    const probe = () => {
      attempts++;
      const req = http.get(`http://127.0.0.1:${port}/api/health`, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (attempts >= retries) {
          reject(new Error('NEXUS PC backend failed to start in time'));
        } else {
          setTimeout(probe, 300);
        }
      });
      req.setTimeout(500, () => req.destroy());
    };
    probe();
  });
}

function killBackendTree() {
  if (!backendProc || backendProc.killed) return;
  const pid = backendProc.pid;
  if (!pid) return;

  if (process.platform === 'win32') {
    execFile('taskkill', ['/PID', String(pid), '/F', '/T'], () => {});
  } else {
    try {
      process.kill(-pid, 'SIGTERM');
    } catch {
      try {
        backendProc.kill('SIGTERM');
      } catch {
        // already exited
      }
    }
  }
  backendProc = null;
}

function startBackend(port) {
  const exeName = process.platform === 'win32' ? 'nexus-server.exe' : 'nexus-server';
  const packagedBin = path.join(process.resourcesPath || '', 'bin', exeName);
  const localBin = path.resolve(__dirname, '..', 'dist-bin', exeName);
  const rootDir = path.resolve(__dirname, '..');
  const dataDir = path.join(app.getPath('appData'), 'nexus-pc-command-center');
  fs.mkdirSync(dataDir, { recursive: true });

  const binDir = path.join(process.resourcesPath || '', 'bin');
  const localBinDir = path.resolve(__dirname, '..', 'dist-bin');
  const env = {
    ...process.env,
    PATH: `${binDir}${path.delimiter}${localBinDir}${path.delimiter}${process.env.PATH || ''}`,
    PORT: String(port),
    NODE_ENV: 'production',
    DATA_DIR: dataDir,
  };

  if (app.isPackaged && fs.existsSync(packagedBin)) {
    backendProc = spawn(packagedBin, [], {
      cwd: path.join(process.resourcesPath, 'app-web'),
      env,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: 'ignore',
    });
  } else if (fs.existsSync(localBin)) {
    backendProc = spawn(localBin, [], {
      cwd: rootDir,
      env,
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: 'ignore',
    });
  } else {
    const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    backendProc = spawn(npxCmd, ['tsx', 'server.ts'], {
      cwd: rootDir,
      env: { ...process.env, PORT: String(port), DATA_DIR: dataDir },
      windowsHide: true,
      detached: process.platform !== 'win32',
      stdio: 'ignore',
    });
  }
}

function createTray() {
  const icon = nativeImage.createFromDataURL(TRAY_ICON_DATA_URL);
  tray = new Tray(icon);
  tray.setToolTip(`NEXUS PC Command Center (:${activePort})`);

  const buildMenu = () =>
    Menu.buildFromTemplate([
      {
        label: 'Open NEXUS PC',
        click: () => {
          if (mainWindow) {
            mainWindow.show();
            mainWindow.focus();
          }
        },
      },
      {
        label: 'Start with Windows',
        type: 'checkbox',
        checked: app.getLoginItemSettings().openAtLogin,
        click: (item) => {
          app.setLoginItemSettings({ openAtLogin: item.checked });
        },
      },
      { type: 'separator' },
      {
        label: 'Quit NEXUS PC',
        click: () => {
          isQuitting = true;
          killBackendTree();
          app.quit();
        },
      },
    ]);

  tray.setContextMenu(buildMenu());
  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function createWindow(port) {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#0e0e10',
    title: 'NEXUS PC Command Center',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.loadURL(`http://127.0.0.1:${port}`);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('close', (ev) => {
    if (!isQuitting) {
      ev.preventDefault();
      mainWindow.hide();
    }
  });
}

ipcMain.on('nexus:minimize-tray', () => {
  if (mainWindow) mainWindow.hide();
});

ipcMain.handle('nexus:toggle-autostart', (_ev, enable) => {
  app.setLoginItemSettings({ openAtLogin: Boolean(enable) });
  return app.getLoginItemSettings().openAtLogin;
});

app.whenReady().then(async () => {
  activePort = await findAvailablePort(3000);
  startBackend(activePort);
  try {
    await waitForServer(activePort);
  } catch {
    // Load anyway so user can retry or inspect
  }
  createTray();
  createWindow(activePort);
});

app.on('before-quit', () => {
  isQuitting = true;
  killBackendTree();
});

app.on('will-quit', () => {
  killBackendTree();
});

process.on('exit', () => {
  killBackendTree();
});
