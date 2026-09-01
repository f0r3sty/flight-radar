const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');

let win = null;
let lastFetch = 0;
const MIN_INTERVAL = 10000;
const configPath = () => path.join(app.getPath('userData'), 'config.json');

function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath(), 'utf8'));
  } catch {
    return {};
  }
}

function saveConfig(partial) {
  const cfg = Object.assign(loadConfig(), partial);
  fs.writeFileSync(configPath(), JSON.stringify(cfg, null, 2));
  return cfg;
}

async function fetchAircraft(bbox) {
  const now = Date.now();
  if (now - lastFetch < MIN_INTERVAL) {
    return { ok: false, throttled: true, wait: Math.round((MIN_INTERVAL - (now - lastFetch)) / 1000) };
  }
  lastFetch = now;

  const cfg = loadConfig();
  const hasBox = bbox && bbox.latMin != null && bbox.lonMin != null && bbox.latMax != null && bbox.lonMax != null;
  const params = hasBox
    ? `lamin=${bbox.latMin}&lomin=${bbox.lonMin}&lamax=${bbox.latMax}&lomax=${bbox.lonMax}`
    : '';
  const url = `https://opensky-network.org/api/states/all?${params}&extended=1`;
  try {
    const headers = {};
    if (cfg.openSkyUser && cfg.openSkyPass) {
      headers['Authorization'] = 'Basic ' + Buffer.from(`${cfg.openSkyUser}:${cfg.openSkyPass}`).toString('base64');
    }
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(30000) });
    if (res.status === 429) {
      const retry = res.headers.get('x-rate-limit-retry-after-seconds');
      return {
        ok: false,
        rateLimited: true,
        retryAfterSeconds: retry ? Number(retry) : 0,
        message: 'OpenSky 暂时被限流，自动降频重试中',
      };
    }
    if (!res.ok) {
      return { ok: false, status: res.status };
    }
    const data = await res.json();
    const states = (data.states || []).filter((s) => s && s[5] != null && s[6] != null);
    return { ok: true, time: data.time, aircraft: states };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 960,
    minHeight: 640,
    title: '航班扫描雷达',
    backgroundColor: '#0b1220',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  if (process.env.RADAR_SCREENSHOT) {
    setTimeout(async () => {
      try {
        const img = await win.webContents.capturePage();
        fs.writeFileSync('/tmp/radar_shot.png', img.toPNG());
        console.log('[screenshot] saved /tmp/radar_shot.png');
        app.exit(0);
      } catch (e) {
        console.error('[screenshot] fail', e);
        app.exit(1);
      }
    }, Number(process.env.RADAR_SCREENSHOT) || 8000);
  }
}

app.whenReady().then(() => {
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('aircraft:get', (_e, bbox) => fetchAircraft(bbox));
ipcMain.handle('config:get', () => loadConfig());
ipcMain.handle('config:set', (_e, partial) => saveConfig(partial));
ipcMain.handle('fetch:text', async (_e, url) => {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, text: await res.text() };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
});
ipcMain.handle('radar:img', async (_e, url) => {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) return { ok: false, status: res.status };
    const buf = Buffer.from(await res.arrayBuffer());
    return { ok: true, data: buf.toString('base64') };
  } catch (e) {
    return { ok: false, error: String(e) };
  }
});