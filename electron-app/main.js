const { app, BrowserWindow, Menu, ipcMain, shell, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const net = require('net');
const http = require('http');
const https = require('https');
const crypto = require('crypto');
const { spawn } = require('child_process');
const Store = require('electron-store');
const pkg = require('./package.json');
const { checkForUpdates } = require('./updater');

const store = new Store({
  name: 'dailynotes-desktop-config',
  defaults: {
    mode: null, // 'local' | 'remote' | null
    remoteUrl: '',
    windowBounds: { width: 1280, height: 840 },
  },
});

let mainWindow = null;
let backendProcess = null;
let backendPort = null;
let isQuitting = false;

// Ensure single instance
const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

function getLocalDataDir() {
  const dir = path.join(app.getPath('userData'), 'data');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function getOrCreateLocalSecrets() {
  let secrets = store.get('localSecrets');
  if (!secrets || !secrets.apiSecretKey || !secrets.dbEncryptionKey) {
    secrets = {
      apiSecretKey: crypto.randomBytes(24).toString('hex'),
      dbEncryptionKey: crypto.randomBytes(16).toString('hex'),
    };
    store.set('localSecrets', secrets);
  }
  return secrets;
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

function httpRequest(urlString, { method = 'GET', headers = {}, timeout = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlString);
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.request(
      {
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
        path: parsed.pathname + parsed.search,
        method,
        headers,
        timeout,
      },
      (res) => {
        let body = '';
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          resolve({ statusCode: res.statusCode, body });
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Request timed out')));
    req.end();
  });
}

async function waitForHealth(port, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (!backendProcess || backendProcess.exitCode !== null) {
      throw new Error('Local backend exited unexpectedly while starting.');
    }
    try {
      const res = await httpRequest(`http://127.0.0.1:${port}/health`, { timeout: 1500 });
      if (res.statusCode === 200) {
        return;
      }
    } catch (_) {
      // Server not ready yet
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Timed out waiting for local DailyNotes server to start.');
}

function resolveBackendCommand() {
  const exeName = process.platform === 'win32' ? 'dailynotes-server.exe' : 'dailynotes-server';

  if (app.isPackaged) {
    const bundledExe = path.join(process.resourcesPath, 'backend', exeName);
    if (!fs.existsSync(bundledExe)) {
      throw new Error(`Bundled backend not found at ${bundledExe}`);
    }
    return {
      command: bundledExe,
      args: [],
      cwd: path.dirname(bundledExe),
    };
  }

  // Development fallback: check built PyInstaller output first, then local Python
  const repoRoot = path.resolve(__dirname, '..');
  const devBundledExe = path.join(repoRoot, 'desktop-dist', 'dailynotes-server', exeName);
  if (fs.existsSync(devBundledExe)) {
    return {
      command: devBundledExe,
      args: [],
      cwd: path.dirname(devBundledExe),
    };
  }

  const venvPython =
    process.platform === 'win32'
      ? path.join(repoRoot, 'venv', 'Scripts', 'python.exe')
      : path.join(repoRoot, 'venv', 'bin', 'python');
  const pythonBin = fs.existsSync(venvPython)
    ? venvPython
    : process.platform === 'win32'
      ? 'python'
      : 'python3';

  return {
    command: pythonBin,
    args: [path.join(repoRoot, 'desktop_server.py')],
    cwd: repoRoot,
  };
}

function stopLocalBackend() {
  return new Promise((resolve) => {
    if (!backendProcess || backendProcess.exitCode !== null) {
      backendProcess = null;
      backendPort = null;
      resolve();
      return;
    }

    const proc = backendProcess;
    backendProcess = null;
    backendPort = null;

    const timer = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch (_) {}
      resolve();
    }, 4000);

    proc.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });

    try {
      proc.kill('SIGTERM');
    } catch (_) {
      clearTimeout(timer);
      resolve();
    }
  });
}

