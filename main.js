const { app, BrowserWindow, ipcMain, screen } = require('electron');
const path = require('path');
const fs = require('fs');

let win = null;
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

// ---------- OpenSky 认证：OAuth2 client credentials（用户名密码的 Basic 已被官方废弃）----------
let tokenCache = { token: null, exp: 0 };

async function getAccessToken(cfg) {
  if (!cfg.openSkyClientId || !cfg.openSkyClientSecret) return null;
  const now = Date.now();
  if (tokenCache.token && now < tokenCache.exp) return tokenCache.token;
  try {
    const res = await fetch(
      'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'client_credentials',
          client_id: cfg.openSkyClientId,
          client_secret: cfg.openSkyClientSecret,
        }).toString(),
        signal: AbortSignal.timeout(15000),
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    tokenCache = { token: data.access_token, exp: now + ((data.expires_in || 1800) - 60) * 1000 };
    return tokenCache.token;
  } catch {
    return null;
  }
}

// ---------- 请求去重 / 额度预算 / 限流退避 ----------
const MIN_GAP = 3000;       // 两次不同请求之间的最小间隔（ms）
const CACHE_MS = 8000;      // 相同 URL 结果缓存时长（ms）
const urlCache = new Map(); // url -> { ts, payload }
const inflight = new Map(); // url -> Promise（合并挂件/主窗并发）
let lastFetch = 0;
let lastRemaining = null;
let rateLimitedUntil = 0;

function creditCost(bbox) {
  if (!bbox || bbox.latMin == null) return 4; // 全球 / >400 sq°
  const area = Math.abs(bbox.latMax - bbox.latMin) * Math.abs(bbox.lonMax - bbox.lonMin);
  if (area <= 25) return 1;
  if (area <= 100) return 2;
  if (area <= 400) return 3;
  return 4;
}

function recentSpend() {
  const log = Array.isArray(loadConfig().creditLog) ? loadConfig().creditLog : [];
  const cut = Date.now() - 24 * 3600 * 1000;
  return log.filter((e) => e && e.t > cut);
}

function addSpend(cost) {
  const log = recentSpend();
  log.push({ t: Date.now(), c: cost });
  saveConfig({ creditLog: log });
}

function buildUrl(bbox) {
  const hasBox = bbox && bbox.latMin != null && bbox.lonMin != null && bbox.latMax != null && bbox.lonMax != null;
  const params = hasBox
    ? `lamin=${bbox.latMin}&lomin=${bbox.lonMin}&lamax=${bbox.latMax}&lomax=${bbox.lonMax}`
    : '';
  return `https://opensky-network.org/api/states/all?${params}&extended=1`;
}

async function doFetch(url, cfg) {
  const headers = {};
  const token = await getAccessToken(cfg);
  if (token) {
    headers['Authorization'] = 'Bearer ' + token;
  } else if (cfg.openSkyUser && cfg.openSkyPass) {
    // 兼容旧配置：官方已不接受 Basic，仅作兜底尝试
    headers['Authorization'] =
      'Basic ' + Buffer.from(`${cfg.openSkyUser}:${cfg.openSkyPass}`).toString('base64');
  }
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(30000) });
  const remaining = res.headers.get('x-rate-limit-remaining');
  if (remaining != null) lastRemaining = Number(remaining);
  if (res.status === 429) {
    const retry = Number(res.headers.get('x-rate-limit-retry-after-seconds') || 0) || 300;
    rateLimitedUntil = Date.now() + retry * 1000;
    saveConfig({ rateLimitedUntil });
    return {
      ok: false,
      rateLimited: true,
      retryAfterSeconds: retry,
      remaining: lastRemaining,
      message: 'OpenSky 暂时被限流，自动降频重试中',
    };
  }
  if (!res.ok) return { ok: false, status: res.status, remaining: lastRemaining };
  const data = await res.json();
  const states = (data.states || []).filter((s) => s && s[5] != null && s[6] != null);
  return { ok: true, time: data.time, aircraft: states, remaining: lastRemaining };
}

