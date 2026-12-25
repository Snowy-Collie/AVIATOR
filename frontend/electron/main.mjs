import { app, BrowserWindow } from 'electron';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Enable WebGL, GPU rasterization, and SwiftShader software WebGL fallback (critical on Electron 33 / Chromium 130+ Windows builds)
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-webgl');
app.commandLine.appendSwitch('enable-accelerated-2d-canvas');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.commandLine.appendSwitch('enable-unsafe-swiftshader');
if (process.platform === 'win32') {
  // Prevent Electron 33 Windows ANGLE D3D11 GPU process crash (0xC0000005) under dual WebGL2 contexts (MapLibre + Deck.gl)
  app.commandLine.appendSwitch('use-gl', 'angle');
  app.commandLine.appendSwitch('use-angle', 'gl');
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.pbf': 'application/x-protobuf',
};

let localServer = null;

function startLocalStaticServer(distDir) {
  const resolvedDist = path.resolve(distDir);

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
        let pathname = decodeURIComponent(parsedUrl.pathname);

        // Return clean 404 JSON for /api/* in standalone offline desktop mode so frontend immediately uses bundled fallback data
        if (pathname.startsWith('/api/')) {
          const payload = Buffer.from(
            JSON.stringify({ detail: 'Standalone desktop mode (offline static bundle active)' }),
            'utf-8'
          );
          res.writeHead(404, {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Length': payload.length,
            'Access-Control-Allow-Origin': '*',
          });
          res.end(payload);
          return;
        }

        if (pathname === '/' || pathname === '') {
          pathname = '/index.html';
        }

        const relPath = pathname.replace(/^[/\\]+/, '');
        let filePath = path.resolve(resolvedDist, relPath);

        // Prevent directory traversal outside dist/
        if (!filePath.startsWith(resolvedDist)) {
          res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Forbidden');
          return;
        }

        const exists = fs.existsSync(filePath) && !fs.statSync(filePath).isDirectory();
        if (!exists) {
          // Do not mask missing static assets (JS/CSS/JSON/images) as index.html
          if (path.extname(pathname)) {
            res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end(`Not Found: ${pathname}`);
            return;
          }
          filePath = path.join(resolvedDist, 'index.html');
        }

        const ext = path.extname(filePath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';
        const data = fs.readFileSync(filePath);

        res.writeHead(200, {
          'Content-Type': contentType,
          'Content-Length': data.length,
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-cache',
        });
        res.end(data);
      } catch (err) {
        const msg = 'Internal Server Error: ' + (err && err.message ? err.message : String(err));
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end(msg);
      }
    });

    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      localServer = server;
      resolve(port);
    });
  });
}

async function createWindow() {
  const distDir = path.join(__dirname, '..', 'dist');
  const port = await startLocalStaticServer(distDir);

  const win = new BrowserWindow({
    width: 1520,
    height: 940,
    minWidth: 1024,
    minHeight: 720,
    show: false,
    backgroundColor: '#09090b',
    title: 'AVIATOR EFB | 4D Flight Route & GIS Smart NOTAM Analyzer',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      webgl: true,
      backgroundThrottling: false,
    },
  });

  // Use a standard Chromium User-Agent (without Electron token) so external map tile CDNs never block requests
  const cleanUserAgent = win.webContents
    .getUserAgent()
    .replace(/\s*Electron\/[^\s]+/i, '');
  win.webContents.setUserAgent(cleanUserAgent);

  // Prevent initial white flash before dark UI paints
  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) {
      win.show();
    }
  });
  setTimeout(() => {
    if (!win.isDestroyed() && !win.isVisible()) {
      win.show();
    }
  }, 2500);

  // Allow F12 or Ctrl/Cmd+Shift+I to toggle DevTools for diagnostics
  win.webContents.on('before-input-event', (event, input) => {
    if (
      input.type === 'keyDown' &&
      (input.key === 'F12' ||
        ((input.control || input.meta) && input.shift && input.key.toLowerCase() === 'i'))
    ) {
      win.webContents.toggleDevTools();
      event.preventDefault();
    }
  });

  win.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    console.error(`[AVIATOR-EFB] Failed to load ${validatedURL}: (${errorCode}) ${errorDescription}`);
  });

  win.webContents.on('render-process-gone', (_event, details) => {
    console.error('[AVIATOR-EFB] Renderer process gone:', details);
    if (!win.isDestroyed() && details.reason !== 'clean-exit') {
      win.loadURL(`http://127.0.0.1:${port}/#/efb`).catch(() => {});
    }
  });

  // Load the EFB Cockpit view over local loopback HTTP so MapLibre WebGL workers & JSON fetches succeed
  await win.loadURL(`http://127.0.0.1:${port}/#/efb`);
}

app.whenReady().then(() => {
  createWindow().catch((err) => {
    console.error('[AVIATOR-EFB] Failed to initialize main window:', err);
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow().catch((err) => {
        console.error('[AVIATOR-EFB] Failed to recreate window:', err);
      });
    }
  });
});

app.on('window-all-closed', () => {
  if (localServer) {
    try {
      localServer.close();
    } catch {
      // ignore
    }
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
