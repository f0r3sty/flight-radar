(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, '0');
  const toRad = (d) => (d * Math.PI) / 180;

  function haversineKm(lat1, lon1, lat2, lon2) {
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function heightColor(alt) {
    if (alt == null) return '#9aa7bd';
    if (alt < 1000) return '#2fd671';
    if (alt < 3000) return '#35d0c0';
    if (alt < 6000) return '#f5a623';
    if (alt < 9000) return '#ff6b6b';
    return '#ff3b3b';
  }

  const PLANE_PATH =
    'M21,16v-2l-8,-5V3.5A1.5,1.5 0 0 0 11.5,2A1.5,1.5 0 0 0 10,3.5V9l-8,5v2l8,-2.5V19l-2,1.5V22l3.5,-1l3.5,1v-1.5L13,19v-5.5L21,16Z';

  function planeIcon(alt, vel, track, size) {
    const color = heightColor(alt);
    return L.divIcon({
      className: 'plane-marker',
      html: `
        <div class="plane" style="transform:rotate(${track || 0}deg);color:${color};">
          <div class="halo"></div>
          <svg viewBox="0 0 24 24">
            <path d="${PLANE_PATH}" fill="currentColor" stroke="#0b1220" stroke-width="0.7"/>
          </svg>
        </div>`,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
    });
  }

  // ---------- 天气雷达 ----------
  const RADAR_BOUNDS = [[12.2, 73], [54.2, 135]];

  function radarURL(date) {
    const ds = `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`;
    const ts = `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}000`;
    return `https://image.nmc.cn/product/${date.getUTCFullYear()}/${pad(date.getUTCMonth() + 1)}/${pad(date.getUTCDate())}/RDCP/SEVP_AOC_RDCP_SLDAS3_ECREF_ACHN_L88_PI_${ds}${ts}.PNG`;
  }

  function removeSmallComponents(d, w, h, minSize) {
    const visited = new Uint8Array(w * h);
    const stack = new Int32Array(w * h);
    const pixels = new Int32Array(w * h);
    for (let p = 0; p < w * h; p++) {
      if (d[p * 4 + 3] === 0 || visited[p]) continue;
      let sp = 0, pp = 0;
      stack[sp++] = p;
      visited[p] = 1;
      while (sp > 0) {
        const cur = stack[--sp];
        pixels[pp++] = cur;
        const x = cur % w, y = (cur / w) | 0;
        const x0 = x > 0 ? x - 1 : 0, x1 = x < w - 1 ? x + 1 : w - 1;
        const y0 = y > 0 ? y - 1 : 0, y1 = y < h - 1 ? y + 1 : h - 1;
        for (let ny = y0; ny <= y1; ny++) {
          for (let nx = x0; nx <= x1; nx++) {
            const np = ny * w + nx;
            if (visited[np] || d[np * 4 + 3] === 0) continue;
            visited[np] = 1;
            stack[sp++] = np;
          }
        }
      }
      if (pp < minSize) {
        for (let i = 0; i < pp; i++) d[pixels[i] * 4 + 3] = 0;
      }
    }
  }

  async function radarToTransparent(b64) {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await new Promise((res, rej) => { img.onload = res; img.onerror = rej; });
    const newH = Math.max(1, Math.round(img.height * 0.9));
    const cv = document.createElement('canvas');
    cv.width = img.width;
    cv.height = newH;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, img.width, newH, 0, 0, img.width, newH);
    const imgData = ctx.getImageData(0, 0, cv.width, cv.height);
    const d = imgData.data;
    const EDGE = Math.max(12, Math.round(cv.width * 0.015));
    for (let i = 0; i < d.length; i += 4) {
      const p = i / 4;
      const x = p % cv.width;
      const y = Math.floor(p / cv.width);
      const r = d[i], g = d[i + 1], b = d[i + 2];
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      const sat = mx - mn;
      if ((sat < 105 && Math.abs(g - b) < 45) || (g > r + 20 && b > r + 20 && sat < 150) || (g > r + 30 && b > r + 30 && Math.abs(g - b) < 45) || (b > r + 50 && b > g + 15 && g > r + 20) || (r > 235 && g > 235 && b > 235) || x < EDGE || y < EDGE || x >= cv.width - EDGE || y >= cv.height - EDGE) {
        d[i + 3] = 0;
      }
    }
    ctx.putImageData(imgData, 0, 0);
    removeSmallComponents(d, cv.width, cv.height, 80);
    ctx.putImageData(imgData, 0, 0);
    const out = await new Promise((res) => cv.toBlob(res, 'image/png'));
    return URL.createObjectURL(out);
  }

  // ---------- 状态 ----------
  let CENTER = [39.86, 116.33]; // 北京·丰台
  let RADIUS = 100;
  let aircraft = [];
  let radarObjectURL = null;
  let radarLayer = null;
  let pin = 'desktop';
  const ZOOM = 7;

  // ---------- 小地图 ----------
  const map = L.map('wmap', { zoomControl: false, attributionControl: false }).setView(CENTER, ZOOM);
  L.tileLayer('https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=7&x={x}&y={y}&z={z}', {
    maxZoom: 18,
    subdomains: '1234',
  }).addTo(map);

  const aircraftLayer = L.layerGroup().addTo(map);
  const alertCircle = L.circle(CENTER, {
    radius: RADIUS * 1000,
    className: 'alert-circle',
    weight: 1.5,
    color: '#ff3b3b',
    fill: true,
  }).addTo(map);

  function updateMarkers() {
    aircraftLayer.clearLayers();
    aircraft.forEach((a) => {
      const lat = a[6], lon = a[5];
      if (lat == null || lon == null) return;
      const callsign = ((a[1] || '').trim() || a[0] || '').toUpperCase();
      const m = L.marker([lat, lon], { icon: planeIcon(a[7], a[9], a[10], 18) });
      m.bindPopup(
        `<b>${callsign}</b><br>` +
        `高度：${a[7] != null ? Math.round(a[7]) + ' m' : '—'}<br>` +
        `速度：${a[9] != null ? Math.round(a[9] * 1.944) + ' kt' : '—'}`
      );
      m.on('click', () => window.radar.widgetGoto({ icao: a[0], lat, lon }));
      m.addTo(aircraftLayer);
    });
  }

  async function init() {
    const cfg = await window.radar.getConfig();
    if (Array.isArray(cfg.widgetCenter) && cfg.widgetCenter.length === 2) {
      CENTER = cfg.widgetCenter;
      map.setView(CENTER, ZOOM);
      alertCircle.setLatLng(CENTER);
      alertCircle.setRadius(RADIUS * 1000);
    }
    if (cfg.widgetRadius) {
      RADIUS = cfg.widgetRadius;
      alertCircle.setRadius(RADIUS * 1000);
    }
    $('wloc').textContent = '北京';
    poll();
    refreshRadar();
    setTimeout(() => map.invalidateSize(), 400);
    setInterval(poll, 60000);
    setInterval(refreshRadar, 6 * 60 * 1000);
  }

  async function poll() {
    const [lat, lon] = CENTER;
    const bbox = { latMin: lat - 2, lonMin: lon - 2, latMax: lat + 2, lonMax: lon + 2 };
    const res = await window.radar.getAircraft(bbox);
    const src = $('wsrc');
    if (res.ok) {
      aircraft = res.aircraft;
      render();
      updateMarkers();
      src.textContent = 'OpenSky ' + res.aircraft.length + ' 架';
      src.style.color = '';
    } else if (res.rateLimited) {
      src.textContent = 'OpenSky 限流';
      src.style.color = '#ffb020';
    } else if (res.budget) {
      src.textContent = '今日额度已用尽';
      src.style.color = '#ffb020';
    } else {
      src.textContent = '获取失败';
      src.style.color = '#ff6b6b';
    }
  }

  function render() {
    const [lat, lon] = CENTER;
    const inside = aircraft
      .map((a) => ({ a, d: a[6] != null && a[5] != null ? haversineKm(lat, lon, a[6], a[5]) : 1e9 }))
      .filter((x) => x.d <= RADIUS)
      .sort((x, y) => x.d - y.d);

    const has = inside.length > 0;
    const dot = $('wdot');
    const alertEl = $('walert');
    if (has) {
      dot.classList.add('on');
      alertEl.textContent = `警示圈内 ${inside.length} 架`;
      alertEl.style.color = '#ff3b3b';
    } else {
      dot.classList.remove('on');
      alertEl.textContent = '正常 · 圈内无航班';
      alertEl.style.color = '';
    }
  }

  async function refreshRadar() {
    const now = new Date();
    const slot = Math.floor(now.getTime() / 360000) * 360000;
    for (let i = 0; i < 6; i++) {
      try {
        const res = await window.radar.getRadarImage(radarURL(new Date(slot - i * 360000)));
        if (res.ok) {
          const url = await radarToTransparent(res.data);
          if (radarObjectURL) URL.revokeObjectURL(radarObjectURL);
          radarObjectURL = url;
          if (radarLayer) {
            radarLayer.setUrl(url);
          } else {
            radarLayer = L.imageOverlay(url, RADAR_BOUNDS, { opacity: 0.85, interactive: false }).addTo(map);
          }
          return;
        }
      } catch (e) { /* 回溯上一帧 */ }
    }
  }

  $('wclose').addEventListener('click', () => window.radar.closeWidget());
  $('wpin').addEventListener('click', () => {
    pin = pin === 'desktop' ? 'top' : 'desktop';
    window.radar.setWidgetPin(pin);
    $('wpin').textContent = pin === 'desktop' ? '📌' : '📍';
    $('wpin').title = pin === 'desktop' ? '钉在桌面（点按切到置顶）' : '置顶显示（点按切回桌面）';
  });

  init();
})();