async function startLocalMode() {
  await stopLocalBackend();

  const port = await findFreePort();
  const dataDir = getLocalDataDir();
  const secrets = getOrCreateLocalSecrets();
  const desktopAuthToken = crypto.randomBytes(32).toString('hex');
  const { command, args, cwd } = resolveBackendCommand();

  const env = {
    ...process.env,
    DATA_DIR: dataDir,
    API_SECRET_KEY: secrets.apiSecretKey,
    DB_ENCRYPTION_KEY: secrets.dbEncryptionKey,
    DESKTOP_LOCAL_MODE: 'true',
    DESKTOP_AUTH_TOKEN: desktopAuthToken,
    APP_URL: `http://127.0.0.1:${port}`,
    PYTHONUNBUFFERED: '1',
  };

  let stderrTail = '';
  backendPort = port;
  backendProcess = spawn(command, [...args, '--host', '127.0.0.1', '--port', String(port)], {
    cwd,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  backendProcess.stderr.on('data', (chunk) => {
    stderrTail = (stderrTail + chunk.toString()).slice(-2000);
  });

  backendProcess.on('exit', (code) => {
    if (!isQuitting && backendPort === port && code !== 0 && code !== null) {
      console.error(`Local backend exited with code ${code}:\n${stderrTail}`);
    }
  });

  try {
    await waitForHealth(port);
  } catch (err) {
    await stopLocalBackend();
    throw new Error(`${err.message}${stderrTail ? `\n\n${stderrTail.trim()}` : ''}`);
  }

  // Request auto-login JWT for the local SQLite user
  const loginRes = await httpRequest(`http://127.0.0.1:${port}/api/desktop-auto-login`, {
    method: 'POST',
    headers: {
      'X-Desktop-Auth': desktopAuthToken,
    },
    timeout: 5000,
  });

  if (loginRes.statusCode !== 200) {
    await stopLocalBackend();
    throw new Error(`Local auto-login failed (HTTP ${loginRes.statusCode}).`);
  }

  const { access_token: accessToken } = JSON.parse(loginRes.body);
  store.set('mode', 'local');

  const baseUrl = `http://127.0.0.1:${port}`;
  // Load lightweight same-origin endpoint first so localStorage is scoped to baseUrl
  await mainWindow.loadURL(`${baseUrl}/health`);
  await mainWindow.webContents.executeJavaScript(
    `localStorage.setItem('dn-token', ${JSON.stringify(accessToken)});`
  );
  await mainWindow.loadURL(`${baseUrl}/`);
}

function normalizeServerUrl(rawUrl) {
  let trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    throw new Error('Server URL cannot be empty.');
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  const parsed = new URL(trimmed);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are supported.');
  }
  return parsed.origin + parsed.pathname.replace(/\/+$/, '');
}

async function testRemoteUrl(rawUrl) {
  const normalizedUrl = normalizeServerUrl(rawUrl);
  // Prefer /health, fall back to root URL if behind a custom proxy
  try {
    const res = await httpRequest(`${normalizedUrl}/health`, { timeout: 8000 });
    if (res.statusCode >= 200 && res.statusCode < 400) {
      return { ok: true, normalizedUrl };
    }
  } catch (_) {
    // Fall through to root check
  }

  const rootRes = await httpRequest(`${normalizedUrl}/`, { timeout: 8000 });
  if (rootRes.statusCode >= 200 && rootRes.statusCode < 400) {
    return { ok: true, normalizedUrl };
  }
  throw new Error(`Server responded with HTTP ${rootRes.statusCode}.`);
}

async function startRemoteMode(rawUrl) {
  const normalizedUrl = normalizeServerUrl(rawUrl);
  await stopLocalBackend();
  store.set('mode', 'remote');
  store.set('remoteUrl', normalizedUrl);
  await mainWindow.loadURL(normalizedUrl);
}

async function showSetupScreen() {
  await stopLocalBackend();
  await mainWindow.loadFile(path.join(__dirname, 'setup.html'));
}

function buildMenu() {
  const isMac = process.platform === 'darwin';

  const appActions = [
    {
      label: 'Switch Server / Mode...',
      accelerator: 'CmdOrCtrl+Shift+S',
      click: () => {
        if (mainWindow) {
          showSetupScreen();
        }
      },
    },
    {
      label: 'Open Local Data Folder',
      click: () => {
        shell.openPath(getLocalDataDir());
      },
    },
    {
      label: 'Check for Updates...',
      click: () => {
        checkForUpdates({ silent: false, parentWindow: mainWindow });
      },
    },
  ];

  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' },
              { type: 'separator' },
              ...appActions,
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { role: 'quit' },
            ],
          },
        ]
      : [
          {
            label: 'File',
            submenu: [...appActions, { type: 'separator' }, { role: 'quit' }],
          },
        ]),
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  const bounds = store.get('windowBounds') || { width: 1280, height: 840 };

  mainWindow = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    x: bounds.x,
    y: bounds.y,
    minWidth: 800,
    minHeight: 600,
    title: 'DailyNotes',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.on('close', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      store.set('windowBounds', mainWindow.getBounds());
    }
  });

  // Open external links in the system browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const SETUP_HTML_PATH = path.join(__dirname, 'setup.html');

