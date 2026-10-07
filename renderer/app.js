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

  // ---------- 国家/地区 → 国旗 ----------
  // OpenSky 返回 ICAO 8585 官方英文名（可能带别名），此处映射到 ISO 3166-1 alpha-2
  const COUNTRY_ISO = {
    'china': 'CN', 'cn': 'CN', 'hong kong': 'HK', 'hong kong sar': 'HK', 'macao': 'MO', 'macau': 'MO', 'macao sar': 'MO', 'taiwan': 'TW', 'chinese taipei': 'TW',
    'japan': 'JP', 'republic of korea': 'KR', 'south korea': 'KR', 'korea': 'KR', 'korea, democratic people\'s republic of': 'KP', 'north korea': 'KP', 'mongolia': 'MN',
    'viet nam': 'VN', 'vietnam': 'VN', 'lao people\'s democratic republic': 'LA', 'laos': 'LA', 'cambodia': 'KH', 'thailand': 'TH', 'myanmar': 'MM', 'philippines': 'PH',
    'malaysia': 'MY', 'singapore': 'SG', 'indonesia': 'ID', 'brunei darussalam': 'BN', 'brunei': 'BN', 'timor-leste': 'TL', 'east timor': 'TL',
    'india': 'IN', 'pakistan': 'PK', 'bangladesh': 'BD', 'sri lanka': 'LK', 'nepal': 'NP', 'bhutan': 'BT', 'maldives': 'MV', 'afghanistan': 'AF',
    'iran (islamic republic of)': 'IR', 'iran': 'IR', 'iraq': 'IQ', 'syrian arab republic': 'SY', 'syria': 'SY', 'lebanon': 'LB', 'jordan': 'JO', 'israel': 'IL',
    'saudi arabia': 'SA', 'kuwait': 'KW', 'bahrain': 'BH', 'qatar': 'QA', 'united arab emirates': 'AE', 'uae': 'AE', 'oman': 'OM', 'yemen': 'YE',
    'kazakhstan': 'KZ', 'uzbekistan': 'UZ', 'turkmenistan': 'TM', 'kyrgyzstan': 'KG', 'tajikistan': 'TJ', 'azerbaijan': 'AZ', 'armenia': 'AM', 'georgia': 'GE',
    'turkey': 'TR', 'cyprus': 'CY', 'republic of moldova': 'MD', 'moldova': 'MD',
    'russian federation': 'RU', 'russia': 'RU', 'ukraine': 'UA', 'belarus': 'BY',
    'united states': 'US', 'usa': 'US', 'us': 'US', 'canada': 'CA', 'mexico': 'MX',
    'argentina': 'AR', 'brazil': 'BR', 'chile': 'CL', 'peru': 'PE', 'colombia': 'CO', 'venezuela (bolivarian republic of)': 'VE', 'venezuela': 'VE', 'ecuador': 'EC',
    'bolivia (plurinational state of)': 'BO', 'bolivia': 'BO', 'paraguay': 'PY', 'uruguay': 'UY', 'guyana': 'GY', 'suriname': 'SR', 'french guiana': 'GF',
    'guatemala': 'GT', 'honduras': 'HN', 'el salvador': 'SV', 'nicaragua': 'NI', 'costa rica': 'CR', 'panama': 'PA', 'belize': 'BZ', 'cuba': 'CU',
    'haiti': 'HT', 'dominican republic': 'DO', 'jamaica': 'JM', 'trinidad and tobago': 'TT', 'bahamas': 'BS', 'barbados': 'BB', 'grenada': 'GD',
    'saint lucia': 'LC', 'saint vincent and the grenadines': 'VC', 'antigua and barbuda': 'AG', 'dominica': 'DM', 'saint kitts and nevis': 'KN',
    'greenland': 'GL', 'puerto rico': 'PR', 'guadeloupe': 'GP', 'martinique': 'MQ', 'aruba': 'AW', 'curacao': 'CW', 'bonaire': 'BQ', 'sint maarten': 'SX',
    'saint martin (french part)': 'MF', 'cayman islands': 'KY', 'bermuda': 'BM', 'turks and caicos islands': 'TC', 'british virgin islands': 'VG',
    'us virgin islands': 'VI', 'falkland islands (malvinas)': 'FK', 'falkland islands': 'FK',
    'united kingdom': 'GB', 'uk': 'GB', 'great britain': 'GB', 'ireland': 'IE', 'iceland': 'IS', 'france': 'FR', 'germany': 'DE', 'austria': 'AT',
    'switzerland': 'CH', 'italy': 'IT', 'spain': 'ES', 'portugal': 'PT', 'netherlands': 'NL', 'belgium': 'BE', 'luxembourg': 'LU', 'denmark': 'DK',
    'sweden': 'SE', 'norway': 'NO', 'finland': 'FI', 'poland': 'PL', 'czechia': 'CZ', 'czech republic': 'CZ', 'slovakia': 'SK', 'hungary': 'HU',
    'romania': 'RO', 'bulgaria': 'BG', 'greece': 'GR', 'croatia': 'HR', 'slovenia': 'SI', 'serbia': 'RS', 'montenegro': 'ME', 'bosnia and herzegovina': 'BA',
    'north macedonia': 'MK', 'albania': 'AL', 'kosovo': 'XK', 'estonia': 'EE', 'latvia': 'LV', 'lithuania': 'LT', 'moldova, republic of': 'MD',
    'andorra': 'AD', 'monaco': 'MC', 'liechtenstein': 'LI', 'san marino': 'SM', 'holy see (vatican city state)': 'VA', 'vatican': 'VA', 'malta': 'MT',
    'isle of man': 'IM', 'jersey': 'JE', 'guernsey': 'GG', 'gibraltar': 'GI', 'faroe islands': 'FO', 'aland islands': 'AX',
    'egypt': 'EG', 'libya': 'LY', 'tunisia': 'TN', 'algeria': 'DZ', 'morocco': 'MA', 'mauritania': 'MR', 'senegal': 'SN', 'mali': 'ML', 'niger': 'NE',
    'chad': 'TD', 'sudan': 'SD', 'south sudan': 'SS', 'ethiopia': 'ET', 'eritrea': 'ER', 'djibouti': 'DJ', 'somalia': 'SO', 'kenya': 'KE',
    'uganda': 'UG', 'rwanda': 'RW', 'burundi': 'BI', 'tanzania, united republic of': 'TZ', 'tanzania': 'TZ', 'democratic republic of the congo': 'CD',
    'congo': 'CG', 'republic of the congo': 'CG', 'angola': 'AO', 'zambia': 'ZM', 'malawi': 'MW', 'mozambique': 'MZ', 'zimbabwe': 'ZW', 'botswana': 'BW',
    'namibia': 'NA', 'south africa': 'ZA', 'lesotho': 'LS', 'eswatini': 'SZ', 'madagascar': 'MG', 'mauritius': 'MU', 'seychelles': 'SC', 'comoros': 'KM',
    'cape verde': 'CV', 'sao tome and principe': 'ST', 'gambia': 'GM', 'guinea': 'GN', 'guinea-bissau': 'GW', 'sierra leone': 'SL', 'liberia': 'LR',
    'ghana': 'GH', 'togo': 'TG', 'benin': 'BJ', 'burkina faso': 'BF', 'nigeria': 'NG', 'cote d\'ivoire': 'CI', 'côte d\'ivoire': 'CI', 'ivory coast': 'CI',
    'cameroon': 'CM', 'central african republic': 'CF', 'gabon': 'GA', 'equatorial guinea': 'GQ', 'wester sahara': 'EH',
    'australia': 'AU', 'new zealand': 'NZ', 'fiji': 'FJ', 'papua new guinea': 'PG', 'solomon islands': 'SB', 'vanuatu': 'VU', 'samoa': 'WS', 'tonga': 'TO',
    'kiribati': 'KI', 'tuvalu': 'TV', 'nauru': 'NR', 'marshall islands': 'MH', 'palau': 'PW', 'new caledonia': 'NC', 'french polynesia': 'PF',
    'guam': 'GU', 'northern mariana islands': 'MP', 'american samoa': 'AS', 'cook islands': 'CK', 'niue': 'NU', 'tokelau': 'TK',
  };
  function flagEmoji(cc) {
    if (!cc) return '';
    const u = cc.toUpperCase();
    if (u.length !== 2) return '';
    return String.fromCodePoint(...[...u].map((c) => 0x1F1E6 + c.charCodeAt(0) - 65));
  }
  function flagFor(country) {
    if (!country) return '';
    const cc = COUNTRY_ISO[country.toLowerCase().trim()];
    return flagEmoji(cc);
  }

  // ---------- 机型类别（OpenSky extended 字段，index 17） ----------
  const CATEGORY_LABELS = {
    0: '未知', 1: '无 ADS-B 类别信息', 2: '轻型机（<7t）', 3: '小型机（7–34t）', 4: '大型机（34–136t）',
    5: '高涡流大型机（如 B757）', 6: '重型机（>136t）', 7: '高性能机（>5g / >400kt）', 8: '旋翼机/直升机',
    9: '滑翔机', 10: '轻于空气（飞艇/气球）', 11: '跳伞员', 12: '超轻型/滑翔伞', 13: '无人机',
    14: '太空/临近空间飞行器', 15: '应急地面车辆', 16: '服务地面车辆', 17: '点状障碍物', 18: '集群障碍物', 19: '线状障碍物',
  };
  const POS_SOURCE_LABELS = { 0: 'ADS-B', 1: 'ASTERIX', 2: 'MLAT', 3: 'FLARM' };
  const COMPASS = ['北 N', '北北东 NNE', '东北 NE', '东东北 ENE', '东 E', '东东南 ESE', '东南 SE', '南南东 SSE', '南 S', '南南西 SSW', '西南 SW', '西西南 WSW', '西 W', '西西北 WNW', '西北 NW', '北北西 NNW'];

  function compassPoint(track) {
    if (track == null) return '—';
    return COMPASS[Math.round((((track % 360) + 360) % 360) / 22.5) % 16];
  }
  // ISA 标准大气声速估算
  function speedOfSound(alt) {
    const h = alt == null ? 0 : Math.max(0, alt);
    const T = h < 11000 ? 288.15 - 0.0065 * h : 216.65;
    return 340.294 * Math.sqrt(T / 288.15);
  }
  function fmtDMS(val, isLat) {
    if (val == null || isNaN(val)) return '—';
    const hemi = isLat ? (val >= 0 ? 'N' : 'S') : (val >= 0 ? 'E' : 'W');
    const abs = Math.abs(val);
    const d = Math.floor(abs);
    const m = Math.floor((abs - d) * 60);
    const s = Math.round(((abs - d) * 60 - m) * 60);
    return `${d}°${String(m).padStart(2, '0')}′${String(s).padStart(2, '0')}″ ${hemi}`;
  }

  // ---------- 飞机详情面板 ----------
  let selectedIcao = null;

  function findAircraft(icao) {
    return state.aircraft.find((a) => a && a[0] === icao) || null;
  }
  function buildDetailHTML(a) {
    const callsign = (a[1] || '').trim() || '无呼号';
    const icao24 = (a[0] || '').toUpperCase();
    const country = a[2];
    const flag = flagFor(country);
    const lat = a[6], lon = a[5];
    const alt = a[7], geoAlt = a[13];
    const vel = a[9], vrate = a[11], track = a[10];
    const category = a.length > 17 ? CATEGORY_LABELS[a[17]] : null;
    const onGround = a[8];
    const squawk = a[14];
    const posSrc = POS_SOURCE_LABELS[a[16]] || ('源' + a[16]);
    const sensors = Array.isArray(a[12]) ? a[12].length : null;
    const now = Math.floor(Date.now() / 1000);
    const age = a[4] != null ? now - a[4] : null;
    const posAge = a[3] != null ? now - a[3] : null;

    const altFt = alt != null ? Math.round(alt * 3.28084) : null;
    const fl = altFt != null ? Math.round(altFt / 100) : null;
    const geoFt = geoAlt != null ? Math.round(geoAlt * 3.28084) : null;
    const dist = lat != null && lon != null ? haversineKm(map.getCenter().lat, map.getCenter().lng, lat, lon) : null;

    const kt = vel != null ? Math.round(vel * 1.94384) : null;
    const kmh = vel != null ? Math.round(vel * 3.6) : null;
    const mach = vel != null ? (vel / speedOfSound(alt)).toFixed(2) : null;
    const fpm = vrate != null ? Math.round(vrate * 196.85) : null;
    const vrArrow = vrate == null ? '' : vrate > 0.5 ? '▲' : vrate < -0.5 ? '▼' : '–';

    const row = (l, v) => `<div class="drow"><span class="dl">${l}</span><span class="dv">${v}</span></div>`;

    let html = '';
    html += row('呼号', callsign);
    html += row('ICAO 地址', `<span class="mono">${icao24}</span>`);
    html += row('注册国/地区', (flag ? flag + ' ' : '') + (country || '—'));
    if (category) html += row('机型类别', category);
    html += row('经纬度', `${lat != null ? lat.toFixed(4) : '—'}, ${lon != null ? lon.toFixed(4) : '—'}`);
    html += row('纬度 DMS', fmtDMS(lat, true));
    html += row('经度 DMS', fmtDMS(lon, false));
    html += row('气压高度', alt != null ? `${Math.round(alt)} m ≈ ${altFt} ft · FL${fl}` : '—');
    html += row('几何高度', geoAlt != null ? `${Math.round(geoAlt)} m ≈ ${geoFt} ft` + (alt != null ? `（高差 ${Math.round(geoAlt - alt)} m）` : '') : '—');
    html += row('地速', vel != null ? `${kt} kt ≈ ${kmh} km/h` : '—');
    html += row('马赫', mach != null ? 'M' + mach + '（按地速估算）' : '—');
    html += row('垂直速率', vrate != null ? `${fpm} ft/min ${vrArrow}` : '—');
    html += row('航向', track != null ? `${Math.round(track)}° ${compassPoint(track)}` : '—');
    html += row('应答机编码', squawk || '—');
    html += row('飞行状态', onGround == null ? '—' : (onGround ? '地面 🛬' : '空中 ✈'));
    html += row('定位源', posSrc);
    if (sensors != null) html += row('传感器数', sensors);
    html += row('距地图中心', dist != null ? dist.toFixed(1) + ' km' : '—');
    html += row('数据时效', (age != null ? `${age} s` : '—') + (posAge != null ? `（定位 ${posAge} s）` : ''));

    return html;
  }
  function openDetail(icao) {
    const a = findAircraft(icao);
    if (!a) return;
    selectedIcao = icao;
    $('detailPanel').classList.remove('hidden');
    const flag = flagFor(a[2]);
    $('dFlag').textContent = flag;
    $('dCallsign').textContent = ((a[1] || '').trim() || a[0] || '').toUpperCase();
    $('dCountry').textContent = a[2] || '';
    $('dBody').innerHTML = buildDetailHTML(a);
    highlightSelectedRow();
  }
  function renderDetail() {
    if (!selectedIcao) return;
    const a = findAircraft(selectedIcao);
    if (!a) { closeDetail(); return; }
    $('dBody').innerHTML = buildDetailHTML(a);
  }
  function closeDetail() {
    selectedIcao = null;
    $('detailPanel').classList.add('hidden');
    highlightSelectedRow();
  }
  function highlightSelectedRow() {
    const list = $('flightList');
    list.querySelectorAll('.frow').forEach((r) => r.classList.toggle('selected', !!selectedIcao && r.dataset.icao === selectedIcao));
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
    refreshMs: 60000,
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
        marker.on('click', () => openDetail(a[0]));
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
      marker.on('click', () => openDetail(a[0]));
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
          const flag = flagFor(a[2]);
          return `<div class="frow" data-icao="${a[0]}" title="${(a[2] || '') + ' · ' + callsign}">
            <span class="swatch" style="background:${heightColor(alt)}"></span>
            <span class="flag">${flag}</span>
            <span class="cs">${callsign}</span>
            <span class="meta">
              <span>${alt != null ? '高度 ' + Math.round(alt) + ' m' : '高度 —'}</span>
              <span>${vel != null ? '速度 ' + Math.round(vel * 1.944) + ' kt' : '速度 —'}</span>
            </span>
            <span class="dist">${d >= 0 ? d.toFixed(1) + ' km' : ''}</span>
          </div>`;
        })
        .join('');
      list.querySelectorAll('.frow').forEach((r) => {
        r.addEventListener('click', () => openDetail(r.dataset.icao));
      });
      highlightSelectedRow();
    }

    $('statAlert').textContent = isGlobal ? state.aircraft.length : inside.length;
    $('statTotal').textContent = state.aircraft.length;
    let maxAlt = 0;
    state.aircraft.forEach((a) => { if (a[7] && a[7] > maxAlt) maxAlt = a[7]; });
    $('statHeight').textContent = Math.round(maxAlt);
  }

  // ---------- 数据轮询 ----------
  const GLOBAL_MIN_MS = 240000; // 全球视野最小刷新间隔（一次全球请求=4 credits）
  const BBOX_MIN_MS = 30000;
  let pollTimer = null;

  function nextDelay() {
    const isGlobal = map.getZoom() <= 4;
    return Math.max(state.refreshMs, isGlobal ? GLOBAL_MIN_MS : BBOX_MIN_MS);
  }

  function scheduleNext(ms) {
    clearTimeout(pollTimer);
    pollTimer = setTimeout(poll, ms != null ? ms : nextDelay());
  }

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
    let delay = nextDelay();
    try {
      const res = await window.radar.getAircraft(bbox);
      if (res.ok) {
        state.aircraft = res.aircraft;
        $('srcStatus').className = 'srcStatus ok';
        const cr = res.remaining != null ? ` · 额度 ${res.remaining}` : '';
        $('srcStatus').textContent = '数据源 ● ' + res.aircraft.length + ' 架' + cr;
        renderAircraft();
        renderDetail();
      } else if (res.throttled) {
        $('srcStatus').className = 'srcStatus warn';
        $('srcStatus').textContent = `节流中（${res.wait}s）`;
      } else if (res.budget) {
        $('srcStatus').className = 'srcStatus warn';
        $('srcStatus').textContent = res.message || '今日额度已用尽';
        delay = 10 * 60 * 1000;
      } else if (res.rateLimited) {
        const hrs = res.retryAfterSeconds ? (res.retryAfterSeconds / 3600).toFixed(1) : '';
        $('srcStatus').className = 'srcStatus err';
        $('srcStatus').textContent = hrs
          ? `数据源受限 · 约 ${hrs} 小时后恢复，已自动降频`
          : '数据源受限 · 自动降频重试中';
        delay = Math.max((res.retryAfterSeconds || 0) * 1000, 10 * 60 * 1000);
      } else {
        $('srcStatus').className = 'srcStatus err';
        $('srcStatus').textContent = '数据源错误 · 稍后重试';
      }
    } catch (e) {
      $('srcStatus').className = 'srcStatus err';
      $('srcStatus').textContent = '获取失败';
    }
    updateAlert();
    scheduleNext(delay);
  }

  // ---------- 事件 ----------
  $('alertRadius').addEventListener('change', (e) => {
    state.alertRadiusKm = Number(e.target.value);
    updateAlert();
  });
  $('refreshInterval').addEventListener('change', (e) => {
    state.refreshMs = Number(e.target.value);
    scheduleNext();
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
  $('dClose').addEventListener('click', closeDetail);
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
  $('widgetBtn').addEventListener('click', () => window.radar.openWidget());
  const settingsBtn = $('settingsBtn');
  settingsBtn.addEventListener('click', async () => {
    const cfg = await window.radar.getConfig();
    $('setClientId').value = cfg.openSkyClientId || '';
    $('setClientSecret').value = cfg.openSkyClientSecret || '';
    $('setBudget').value = cfg.dailyBudget || '';
    $('settingsModal').classList.remove('hidden');
  });
  $('modalClose').addEventListener('click', () => $('settingsModal').classList.add('hidden'));
  $('modalSave').addEventListener('click', async () => {
    await window.radar.setConfig({
      openSkyClientId: $('setClientId').value.trim(),
      openSkyClientSecret: $('setClientSecret').value.trim(),
      dailyBudget: $('setBudget').value.trim() ? Number($('setBudget').value) : 0,
    });
    $('settingsModal').classList.add('hidden');
    $('srcStatus').className = 'srcStatus ok';
    $('srcStatus').textContent = '已保存 · 下轮生效';
  });

  // ---------- 启动 ----------
  window.radar.onGoto(({ icao, lat, lon }) => {
    setView('plane');
    map.flyTo([lat, lon], 10, { duration: 1.2 });
    openDetail(icao);
  });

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
    poll();
  })();
})();