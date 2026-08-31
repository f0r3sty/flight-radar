(function () {
  'use strict';

  // ---------- 工具 ----------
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

  // 高度 -> 颜色
  function heightColor(alt) {
    if (alt == null) return '#9aa7bd';
    if (alt < 1000) return '#2fd671';     // 低空 绿
    if (alt < 3000) return '#35d0c0';     // 青
    if (alt < 6000) return '#f5a623';     // 橙
    if (alt < 9000) return '#ff6b6b';     // 深红
    return '#ff3b3b';                     // 高空 亮红
  }

  // 高度/速度 -> 机型大小（OpenSky 无机型字段，用规则近似）
  function planeSize(alt, vel) {
    if (alt > 7500 || vel > 206) return 40;   // 大型（干线/宽体）
    if (alt > 2500 || vel > 120) return 30;   // 中型
    return 21;                                // 小型/通航
  }

  const PLANE_PATH =
    'M21,16v-2l-8,-5V3.5A1.5,1.5 0 0 0 11.5,2A1.5,1.5 0 0 0 10,3.5V9l-8,5v2l8,-2.5V19l-2,1.5V22l3.5,-1l3.5,1v-1.5L13,19v-5.5L21,16Z';

  function planeIcon(alt, vel, track, size) {
    const color = heightColor(alt);
    const html = `
      <div class="plane" style="transform:rotate(${track || 0}deg);color:${color};">
        <div class="halo"></div>
        <svg viewBox="0 0 24 24">
          <path d="${PLANE_PATH}" fill="currentColor" stroke="#0b1220" stroke-width="0.7"/>
        </svg>
      </div>`;
    return L.divIcon({
      className: 'plane-marker',
      html,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
    });
  }

  // ---------- 地图 ----------
  const map = L.map('map', { zoomControl: true }).setView([20, 0], 2);

  const MAP_SOURCES = {
    gaode: () => L.tileLayer('https://webrd0{s}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=7&x={x}&y={y}&z={z}', {
      maxZoom: 18,
      subdomains: '1234',
      attribution: '&copy; 高德地图',
    }),
    osm: () => L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; OpenStreetMap',
    }),
  };
  const SOURCE_ORDER = ['gaode', 'osm'];
  let sourceIdx = 0;
  let tileFailCount = 0;
  let baseLayer = null;

  function bindTileError() {
    baseLayer.on('tileerror', () => {
      tileFailCount++;
      if (tileFailCount >= 8) {
        tileFailCount = 0;
        switchMapSource();
      }
    });
  }
  function switchMapSource() {
    sourceIdx = (sourceIdx + 1) % SOURCE_ORDER.length;
    if (baseLayer) map.removeLayer(baseLayer);
    baseLayer = MAP_SOURCES[SOURCE_ORDER[sourceIdx]]().addTo(map);
    bindTileError();
    $('srcStatus').className = 'srcStatus warn';
    $('srcStatus').textContent = '已切换地图源：' + (SOURCE_ORDER[sourceIdx] === 'gaode' ? '高德' : 'OSM');
  }
  baseLayer = MAP_SOURCES.gaode().addTo(map);
  bindTileError();

  // ---------- 经纬网格线 ----------
  const SVG_NS = 'http://www.w3.org/2000/svg';

  L.Graticule = L.Layer.extend({
    options: { pane: 'graticulePane' },
    onAdd(map) {
      this._map = map;
      const pane = this.getPane();
      this._container = document.createElementNS(SVG_NS, 'svg');
      L.DomUtil.addClass(this._container, 'leaflet-zoom-animated');
      this._container.setAttribute('style', 'position:absolute;left:0;top:0');
      this._container.setAttribute('width', map.getSize().x);
      this._container.setAttribute('height', map.getSize().y);
      pane.appendChild(this._container);
      map.on('moveend zoomend viewreset resize', this._redraw, this);
      this._redraw();
    },
    onRemove() {
      this._map.off('moveend zoomend viewreset resize', this._redraw, this);
      if (this._container && this._container.parentNode) {
        this._container.parentNode.removeChild(this._container);
      }
    },
    _interval() {
      const z = this._map.getZoom();
      if (z <= 3) return 30;
      if (z <= 5) return 15;
      if (z <= 7) return 5;
      if (z <= 9) return 2;
      if (z <= 11) return 1;
      return 0.5;
    },
    _redraw() {
      const map = this._map;
      const svg = this._container;
      const bounds = map.getBounds();
      const step = this._interval();
      const labelStep = step < 1 ? 1 : step;
      const latMin = Math.floor(bounds.getSouth() / step) * step;
      const latMax = Math.ceil(bounds.getNorth() / step) * step;
      const lonMin = Math.floor(bounds.getWest() / step) * step;
      const lonMax = Math.ceil(bounds.getEast() / step) * step;
      const S = 0.5;

      svg.setAttribute('width', map.getSize().x);
      svg.setAttribute('height', map.getSize().y);
      svg.textContent = '';

      function linePath(points) {
        let d = '';
        points.forEach((ll, i) => {
          const p = map.latLngToContainerPoint(ll);
          d += (i === 0 ? 'M' : 'L') + p.x.toFixed(1) + ',' + p.y.toFixed(1);
        });
        return d;
      }
      function addLine(d, major) {
        const path = document.createElementNS(SVG_NS, 'path');
        path.setAttribute('d', d);
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', major ? '#a9c2d8' : '#cddae6');
        path.setAttribute('stroke-width', major ? 1 : 0.7);
        svg.appendChild(path);
      }
      function addLabel(lat, lon, txt) {
        const p = map.latLngToContainerPoint([lat, lon]);
        if (p.x < 4 || p.x > map.getSize().x - 26 || p.y < 4 || p.y > map.getSize().y - 16) return;
        const t = document.createElementNS(SVG_NS, 'text');
        t.setAttribute('x', p.x + 3);
        t.setAttribute('y', p.y - 2);
        t.setAttribute('font-size', '9');
        t.setAttribute('fill', '#a9c2d8');
        t.textContent = txt;
        svg.appendChild(t);
      }

      // 经线（竖直）
      for (let lon = lonMin; lon <= lonMax; lon += step) {
        if (Math.abs(lon) < 1e-9) lon = 0;
        const pts = [];
        for (let lat = latMin; lat <= latMax + 1e-9; lat += S) pts.push([lat, lon]);
        addLine(linePath(pts), lon === 0 || Math.abs(lon) === 90);
        if (Math.round((lon - lonMin) / step) % Math.round(labelStep / step) === 0) {
          addLabel(latMin + 1.2, lon, `${Math.abs(lon)}°${lon >= 0 ? 'E' : 'W'}`);
        }
      }
      // 纬线（水平）
      for (let lat = latMin; lat <= latMax; lat += step) {
        if (Math.abs(lat) < 1e-9) lat = 0;
        const pts = [];
        for (let lon = lonMin; lon <= lonMax + 1e-9; lon += S) pts.push([lat, lon]);
        addLine(linePath(pts), lat === 0);
        if (Math.round((lat - latMin) / step) % Math.round(labelStep / step) === 0) {
          addLabel(lat, lonMin + 1.2, `${Math.abs(lat)}°${lat >= 0 ? 'N' : 'S'}`);
        }
      }
    },
  });

  map.createPane('graticulePane');
  map.getPane('graticulePane').style.zIndex = 450;
  L.graticule = () => new L.Graticule();
  const gridLayer = new L.Graticule();

  // ---------- 状态 ----------
  const state = {
    refreshMs: 20000,
    alertRadiusKm: 100,
    cloudOpacity: 0.55,
    alertSound: false,
    wasAlert: false,
    aircraft: [],
    radarOn: false,
    showAircraft: true,
    viewMode: 'plane',
  };

  const aircraftLayer = L.layerGroup().addTo(map);
  let alertCircle = L.circle(map.getCenter(), {
    radius: state.alertRadiusKm * 1000,
    className: 'alert-circle',
    weight: 2,
    color: '#ff3b3b',
    fill: true,
  }).addTo(map);

  let radarLayer = null;
  let radarObjectURL = null;
  let radarAnimFrames = [];
  let radarAnimTimer = null;
  let radarAnimIdx = 0;

  // ---------- 中国行政区划省界线（已移除：高德瓦片自带边界，叠加 DataV 会造成双线错位） ----------

  // ---------- 视图切换（飞机 / 天气） ----------
  function setView(mode) {
    state.viewMode = mode;
    if (mode === 'plane') {
      state.showAircraft = true;
      state.radarOn = false;
      stopRadarAnim();
    } else {
      state.showAircraft = false;
      state.radarOn = true;
    }
    $('viewPlane').classList.toggle('active', mode === 'plane');
    $('viewWeather').classList.toggle('active', mode === 'weather');

    if (!state.radarOn && radarLayer) {
      map.removeLayer(radarLayer);
      radarLayer = null;
      if (radarObjectURL) { URL.revokeObjectURL(radarObjectURL); radarObjectURL = null; }
      radarAnimFrames.forEach((f) => URL.revokeObjectURL(f.url));
      radarAnimFrames = [];
      setRadarStatus('ok', '已关闭');
    }
    if (state.radarOn) {
      // 天气模式：自动加载并播放 2 小时雷达动图
      setRadarStatus('warn', '加载 2 小时动图…');
      loadRadarFrames().then(() => {
        if (state.viewMode === 'weather') startRadarAnim();
      });
    }
    renderAircraft();
    updateAlert();
  }

  // ---------- 警示音 ----------
  function updateWeatherVisibility() {
    if (state.viewMode === 'weather') {
      if (radarLayer) radarLayer.setOpacity(state.cloudOpacity);
      return;
    }
    const show = map.getZoom() > 4;
    if (radarLayer) radarLayer.setOpacity(show ? state.cloudOpacity : 0);
  }
  let audioCtx = null;
  function ensureAudio() {
    if (!audioCtx) {
      try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audioCtx = null; }
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  }
  function beep() {
    if (!audioCtx || !state.alertSound) return;
    const now = audioCtx.currentTime;
    [0, 0.18, 0.36].forEach((off) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'square';
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.18, now + off);
      gain.gain.exponentialRampToValueAtTime(0.001, now + off + 0.15);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(now + off);
      osc.stop(now + off + 0.16);
    });
  }
  document.addEventListener('pointerdown', ensureAudio, { once: false });

  // ---------- 天气雷达（全国拼图，白底转透明） ----------
  // NMC 雷达拼图数据头：经度 73-135E，纬度 12.2-54.2N
  const RADAR_BOUNDS = [[12.2, 73], [54.2, 135]];

  function radarURL(date) {
    const ds = `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}`;
    const ts = `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}000`;
    return `https://image.nmc.cn/product/${date.getUTCFullYear()}/${pad(date.getUTCMonth() + 1)}/${pad(date.getUTCDate())}/RDCP/SEVP_AOC_RDCP_SLDAS3_ECREF_ACHN_L88_PI_${ds}${ts}.PNG`;
  }

  function setRadarStatus(cls, text) {
    const el = $('radarStatus');
    el.className = 'cloudStatus ' + cls;
    el.textContent = '雷达 ● ' + text;
  }

  // 把白底雷达拼图处理成透明，只保留彩色回波和色标
  // 删除孤立小连通域（<minSize 像素的点/短线标注），只保留大块回波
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
    // 底部约 10% 是空白/图例残留，直接裁掉（大图内容到 90% 高度）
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
      // 白底 + 浅青底图 + 青蓝海洋 + 青绿海岸线/河流 + 蓝色回波（r 低 g 中 b 高，含 sat≥230 的纯蓝）变透明 + 四周边缘裁剪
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

  async function refreshRadar() {
    if (!state.radarOn) return;
    const now = new Date();
    const slot = Math.floor(now.getTime() / 360000) * 360000; // 6 分钟
    for (let i = 0; i < 6; i++) {
      const url = radarURL(new Date(slot - i * 360000));
      try {
        const res = await window.radar.getRadarImage(url);
        if (res.ok) {
          const objURL = await radarToTransparent(res.data);
          if (radarObjectURL) URL.revokeObjectURL(radarObjectURL);
          radarObjectURL = objURL;
          if (radarLayer) {
            radarLayer.setUrl(objURL);
          } else {
            radarLayer = L.imageOverlay(objURL, RADAR_BOUNDS, {
              opacity: 0,
              interactive: false,
            }).addTo(map);
          }
          updateWeatherVisibility();
          setRadarStatus('ok', '已更新 ' + new Date(slot - i * 360000).toUTCString().slice(5, 22));
          return;
        }
      } catch (e) { /* 继续回溯 */ }
    }
    setRadarStatus('warn', '暂无最新图');
  }

  // ---------- 雷达动图（最近 2 小时） ----------
  function fmtBJTime(d) {
    const bj = new Date(d.getTime() + 8 * 3600000);
    return pad(bj.getUTCHours()) + ':' + pad(bj.getUTCMinutes());
  }

  async function loadRadarFrames() {
    const now = new Date();
    const slot = Math.floor(now.getTime() / 360000) * 360000;
    const targets = [];
    for (let i = 19; i >= 0; i--) {
      targets.push({ t: new Date(slot - i * 360000), url: radarURL(new Date(slot - i * 360000)) });
    }
    const results = [];
    let cursor = 0;
    async function worker() {
      while (cursor < targets.length) {
        const idx = cursor++;
        const { t, url } = targets[idx];
        try {
          const res = await window.radar.getRadarImage(url);
          if (res.ok) {
            const objURL = await radarToTransparent(res.data);
            results[idx] = { time: t, url: objURL };
          }
        } catch (e) { /* 跳过该帧 */ }
      }
    }
    await Promise.all(Array.from({ length: Math.min(5, targets.length) }, worker));
    const frames = results.filter(Boolean).sort((a, b) => a.time - b.time);
    radarAnimFrames.forEach((f) => URL.revokeObjectURL(f.url));
    radarAnimFrames = frames;
    return frames;
  }

  function startRadarAnim() {
    if (!radarAnimFrames.length) return;
    radarAnimIdx = 0;
    if (!radarLayer) {
      radarLayer = L.imageOverlay(radarAnimFrames[0].url, RADAR_BOUNDS, {
        opacity: state.cloudOpacity,
        interactive: false,
      }).addTo(map);
      updateWeatherVisibility();
    }
    radarLayer.setUrl(radarAnimFrames[0].url);
    clearInterval(radarAnimTimer);
    radarAnimTimer = setInterval(() => {
      radarAnimIdx = (radarAnimIdx + 1) % radarAnimFrames.length;
      if (radarLayer) radarLayer.setUrl(radarAnimFrames[radarAnimIdx].url);
      setRadarStatus('ok', '动图 ' + fmtBJTime(radarAnimFrames[radarAnimIdx].time));
    }, 600);
  }

  function stopRadarAnim() {
    clearInterval(radarAnimTimer);
    radarAnimTimer = null;
    if (radarAnimFrames.length && radarLayer) {
      radarLayer.setUrl(radarAnimFrames[radarAnimFrames.length - 1].url);
    }
  }

  // ---------- 航班渲染 ----------
  function renderAircraft() {
    aircraftLayer.clearLayers();
    if (!state.showAircraft) return;
    const isGlobal = map.getZoom() <= 4;
    state.aircraft.forEach((a) => {
      const icao24 = a[0];
      const callsign = (a[1] || '').trim();
      const lon = a[5];
      const lat = a[6];
      const alt = a[7];
      const vel = a[9];
      const track = a[10];
      if (lat == null || lon == null) return;
      if (isGlobal) {
        // 全球视图：轻量圆点，颜色按高度
        const marker = L.circleMarker([lat, lon], {
          radius: 2.6,
          color: '#0b1220',
          weight: 0.6,
          fillColor: heightColor(alt),
          fillOpacity: 0.95,
        });
        marker.bindPopup(
          `<b>${callsign || icao24}</b><br>` +
          `高度：${alt != null ? Math.round(alt) + ' m' : '—'}<br>` +
          `速度：${vel != null ? Math.round(vel * 1.944) + ' kt' : '—'}<br>` +
          `航向：${track != null ? Math.round(track) + '°' : '—'}`
        );
        marker.addTo(aircraftLayer);
        return;
      }
      const size = planeSize(alt || 0, vel || 0);
      const marker = L.marker([lat, lon], { icon: planeIcon(alt, vel, track, size) });
      marker.bindPopup(
        `<b>${callsign || icao24}</b><br>` +
        `高度：${alt != null ? Math.round(alt) + ' m' : '—'}<br>` +
        `速度：${vel != null ? Math.round(vel * 1.944) + ' kt' : '—'}<br>` +
        `航向：${track != null ? Math.round(track) + '°' : '—'}`
      );
      marker.addTo(aircraftLayer);
    });
  }

  // ---------- 警示 ----------
  function updateAlert() {
    if (!state.showAircraft) {
      const dot = $('alertDot');
      dot.classList.remove('active');
      $('alertText').textContent = '航班已隐藏 · 可专心看天气';
      $('alertText').style.color = '';
      $('flightList').innerHTML = '<div class="empty">航班显示已关闭</div>';
      $('statAlert').textContent = 0;
      $('statTotal').textContent = 0;
      $('statHeight').textContent = 0;
      if (alertCircle) {
        alertCircle.setRadius(1);
        alertCircle.options.className = 'alert-circle';
        alertCircle.redraw();
      }
      return;
    }
    const center = map.getCenter();
    const radiusKm = state.alertRadiusKm;
    const isGlobal = map.getZoom() <= 3;
    const inside = [];
    if (isGlobal) {
      // 全球视图：任何航班都触发警示
      state.aircraft.forEach((a) => {
        if (a[6] == null || a[5] == null) return;
        inside.push({ a, d: -1 });
      });
    } else {
      state.aircraft.forEach((a) => {
        const lat = a[6], lon = a[5];
        if (lat == null || lon == null) return;
        const d = haversineKm(center.lat, center.lng, lat, lon);
        if (d <= radiusKm) inside.push({ a, d });
      });
      inside.sort((x, y) => x.d - y.d);
    }

    const hasAlert = inside.length > 0;
    const dot = $('alertDot');
    const text = $('alertText');

    if (hasAlert) {
      dot.classList.add('active');
      text.textContent = isGlobal
        ? `警示！全球 ${inside.length} 架航班在线`
        : `警示！警示圈内有 ${inside.length} 架航班`;
      text.style.color = '#ff3b3b';
      if (!state.wasAlert) beep();
    } else {
      dot.classList.remove('active');
      text.textContent = '正常 · 无航班数据';
      text.style.color = '';
    }
    state.wasAlert = hasAlert;

    if (alertCircle) {
      if (isGlobal) {
        alertCircle.setRadius(1);
      } else {
        alertCircle.setLatLng(center);
        alertCircle.setRadius(radiusKm * 1000);
      }
      alertCircle.options.className = 'alert-circle' + (hasAlert ? ' active' : '');
      alertCircle.redraw();
    }

    // 列表
    const list = $('flightList');
    const shown = inside.slice(0, 60);
    if (!hasAlert) {
      list.innerHTML = '<div class="empty">暂无航班</div>';
    } else {
      list.innerHTML = shown
        .map(({ a, d }) => {
          const callsign = (a[1] || a[0] || '').trim();
          const alt = a[7];
          const vel = a[9];
          return `<div class="frow">
            <span class="swatch" style="background:${heightColor(alt)}"></span>
            <span class="cs">${callsign}</span>
            <span class="meta">
              <span>${alt != null ? '高度 ' + Math.round(alt) + ' m' : '高度 —'}</span>
              <span>${vel != null ? '速度 ' + Math.round(vel * 1.944) + ' kt' : '速度 —'}</span>
            </span>
            <span class="dist">${d >= 0 ? d.toFixed(1) + ' km' : ''}</span>
          </div>`;
        })
        .join('');
    }

    $('statAlert').textContent = isGlobal ? state.aircraft.length : inside.length;
    $('statTotal').textContent = state.aircraft.length;
    let maxAlt = 0;
    state.aircraft.forEach((a) => { if (a[7] && a[7] > maxAlt) maxAlt = a[7]; });
    $('statHeight').textContent = Math.round(maxAlt);
  }

  // ---------- 数据轮询 ----------
  let pollTimer = null;
  async function poll() {
    const isGlobal = map.getZoom() <= 4;
    let bbox = null;
    if (!isGlobal) {
      const b = map.getBounds();
      bbox = {
        latMin: b.getSouth(),
        lonMin: b.getWest(),
        latMax: b.getNorth(),
        lonMax: b.getEast(),
      };
    }
    try {
      const res = await window.radar.getAircraft(bbox);
      if (res.ok) {
        state.aircraft = res.aircraft;
        $('srcStatus').className = 'srcStatus ok';
        $('srcStatus').textContent = '数据源 ● ' + res.aircraft.length + ' 架';
        renderAircraft();
      } else if (res.throttled) {
        $('srcStatus').className = 'srcStatus warn';
        $('srcStatus').textContent = `节流中（${res.wait}s）`;
      } else if (res.rateLimited) {
        const hrs = res.retryAfterSeconds ? (res.retryAfterSeconds / 3600).toFixed(0) : '';
        $('srcStatus').className = 'srcStatus err';
        $('srcStatus').textContent = hrs
          ? `数据源受限 · 约 ${hrs} 小时后恢复，已自动降频`
          : '数据源受限 · 自动降频重试中';
        clearInterval(pollTimer);
        pollTimer = setInterval(poll, 5 * 60 * 1000);
      } else {
        $('srcStatus').className = 'srcStatus err';
        $('srcStatus').textContent = '数据源错误 · 稍后重试';
      }
    } catch (e) {
      $('srcStatus').className = 'srcStatus err';
      $('srcStatus').textContent = '获取失败';
    }
    updateAlert();
  }

  // ---------- 事件 ----------
  $('alertRadius').addEventListener('change', (e) => {
    state.alertRadiusKm = Number(e.target.value);
    updateAlert();
  });
  $('refreshInterval').addEventListener('change', (e) => {
    state.refreshMs = Number(e.target.value);
    clearInterval(pollTimer);
    pollTimer = setInterval(poll, state.refreshMs);
  });
  $('cloudOpacity').addEventListener('input', (e) => {
    state.cloudOpacity = Number(e.target.value) / 100;
    if (radarLayer) radarLayer.setOpacity(state.cloudOpacity);
  });
  $('alertSound').addEventListener('change', (e) => {
    state.alertSound = e.target.checked;
    ensureAudio();
  });
  $('mapSource').addEventListener('change', (e) => {
    sourceIdx = SOURCE_ORDER.indexOf(e.target.value);
    if (baseLayer) map.removeLayer(baseLayer);
    baseLayer = MAP_SOURCES[e.target.value]().addTo(map);
    bindTileError();
  });
  $('mapRefresh').addEventListener('click', () => {
    baseLayer.redraw();
    $('srcStatus').className = 'srcStatus ok';
    $('srcStatus').textContent = '地图已刷新';
  });
  $('viewPlane').addEventListener('click', () => setView('plane'));
  $('viewWeather').addEventListener('click', () => setView('weather'));
  map.on('moveend', updateAlert);
  map.on('zoomend', () => { renderAircraft(); poll(); updateWeatherVisibility(); });
  let saveViewTimer = null;
  function persistView() {
    clearTimeout(saveViewTimer);
    saveViewTimer = setTimeout(() => {
      const c = map.getCenter();
      window.radar.setConfig({ mapCenter: [c.lat, c.lng], mapZoom: map.getZoom() });
    }, 800);
  }
  map.on('moveend zoomend', persistView);

  // 设置弹窗
  const settingsBtn = $('settingsBtn');
  settingsBtn.addEventListener('click', async () => {
    const cfg = await window.radar.getConfig();
    $('setUser').value = cfg.openSkyUser || '';
    $('setPass').value = cfg.openSkyPass || '';
    $('settingsModal').classList.remove('hidden');
  });
  $('modalClose').addEventListener('click', () => $('settingsModal').classList.add('hidden'));
  $('modalSave').addEventListener('click', async () => {
    await window.radar.setConfig({
      openSkyUser: $('setUser').value.trim(),
      openSkyPass: $('setPass').value,
    });
    $('settingsModal').classList.add('hidden');
    $('srcStatus').className = 'srcStatus ok';
    $('srcStatus').textContent = '已保存 · 下轮生效';
  });

  // ---------- 启动 ----------
  (async () => {
    const cfg = await window.radar.getConfig();
    if (cfg.mapCenter && cfg.mapZoom) {
      map.setView(cfg.mapCenter, cfg.mapZoom, { animate: false });
    }
    setView(state.viewMode);
    updateWeatherVisibility();
    function refreshRadarTick() {
      if (state.viewMode === 'weather' || state.radarOn) {
        loadRadarFrames().then(() => { if (state.radarOn) startRadarAnim(); });
      }
    }
    setInterval(refreshRadarTick, 6 * 60 * 1000);
    pollTimer = setInterval(poll, state.refreshMs);
    poll();
  })();
})();