'use strict';

/**
 * KaraoQueue desktop host (Electron).
 *
 * Runs the existing Express + Socket.IO server in-process and opens the
 * host screen against it. All mutable state (SQLite file, uploads) lives
 * under app.getPath('userData') so the packaged app is just code — copying
 * that folder copies a whole karaoke box.
 *
 * The server is started BEFORE any window opens; we poll /api/health until
 * it answers instead of guessing a startup delay.
 */

const { app, BrowserWindow, dialog, Menu, Tray, nativeImage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const crypto = require('node:crypto');

const PORT = Number(process.env.KARAO_PORT || process.env.PORT || 5000);
const HOST = process.env.HOST || '0.0.0.0';

let mainWindow = null;
let tray = null;
let serverModule = null;
let publicUrl = `http://localhost:${PORT}`;

const isDev = !app.isPackaged;

/** First non-internal IPv4 — what phones use to reach this PC. */
function lanIp() {
  const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) {
    for (const iface of list || []) {
      if (iface.family === 'IPv4' && !iface.internal) return iface.address;
    }
  }
  return 'localhost';
}

/**
 * Resolve repo/packaged paths for the server code and built client.
 * Dev:  <repo>/server, <repo>/client/dist
 * Prod: resources/server + resources/client (see electron-builder.yml)
 */
function resolvePaths() {
  if (isDev) {
    const repo = path.resolve(__dirname, '..');
    return {
      serverDir: path.join(repo, 'server'),
      clientDist: path.join(repo, 'client', 'dist'),
    };
  }
  const resources = process.resourcesPath;
  return {
    serverDir: path.join(resources, 'server'),
    clientDist: path.join(resources, 'client'),
  };
}

/**
 * The embedded server runs with NODE_ENV=production, which requires a
 * JWT_SECRET (server/src/config/env.js fails fast otherwise). A desktop
 * user shouldn't have to set env vars, so generate a random secret once
 * and persist it in userData next to the DB/uploads — reusing the same
 * secret across restarts keeps admin sessions valid. An explicitly set
 * JWT_SECRET env var still wins (for custom installs).
 */
function loadOrCreateJwtSecret(userData) {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  const secretFile = path.join(userData, '.jwt-secret');
  try {
    const existing = fs.readFileSync(secretFile, 'utf8').trim();
    if (existing.length >= 32) return existing;
  } catch {
    /* missing/unreadable — generate below */
  }
  const secret = crypto.randomBytes(48).toString('hex');
  // Write to a temp file then rename so a crash mid-write can't leave a
  // truncated secret that would invalidate sessions on the next boot.
  const tmpFile = `${secretFile}.tmp`;
  fs.writeFileSync(tmpFile, `${secret}\n`, { mode: 0o600 });
  fs.renameSync(tmpFile, secretFile);
  return secret;
}

function configureEnv(userData, clientDist) {
  const dataDir = path.join(userData, 'data');
  const uploadDir = path.join(userData, 'uploads');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(uploadDir, { recursive: true });

  const url = `http://${lanIp()}:${PORT}`;

  process.env.NODE_ENV = 'production';
  process.env.PORT = String(PORT);
  process.env.HOST = HOST;
  process.env.DB_FILE = path.join(dataDir, 'karaoke.db');
  process.env.UPLOAD_DIR = uploadDir;
  process.env.CLIENT_DIST = clientDist;
  process.env.JWT_SECRET = loadOrCreateJwtSecret(userData);
  // Desktop is served over plain HTTP on the LAN (no TLS), so Secure
  // cookies would never be sent back by browsers/phones.
  process.env.COOKIE_SECURE = 'false';
  process.env.PUBLIC_CLIENT_URL = url;
  process.env.CLIENT_ORIGIN = [
    `http://localhost:${PORT}`,
    url,
    'capacitor://localhost',
  ].join(',');

  return { dataDir, uploadDir, publicUrl: url };
}

function waitForHealth(timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const retry = () => {
      if (Date.now() > deadline) {
        reject(new Error(`Server did not answer on port ${PORT} within ${timeoutMs}ms`));
        return;
      }
      setTimeout(attempt, 250);
    };
    const attempt = () => {
      const req = http.get(
        { host: '127.0.0.1', port: PORT, path: '/api/health', timeout: 1500 },
        (res) => {
          res.resume();
          if (res.statusCode === 200) resolve();
          else retry();
        }
      );
      req.on('error', retry);
      req.on('timeout', () => {
        req.destroy();
        retry();
      });
    };
    attempt();
  });
}

async function startEmbeddedServer(paths) {
  const userData = app.getPath('userData');
  const configured = configureEnv(userData, paths.clientDist);
  publicUrl = configured.publicUrl;

  serverModule = require(path.join(paths.serverDir, 'src', 'server.js'));
  await serverModule.startServer();
  await waitForHealth();
  console.log(`[desktop] KaraoQueue ready at ${publicUrl} (data: ${userData})`);
  return publicUrl;
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: 'KaraoQueue — Host',
    autoHideMenuBar: true,
    backgroundColor: '#0b0f1a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
    },
  });

  mainWindow.loadURL(`http://localhost:${PORT}/`);

  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.key === 'F11') {
      event.preventDefault();
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Closing hides to tray (server must stay up for phones); tray Quit exits.
  mainWindow.on('close', (event) => {
    if (!app.isQuiting && tray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  return mainWindow;
}

function showWindow() {
  if (!mainWindow) createWindow();
  else {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
}

function createTray() {
  const iconPath = path.join(__dirname, 'build', 'icon.png');
  const icon = fs.existsSync(iconPath)
    ? nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 })
    : nativeImage.createEmpty();
  tray = new Tray(icon);
  tray.setToolTip(`KaraoQueue — ${publicUrl}`);
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Host Screen', click: showWindow },
      { label: `Phones join at ${publicUrl}`, enabled: false },
      { type: 'separator' },
      {
        label: 'Quit KaraoQueue',
        click: () => {
          app.isQuiting = true;
          app.quit();
        },
      },
    ])
  );
  tray.on('click', showWindow);
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', showWindow);

  app.whenReady().then(async () => {
    try {
      const paths = resolvePaths();
      if (!fs.existsSync(path.join(paths.clientDist, 'index.html'))) {
        dialog.showErrorBox(
          'KaraoQueue — client not built',
          `Built client not found at:\n${paths.clientDist}\n\nRun: npm --prefix ../client run build`
        );
        app.quit();
        return;
      }
      await startEmbeddedServer(paths);
      createTray();
      createWindow();
    } catch (err) {
      console.error('[desktop] failed to start:', err);
      dialog.showErrorBox(
        'KaraoQueue failed to start',
        `${err.message}\n\nData folder: ${app.getPath('userData')}`
      );
      app.quit();
    }
  });

  app.on('before-quit', async (event) => {
    if (app.isQuiting && serverModule?.shutdown) {
      event.preventDefault();
      try {
        await serverModule.shutdown('desktop-quit');
      } catch {
        /* already closed */
      }
      app.exit(0);
    }
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin' && !tray) app.quit();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && serverModule) showWindow();
  });
}