function assertSetupSender(event) {
  const senderUrl = event.senderFrame ? event.senderFrame.url : '';
  if (!senderUrl.startsWith('file://') || !senderUrl.endsWith('/setup.html')) {
    throw new Error('Unauthorized IPC call');
  }
}

// IPC handlers for setup.html
ipcMain.handle('desktop:get-config', (event) => {
  assertSetupSender(event);
  return {
    mode: store.get('mode'),
    remoteUrl: store.get('remoteUrl'),
    dataDir: getLocalDataDir(),
    appVersion: pkg.version,
    releaseTag: pkg.releaseTag || '',
  };
});

ipcMain.handle('desktop:start-local', async (event) => {
  assertSetupSender(event);
  try {
    await startLocalMode();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('desktop:test-remote', async (event, url) => {
  assertSetupSender(event);
  try {
    return await testRemoteUrl(url);
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('desktop:start-remote', async (event, url) => {
  assertSetupSender(event);
  try {
    await startRemoteMode(url);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('desktop:open-data-folder', async (event) => {
  assertSetupSender(event);
  await shell.openPath(getLocalDataDir());
});

app.whenReady().then(async () => {
  buildMenu();
  createWindow();

  const savedMode = store.get('mode');
  const savedRemoteUrl = store.get('remoteUrl');

  try {
    if (savedMode === 'local') {
      await startLocalMode();
    } else if (savedMode === 'remote' && savedRemoteUrl) {
      await startRemoteMode(savedRemoteUrl);
    } else {
      await showSetupScreen();
    }
  } catch (err) {
    console.error('Startup error:', err);
    await dialog.showMessageBox(mainWindow, {
      type: 'error',
      title: 'DailyNotes Startup Error',
      message: 'Could not open your saved DailyNotes mode.',
      detail: err.message,
    });
    await showSetupScreen();
  }

  // Non-blocking check for newer GitHub releases
  setTimeout(() => {
    checkForUpdates({ silent: true, parentWindow: mainWindow });
  }, 5000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
      const mode = store.get('mode');
      if (mode === 'local' && backendPort) {
        mainWindow.loadURL(`http://127.0.0.1:${backendPort}/`);
      } else if (mode === 'remote' && store.get('remoteUrl')) {
        mainWindow.loadURL(store.get('remoteUrl'));
      } else {
        showSetupScreen();
      }
    }
  });
});

app.on('before-quit', async (event) => {
  if (!isQuitting && backendProcess) {
    event.preventDefault();
    isQuitting = true;
    await stopLocalBackend();
    app.quit();
  } else {
    isQuitting = true;
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