async function fetchAircraft(bbox) {
  const now = Date.now();

  if (rateLimitedUntil > now) {
    return {
      ok: false,
      rateLimited: true,
      retryAfterSeconds: Math.round((rateLimitedUntil - now) / 1000),
      remaining: lastRemaining,
    };
  }

  const url = buildUrl(bbox);
  const cached = urlCache.get(url);
  if (cached && now - cached.ts < CACHE_MS) return cached.payload;
  if (inflight.has(url)) return inflight.get(url);

  const cfg = loadConfig();

  const budget =
    Number(cfg.dailyBudget) > 0
      ? Number(cfg.dailyBudget)
      : cfg.openSkyClientId && cfg.openSkyClientSecret
        ? 3500 // 标准用户 4000/天，留余量
        : 380; // 匿名仅 400/天
  const cost = creditCost(bbox);
  const spent = recentSpend().reduce((a, e) => a + (e.c || 0), 0);
  if (spent + cost > budget) {
    return {
      ok: false,
      budget: true,
      spent,
      budgetLimit: budget,
      remaining: lastRemaining,
      message: `今日额度已用 ${spent}/${budget}，暂停刷新`,
    };
  }

  const wait = lastFetch + MIN_GAP - now;
  if (wait > 0) {
    if (cached) return cached.payload;
    return { ok: false, throttled: true, wait: Math.round(wait / 1000) };
  }
  lastFetch = now;

  const p = doFetch(url, cfg)
    .then((payload) => {
      if (payload.ok) {
        urlCache.set(url, { ts: Date.now(), payload });
        addSpend(cost);
      }
      return payload;
    })
    .catch((e) => ({ ok: false, error: String(e) }))
    .finally(() => inflight.delete(url));
  inflight.set(url, p);
  return p;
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
  const cfg0 = loadConfig();
  if (cfg0.rateLimitedUntil && cfg0.rateLimitedUntil > Date.now()) {
    rateLimitedUntil = cfg0.rateLimitedUntil;
  }
  if (process.env.WIDGET_ONLY) {
    openWidgetWindow();
  } else {
    createWindow();
    openWidgetWindow();
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

// ---------- 挂件模式 ----------
let widgetWin = null;

function openWidgetWindow() {
  if (widgetWin && !widgetWin.isDestroyed()) {
    widgetWin.show();
    widgetWin.focus();
    return;
  }
  const cfg = loadConfig();
  const area = screen.getPrimaryDisplay().workAreaSize;
  const W = 420, H = 292;
  const wx0 = Number.isFinite(cfg.widgetX) ? cfg.widgetX : area.width - W - 24;
  const wy0 = Number.isFinite(cfg.widgetY) ? cfg.widgetY : area.height - H - 60;
  const ds = screen.getAllDisplays();
  const dl = Math.min(...ds.map((d) => d.workArea.x));
  const dt = Math.min(...ds.map((d) => d.workArea.y));
  const dr = Math.max(...ds.map((d) => d.workArea.x + d.workArea.width));
  const db = Math.max(...ds.map((d) => d.workArea.y + d.workArea.height));
  const wx = Math.max(dl, Math.min(wx0, dr - W));
  const wy = Math.max(dt, Math.min(wy0, db - H));
  widgetWin = new BrowserWindow({
    width: W,
    height: H,
    x: wx,
    y: wy,
    frame: false,
    transparent: true,
    resizable: false,
    hasShadow: false,
    skipTaskbar: true,
    fullscreenable: false,
    alwaysOnTop: true,
    title: '航班雷达挂件',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  widgetWin.loadFile(path.join(__dirname, 'renderer', 'widget.html'));

  if (process.env.WIDGET_SCREENSHOT) {
    setTimeout(async () => {
      try {
        const img = await widgetWin.webContents.capturePage();
        fs.writeFileSync('/tmp/widget_shot.png', img.toPNG());
        console.log('[widget-screenshot] saved /tmp/widget_shot.png');
        app.exit(0);
      } catch (e) {
        console.error('[widget-screenshot] fail', e);
        app.exit(1);
      }
    }, Number(process.env.WIDGET_SCREENSHOT) || 12000);
  }

  const pin = cfg.widgetPin || 'desktop';
  try { widgetWin.setAlwaysOnTop(true, pin === 'top' ? 'floating' : 'desktop'); } catch (e) {}
  widgetWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: pin === 'top' });

  widgetWin.on('moved', () => {
    const [x, y] = widgetWin.getPosition();
    saveConfig({ widgetX: x, widgetY: y });
  });
  widgetWin.on('closed', () => { widgetWin = null; });
}

ipcMain.handle('widget:open', () => {
  openWidgetWindow();
  return true;
});

ipcMain.handle('widget:goto', (_e, data) => {
  if (win && !win.isDestroyed()) {
    win.show();
    win.focus();
    win.webContents.send('goto-icao', data);
  }
  return true;
});

ipcMain.handle('widget:close', () => {
  if (widgetWin && !widgetWin.isDestroyed()) widgetWin.close();
  widgetWin = null;
  return true;
});

ipcMain.handle('widget:pin', (_e, mode) => {
  saveConfig({ widgetPin: mode });
  if (widgetWin && !widgetWin.isDestroyed()) {
    try { widgetWin.setAlwaysOnTop(true, mode === 'top' ? 'floating' : 'desktop'); } catch (e) {}
    widgetWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: mode === 'top' });
  }
  return mode;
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