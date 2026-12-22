/* Campo 9 land and church map. Plain script, no build step. */
'use strict';

// Swap an emoji or color here; markers, chips, list and popups all follow.
const { t } = window.I18N;
const CHURCH_STYLES = {
  catholic:    { label: t('Catholic'),    emoji: '✝️', color: '#5b5bf0', tint: '#e4e3ff' },
  evangelical: { label: t('Evangelical'), emoji: '🕊️', color: '#ff8a3d', tint: '#fff0e2' },
  other:       { label: t('Other'),       emoji: '⛪', color: '#7d8c96', tint: '#eceff1' },
};

// Other places from my_places.json, one checkbox each.
const PLACE_STYLES = {
  lot:     { label: t('High potential'), one: t('High potential plot for sale'), emoji: '⭐', color: '#0b7a2c', tint: '#35e36a' },
  motel:   { label: t('Motels'),  one: t('Motel'),   emoji: '🏩', color: '#ff5fa8', tint: '#ffe3f0' },
  bodega:  { label: t('Bodegas'), one: t('Bodega'),  emoji: '🏪', color: '#c98a2b', tint: '#fff1d6' },
  bebidas: { label: t('Bebidas'), one: t('Bebidas'), emoji: '🍺', color: '#17a398', tint: '#dcf7f3' },
  nightlife: { label: t('Nightlife & Bars'), one: t('Nightlife / bar'), emoji: '🎤', color: '#7c6cf2', tint: '#e8e5ff' },
};

// Open land from open_land.js. Pieces are sized by the largest rectangle with
// 5:6 sides that fits, so 50 stands for 50 × 60 m.
const LAND_KINDS = {
  one:        { label: t('One property'),        color: '#2ee65c', fill: .38, hint: t('Inside a single registered parcel') },
  unrecorded: { label: t('No parcel on record'), color: '#12b886', fill: .38, hint: t('The cadastre map shows no parcel here. It may be more than one property, so ask who owns it.') },
  several:    { label: t('Several titles'),      color: '#b6f07a', fill: .22, dash: '6 5', hint: t('Narrow parcels or small lots that would have to be bought together. Some are loteamientos.') },
};
// Why a piece is set aside. These stay hidden unless asked for.
const LAND_DOUBTS = {
  lots: t('Already divided into small lots'),
  used: t('Looks in use: sports field, school or company grounds'),
  wet: t('Looks wet, or was recently burnt'),
  road: t('Streets run through it or are being laid out'),
  house: t('Mostly the backs of house lots'),
  part: t('Only part of a larger field'),
};
const LAND_DOUBT_COLOR = '#d9cfa8';
const LAND_RATIO = 1.2;

const MARK_STATUSES = {
  eliminated: { label: t('Eliminated'), color: '#ff4d52', fill: 'url(#hatch-eliminated)', fillOpacity: 1, glyph: '✕', on: '#fff' },
  ideal:      { label: t('Ideal'),      color: '#2ee59d', fill: '#10b981', fillOpacity: 0.32, glyph: '★' },
  watchlist:  { label: t('Watchlist'),  color: '#ffb020', fill: '#f59e0b', fillOpacity: 0.28, glyph: '?' },
  note:       { label: t('Note'),       color: '#5cb3ff', fill: '#3b82f6', fillOpacity: 0.22, glyph: 'i' },
};

// Land closer than this to Ruta PY02 is ruled out, and so is land further north.
const EXCLUSION_M = 600;
const MAX_NORTH_M = 3000;

const STORAGE_KEY = 'campo9-land-map.v1';
const COMPACT_LABEL_ZOOM = 13;

(() => {
  const { t } = window.I18N;
  const td = value => Object.hasOwn(window.ES ?? {}, value) && I18N.lang === 'es' ? t(value) : value;
  const DATA = window.MAP_DATA;
  if (!window.L || !L.Draw || !DATA) {
    const p = document.createElement('p');
    p.className = 'fatal';
    p.textContent = !DATA
      ? t('data.js is missing or unreadable. Run "python fetch_data.py" in this folder, then reload.')
      : t('The map library could not be loaded. Check the internet connection, then reload.');
    document.body.replaceChildren(p);
    return;
  }

  // ------------------------------------------------------------------ helpers
  const $ = id => document.getElementById(id);

  /** Build a DOM element. Text always goes through textContent, never HTML. */
  function h(tag, props = {}, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else if (k === 'vars') for (const [n, x] of Object.entries(v)) el.style.setProperty(n, x);
      else if (k in el && !k.includes('-')) el[k] = v;
      else el.setAttribute(k, v);
    }
    el.append(...children.flat().filter(c => c != null && c !== false));
    return el;
  }

  const nf = (n, d = 0) => n.toLocaleString(I18N.locale, { minimumFractionDigits: d, maximumFractionDigits: d });
  const fmtDist = m => (m < 1000 ? `${nf(m)} m` : `${nf(m / 1000, 2)} km`);
  const fmtElev = m => (m == null ? t('n/a') : t('{meters} m asl', { meters: nf(m) }));
  const fmtHa = m2 => `${nf(m2 / 1e4, m2 < 1e6 ? 2 : 1)} ha`;
  const fmtPos = (lat, lng) => `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
  const gmaps = (lat, lng) => `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lng.toFixed(6)}`;
  const gmapsChurches = () => { const c = map.getCenter(); return `https://www.google.com/maps/search/iglesia/@${c.lat.toFixed(6)},${c.lng.toFixed(6)},${map.getZoom()}z`; };
// Set only by the published phone copy (phone_src/hosted.js), which cannot reach other sites.
  const HOSTED = window.MAP_HOSTED ?? {};
  // Phones, upright or on their side. styles.css uses the same limits.
  const smallScreen = () => window.matchMedia('(max-width: 760px), (max-height: 500px)').matches;
  const extLink = (href, text) => h('a', { href, target: '_blank', rel: 'noopener' }, text);
  const own = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const newId = () => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

  let toastTimer;
  function toast(text, actionLabel, action) {
    $('toast').replaceChildren(h('span', {}, text),
      actionLabel ? h('button', { class: 'link', onclick: () => { $('toast').hidden = true; action(); } }, actionLabel) : '');
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('toast').hidden = true; }, 6000);
  }

  /** Modal question. choices: [[value, label, class]]; resolves null on Esc. */
  function ask(title, text, choices) {
    const d = $('dialog');
    d.querySelector('h2').textContent = title;
    d.querySelector('p').textContent = text;
    return new Promise(resolve => {
      let answer = null;
      d.querySelector('.dialog-actions').replaceChildren(...choices.map(([value, label, cls]) =>
        h('button', { class: cls, onclick: () => { answer = value; d.close(); } }, label)));
      d.addEventListener('close', () => resolve(answer), { once: true });
      d.showModal();
    });
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = h('textarea', { value: text });
      document.body.append(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      textarea.remove();
      if (!ok) return toast(t('Could not copy. Coordinates: {text}', { text }));
    }
    toast(t('Copied {text}', { text }));
  }

  function download(name, text, type) {
    if (HOSTED.save) return HOSTED.save(name, text, toast);
    const url = URL.createObjectURL(new Blob([text], { type }));
    const a = h('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  // ----------------------------------------------------------------- geometry
  const RAD = Math.PI / 180;
  const EARTH_R = 6371008.8;

  function haversine(lat1, lng1, lat2, lng2) {
    const a = Math.sin((lat2 - lat1) * RAD / 2) ** 2
      + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin((lng2 - lng1) * RAD / 2) ** 2;
    return 2 * EARTH_R * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  /** Local flat projection in meters around lat0/lng0, using WGS84 radii of curvature. */
  function localPlane(lat0, lng0) {
    const e2 = 0.00669437999014, a = 6378137;
    const w = 1 - e2 * Math.sin(lat0 * RAD) ** 2;
    const kx = a / Math.sqrt(w) * Math.cos(lat0 * RAD) * RAD;
    const ky = a * (1 - e2) / w ** 1.5 * RAD;
    return {
      fwd: ([lat, lng]) => [(lng - lng0) * kx, (lat - lat0) * ky],
      inv: ([x, y]) => [lat0 + y / ky, lng0 + x / kx],
    };
  }

  /** Area in m2 and centroid of a simple polygon given as [[lat, lng], ...]. */
  function areaAndCentroid(pts) {
    const lat0 = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const lng0 = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const plane = localPlane(lat0, lng0);
    const xy = pts.map(plane.fwd);
    let a2 = 0, cx = 0, cy = 0;
    xy.forEach(([x1, y1], i) => {
      const [x2, y2] = xy[(i + 1) % xy.length];
      const c = x1 * y2 - x2 * y1;
      a2 += c; cx += (x1 + x2) * c; cy += (y1 + y2) * c;
    });
    if (Math.abs(a2) < 1e-6) return { area: 0, centroid: [lat0, lng0] };
    return { area: Math.abs(a2) / 2, centroid: plane.inv([cx / (3 * a2), cy / (3 * a2)]) };
  }

  function inPolygon(lat, lng, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [y1, x1] = pts[i], [y2, x2] = pts[j];
      if ((y1 > lat) !== (y2 > lat) && lng < (x2 - x1) * (lat - y1) / (y2 - y1) + x1) inside = !inside;
    }
    return inside;
  }

  // Every PY02 segment as [lat1, lng1, lat2, lng2]
  const ROAD = DATA.py02.flatMap(line => line.slice(1).map((b, i) => [...line[i], ...b]));

  /** Closest point on PY02 (same method as fetch_data.py). */
  function nearestRoad(lat, lng) {
    const kx = Math.cos(lat * RAD);
    let best = Infinity, bLat = 0, bLng = 0;
    for (const [aLat, aLng, cLat, cLng] of ROAD) {
      const ax = (aLng - lng) * kx, ay = aLat - lat;
      const dx = (cLng - aLng) * kx, dy = cLat - aLat;
      const len2 = dx * dx + dy * dy;
      const u = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
      const px = ax + u * dx, py = ay + u * dy, d = px * px + py * py;
      if (d < best) { best = d; bLat = aLat + u * (cLat - aLat); bLng = aLng + u * (cLng - aLng); }
    }
    return { meters: haversine(lat, lng, bLat, bLng), point: [bLat, bLng] };
  }

  /** Shortest distance between a polygon's outline and PY02; 0 if the road crosses it. */
  function edgeToRoad(pts) {
    const plane = localPlane(...pts[0]);
    const poly = pts.map(plane.fwd);
    const pointSeg = (p, a, b) => {
      const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
      const u = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
      return Math.hypot(a[0] + u * dx - p[0], a[1] + u * dy - p[1]);
    };
    const side = (a, b, c) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
    let best = Infinity;
    for (const [aLat, aLng, bLat, bLng] of ROAD) {
      if (inPolygon(aLat, aLng, pts)) return 0;
      const a = plane.fwd([aLat, aLng]), b = plane.fwd([bLat, bLng]);
      for (let i = 0; i < poly.length; i++) {
        const p = poly[i], q = poly[(i + 1) % poly.length];
        if (side(a, b, p) !== side(a, b, q) && side(p, q, a) !== side(p, q, b)) return 0;
        best = Math.min(best, pointSeg(p, a, b), pointSeg(a, p, q), pointSeg(b, p, q));
      }
    }
    return best;
  }

  // --------------------------------------------------------------- exclusions
  // Longitude of a north-south limit road at a latitude. The road's own line is
  // used where it is mapped; past its ends it continues straight for 2 km.
  function limitLng({ line }, lat) {
    const at = (a, b) => a[1] + (b[1] - a[1]) * (Math.max(a[0] - .018, Math.min(b[0] + .018, lat)) - a[0]) / (b[0] - a[0]);
    const first = line[0], last = line[line.length - 1];
    if (lat <= first[0] || lat >= last[0]) return at(first, last);
    const i = line.findIndex(p => p[0] >= lat);
    return line[i][0] === line[i - 1][0] ? line[i][1] : at(line[i - 1], line[i]);
  }

  // Outlines along PY02, sampled every 40 m from west to east: the road itself
  // and the lines a given distance north or south of it.
  const ALONG = (() => {
    const plane = localPlane(DATA.meta.town_center[0], DATA.meta.town_center[1]);
    const pts = [];
    for (const [aLat, aLng, bLat, bLng] of ROAD) {
      const [ax, ay] = plane.fwd([aLat, aLng]), [bx, by] = plane.fwd([bLat, bLng]);
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 15));
      for (let i = 0; i <= n; i++) pts.push([ax + (bx - ax) * i / n, ay + (by - ay) * i / n]);
    }
    pts.sort((a, b) => a[0] - b[0]);
    const offset = (dist, dir) => {
      const out = [];
      let from = 0;
      for (let x = pts[0][0]; x <= pts[pts.length - 1][0]; x += 40) {
        const reach = Math.max(dist, 30);
        while (pts[from][0] < x - reach) from++;
        let best = -Infinity;
        for (let i = from; i < pts.length && pts[i][0] <= x + reach; i++) {
          const dx = pts[i][0] - x;
          best = Math.max(best, dir * pts[i][1] + (dist ? Math.sqrt(Math.max(0, dist * dist - dx * dx)) : 0));
        }
        if (best > -Infinity) out.push(plane.inv([x, dir * best]));
      }
      return out;
    };
    return { road: offset(0, 1), bandN: offset(EXCLUSION_M, 1), bandS: offset(EXCLUSION_M, -1), far: offset(MAX_NORTH_M, 1) };
  })();
  function roadLatAt(lng) {
    const r = ALONG.road, step = (r[r.length - 1][1] - r[0][1]) / (r.length - 1);
    return r[Math.max(0, Math.min(r.length - 1, Math.round((lng - r[0][1]) / step)))][0];
  }

  const FAR = { s: -26.4, n: -24.4, w: -57, e: -54.4 };
  const extended = line => [[line[0][0], FAR.w], ...line, [line[line.length - 1][0], FAR.e]];
  const sideLine = limit => {
    const out = [[FAR.s, limitLng(limit, FAR.s)]];
    for (let lat = limit.line[0][0] - .018; lat <= limit.line[limit.line.length - 1][0] + .018; lat += .0002) out.push([lat, limitLng(limit, lat)]);
    return [...out, [FAR.n, limitLng(limit, FAR.n)]];
  };
  const { west: WEST, east: EAST } = DATA.limits;
  // test: is this point ruled out?  ring: the same area drawn on the map.
  const RULE_DISPLAY = {
    band: t('Within {distance} m of PY02', { distance: EXCLUSION_M }),
    south: t('South of PY02'),
    north: t('More than {distance} km north of PY02', { distance: MAX_NORTH_M / 1000 }),
    east: t('East of {name}', { name: EAST.name }),
    west: t('West of {name}', { name: WEST.name }),
  };
  const RULES = {
    band: { label: `Within ${EXCLUSION_M} m of PY02`, test: (lat, lng, road) => road < EXCLUSION_M,
      ring: () => [...ALONG.bandN, ...[...ALONG.bandS].reverse()] },
    south: { label: 'South of PY02', test: (lat, lng) => lat < roadLatAt(lng),
      ring: () => [...extended(ALONG.road), [FAR.s, FAR.e], [FAR.s, FAR.w]] },
    north: { label: `More than ${MAX_NORTH_M / 1000} km north of PY02`, test: (lat, lng, road) => road > MAX_NORTH_M && lat > roadLatAt(lng),
      ring: () => [...extended(ALONG.far), [FAR.n, FAR.e], [FAR.n, FAR.w]] },
    east: { label: `East of ${EAST.name}`, test: (lat, lng) => lng > limitLng(EAST, lat),
      ring: () => [...sideLine(EAST), [FAR.n, FAR.e], [FAR.s, FAR.e]] },
    west: { label: `West of ${WEST.name}`, test: (lat, lng) => lng < limitLng(WEST, lat),
      ring: () => [...sideLine(WEST), [FAR.n, FAR.w], [FAR.s, FAR.w]] },
  };
  /** Same winding for every ring, so overlapping areas merge into one shade. */
  function clockwise(ring) {
    const twice = ring.reduce((s, [y1, x1], i) => { const [y2, x2] = ring[(i + 1) % ring.length]; return s + (x2 - x1) * (y2 + y1); }, 0);
    return twice > 0 ? ring : ring.reverse();
  }
  for (const r of Object.values(RULES)) r.shape = clockwise(r.ring());

  const boxOf = rings => {
    const b = [90, 180, -90, -180];
    for (const ring of rings) for (const [lat, lng] of ring) {
      b[0] = Math.min(b[0], lat); b[1] = Math.min(b[1], lng); b[2] = Math.max(b[2], lat); b[3] = Math.max(b[3], lng);
    }
    return b;
  };
  const inBox = (lat, lng, b) => lat >= b[0] && lat <= b[2] && lng >= b[1] && lng <= b[3];
  const MITIERRA = (window.MITIERRA?.developments ?? []).map(d => ({ ...d, group: 'mitierra', by: 'Mi Tierra' }));
  // Traced by hand in loteamientos.js, one outline each.
  const OTHERS = (window.LOTEAMIENTOS ?? []).map(d => ({ ...d, group: 'others', by: d.developer ?? t('Developer unknown'), traced: !d.lots, lots: d.lots ?? [d.outline] }));
  const DEVELOPMENTS = [...MITIERRA, ...OTHERS];
  for (const d of DEVELOPMENTS) { d.box = boxOf(d.lots); d.boxes = d.lots.map(l => boxOf([l])); }

  /** Names of every active exclusion covering a point. */
  function excludedBy(lat, lng) {
    const road = nearestRoad(lat, lng).meters, out = [];
    for (const [k, r] of Object.entries(RULES)) if (exclusions.rules[k] && r.test(lat, lng, road)) out.push(r.label);
    for (const d of DEVELOPMENTS) {
      if (exclusions[d.group][d.id] && inBox(lat, lng, d.box)
        && d.lots.some((l, i) => inBox(lat, lng, d.boxes[i]) && inPolygon(lat, lng, l))) out.push(d.name);
    }
    return out;
  }
  const RULE_DISPLAY_BY_LABEL = new Map(Object.entries(RULES).map(([k, r]) => [r.label, RULE_DISPLAY[k]]));
  const showExclusions = names => names.map(name => RULE_DISPLAY_BY_LABEL.get(name) ?? td(name)).join(', ');

  /** How much of a polygon is ruled out, sampled on a grid, and by what. */
  function exclusionShare(pts) {
    const why = new Set();
    const lats = pts.map(p => p[0]), lngs = pts.map(p => p[1]);
    const lat0 = Math.min(...lats), lng0 = Math.min(...lngs), n = 45;
    const dLat = (Math.max(...lats) - lat0) / n, dLng = (Math.max(...lngs) - lng0) / n;
    let all = 0, hit = 0;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const lat = lat0 + (i + .5) * dLat, lng = lng0 + (j + .5) * dLng;
      if (!inPolygon(lat, lng, pts)) continue;
      all++;
      const by = excludedBy(lat, lng);
      if (by.length) { hit++; by.forEach(x => why.add(x)); }
    }
    let share = all ? hit / all * 100 : 0;
    // Corners catch slivers that fall between the grid points.
    for (const p of pts) for (const x of excludedBy(...p)) { why.add(x); share ||= .1; }
    return { share, why: [...why] };
  }
  function exclusionText(share) {
    if (share === 100) return t('All of it');
    return share < 1 ? t('Under 1%') : t('About {percent}%', { percent: Math.min(99, Math.round(share)) });
  }

  async function fetchElevation(lat, lng) {
    if (HOSTED.elevation) return HOSTED.elevation(lat, lng);
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 12000);
    try {
      const r = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${lat.toFixed(6)}&longitude=${lng.toFixed(6)}`,
        { signal: ctl.signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const v = (await r.json()).elevation?.[0];
      if (!Number.isFinite(v)) throw new Error('no value');
      return v;
    } catch {
      throw new Error(navigator.onLine === false ? t('Offline. Try again when connected.') : t('Elevation service did not respond. Try again.'));
    } finally {
      clearTimeout(timer);
    }
  }

  // -------------------------------------------------------------------- state
  const CATS = Object.keys(CHURCH_STYLES);
  const STATUSES = Object.keys(MARK_STATUSES);
  const SLIDER_MAX = Math.max(15, Math.ceil(Math.max(0, ...DATA.churches.map(c => c.distance_py02_km))));

  const defaultFilters = () => ({
    search: '', cats: Object.fromEntries(CATS.map(c => [c, true])), maxKm: null, emin: null, emax: null,
    hideElim: false, sort: 'distance',
  });
  const defaultUi = () => ({
    base: 'satellite', labels: true, boundary: true, road: true, exclusion: true, churches: true, places: Object.fromEntries(Object.keys(PLACE_STYLES).map(k => [k, true])), pills: false, focus: false,
    openLand: true, land: { one: true, unrecorded: true, several: true, min: 50, doubt: false, sort: 'size', made: '' },
    show: Object.fromEntries(STATUSES.map(s => [s, true])), newStatus: 'eliminated', tab: 'churches',
    collapsed: smallScreen(), layersOpen: !smallScreen(),
  });

  const UNNAMED = 'Unnamed church';
  const defaultExclusions = () => ({
    rules: Object.fromEntries(Object.keys(RULES).map(k => [k, true])),
    mitierra: Object.fromEntries(MITIERRA.map(d => [d.id, true])),
    others: Object.fromEntries(OTHERS.map(d => [d.id, true])),
  });
  const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const numOrNull = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);

  /** Copy only known keys whose type matches the default. */
  function fill(defaults, saved) {
    if (!isObj(saved)) return defaults;
    for (const k of Object.keys(defaults)) {
      const d = defaults[k], v = saved[k];
      if (d === null) defaults[k] = numOrNull(v);
      else if (isObj(d)) fill(d, v);
      else if (typeof v === typeof d) defaults[k] = v;
    }
    return defaults;
  }

  /** Validate a mark from storage or an imported file; null if unusable. */
  function cleanMark(m) {
    if (!isObj(m) || !['polygon', 'rectangle', 'pin'].includes(m.kind) || !Array.isArray(m.points)) return null;
    const points = m.points.map(p => (Array.isArray(p) ? [p[0], p[1]] : []));
    const valid = points.every(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180);
    if (!valid || (m.kind === 'pin' ? points.length !== 1 : points.length < 3)) return null;
    return {
      id: typeof m.id === 'string' && m.id ? m.id : newId(),
      kind: m.kind,
      name: String(m.name ?? '').slice(0, 200),
      notes: String(m.notes ?? '').slice(0, 20000),
      status: own(MARK_STATUSES, m.status) ? m.status : 'note',
      points,
      elevation_m: numOrNull(m.elevation_m),
      created: typeof m.created === 'string' ? m.created : new Date().toISOString(),
    };
  }

  /** Validate a church the user placed (storage or import); null if unusable. */
  function cleanChurch(c) {
    if (!isObj(c) || !Number.isFinite(c.lat) || !Number.isFinite(c.lon) || Math.abs(c.lat) > 90 || Math.abs(c.lon) > 180) return null;
    const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
    const name = c.unnamed === true ? '' : str(c.name, 200);
    return placeChurch({
      // The prefix keeps these apart from OSM ids such as "way/123".
      id: str(c.id, 60).startsWith('user/') ? c.id : `user/${newId()}`,
      custom: true, name: name || UNNAMED, unnamed: !name,
      category: own(CHURCH_STYLES, c.category) ? c.category : 'other', category_reason: 'added by you',
      denomination: str(c.denomination, 200), address: str(c.address, 300), notes: str(c.notes, 20000),
      elevation_m: numOrNull(c.elevation_m),
    }, c.lat, c.lon);
  }
  /** Set a position and the PY02 figures that follow from it. */
  function placeChurch(c, lat, lon) {
    const { meters, point } = nearestRoad(lat, lon);
    return Object.assign(c, {
      lat: +lat.toFixed(7), lon: +lon.toFixed(7), nearest_py02: point,
      distance_py02_m: Math.round(meters), distance_py02_km: Math.round(meters / 10) / 100,
    });
  }

  function cleanOverrides(o) {
    return isObj(o) ? Object.fromEntries(Object.entries(o).filter(([, v]) => own(CHURCH_STYLES, v))) : {};
  }

  let stored = {};
  try { stored = JSON.parse(localStorage.getItem(STORAGE_KEY)) || HOSTED.saved || {}; } catch { stored = HOSTED.saved || {}; }
  let marks = (Array.isArray(stored.marks) ? stored.marks : []).map(cleanMark).filter(Boolean);
  // Marks that came with the page are taken in once, so deleting one later sticks.
  const batches = Array.isArray(stored.batches) ? stored.batches.filter(b => typeof b === 'string') : [];
  if (window.ADDED_MARKS && !batches.includes(ADDED_MARKS.id)) {
    batches.push(ADDED_MARKS.id);
    marks.push(...ADDED_MARKS.marks.map(cleanMark).filter(m => m && !marks.some(x => x.id === m.id)));
  }
  let overrides = cleanOverrides(stored.overrides);
  let customChurches = (Array.isArray(stored.churches) ? stored.churches : []).map(cleanChurch).filter(Boolean);
  let churches = [...DATA.churches, ...customChurches]; // OSM plus the user's own
  let churchById = new Map(churches.map(c => [c.id, c]));
  let filters = fill(defaultFilters(), stored.filters);
  const ui = fill(defaultUi(), stored.ui);
  let exclusions = fill(defaultExclusions(), stored.exclusions);
  let view = isObj(stored.view) && [stored.view.lat, stored.view.lng, stored.view.zoom].every(Number.isFinite) ? stored.view : null;
  if (!own(MARK_STATUSES, ui.newStatus)) ui.newStatus = 'eliminated';
  // Places from the file, with positions the user gave to those that had none.
  const PLACES = (DATA.places ?? []).filter(p => own(PLACE_STYLES, p.category));
  const isUnlocated = p => p.lat == null || p.lon == null;
  function cleanPlaced(o) {
    const out = {};
    for (const p of PLACES) {
      const v = isObj(o) && own(o, p.id) ? o[p.id] : null;
      if (isUnlocated(p) && isObj(v) && Number.isFinite(v.lat) && Number.isFinite(v.lon) && Math.abs(v.lat) <= 90 && Math.abs(v.lon) <= 180) {
        out[p.id] = { lat: v.lat, lon: v.lon, elevation_m: numOrNull(v.elevation_m) };
      }
    }
    return out;
  }
  let placed = cleanPlaced(stored.placed);
  /** A place with its current position and PY02 figures; null if it has none. */
  function locate(p) {
    const at = isUnlocated(p) ? placed[p.id] : p;
    return at ? placeChurch({ ...p, elevation_m: at.elevation_m, byUser: at !== p }, at.lat, at.lon) : null;
  }
  const LAND = (window.OPEN_LAND?.pieces ?? []).filter(p => own(LAND_KINDS, p.kind));
  // After a new search every kind is shown once, so that new pieces are not missed.
  if (ui.land.made !== window.OPEN_LAND?.made) { ui.land.made = window.OPEN_LAND?.made ?? ''; for (const k of Object.keys(LAND_KINDS)) ui.land[k] = true; }
  ui.land.min = Math.min(200, Math.max(50, Math.round(ui.land.min / 10) * 10));
  const deleted = []; // undo stack of { marks, churches }

  let saveTimer, saveFailed = false;
  function saveNow() {
    HOSTED.sync?.changed();
    writeState();
  }
  function writeState() {
    clearTimeout(saveTimer);
    saveTimer = null;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ marks, batches, overrides, churches: customChurches, exclusions, placed, filters, ui, view, sync: HOSTED.sync?.state() }));
      saveFailed = false;
    } catch {
      if (!saveFailed) toast(t('This browser is not saving your marks. Use Export JSON to keep them.'));
      saveFailed = true;
    }
  }
  function save() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 250); }
  window.addEventListener('pagehide', () => { if (saveTimer) saveNow(); });

  // ------------------------------------------------------------------ syncing
  // The phone copy shares these between devices, one record per item. Filters,
  // layers and the map position stay with each device.
  function sharedItems(s) {
    const items = new Map();
    for (const m of s.marks) items.set(`mark:${m.id}`, m);
    for (const c of s.churches) {
      items.set(`church:${c.id}`, {
        id: c.id, name: c.unnamed ? '' : c.name, unnamed: c.unnamed, category: c.category, denomination: c.denomination,
        address: c.address, notes: c.notes, lat: c.lat, lon: c.lon, elevation_m: c.elevation_m,
      });
    }
    for (const [id, category] of Object.entries(s.overrides)) items.set(`category:${id}`, category);
    for (const [id, spot] of Object.entries(s.placed)) items.set(`place:${id}`, spot);
    // Everything is excluded unless switched off, so only that is recorded.
    for (const [group, list] of Object.entries(s.exclusions)) for (const [id, on] of Object.entries(list)) if (!on) items.set(`allow:${group}:${id}`, true);
    // Last, so it only gets there once the marks of the batch have.
    for (const id of s.batches ?? []) items.set(`batch:${id}`, true);
    return items;
  }
  /** Take in items from another device: [key, value], with value undefined if deleted there. */
  function applyShared(changes) {
    const list = { mark: new Map(marks.map(m => [m.id, m])), church: new Map(customChurches.map(c => [c.id, c])) };
    const spots = { ...placed }, allowed = cleanOverrides(overrides);
    let churchesChanged = false;
    for (const [key, value] of changes) {
      const kind = key.slice(0, key.indexOf(':')), id = key.slice(kind.length + 1), gone = value === undefined;
      if (kind === 'mark' || kind === 'church') {
        const item = gone ? null : kind === 'mark' ? cleanMark(value) : cleanChurch(value);
        if (gone) list[kind].delete(id); else if (item?.id === id) list[kind].set(id, item);
        churchesChanged ||= kind === 'church';
      } else if (kind === 'category') { if (gone) delete allowed[id]; else allowed[id] = value; }
      else if (kind === 'place') { if (gone) delete spots[id]; else spots[id] = value; }
      else if (kind === 'allow') {
        const [group, item] = [id.slice(0, id.indexOf(':')), id.slice(id.indexOf(':') + 1)];
        if (own(exclusions, group) && own(exclusions[group], item)) exclusions[group][item] = gone;
      }
      if (popup && (popup.type === 'place' ? `place:${popup.id}` : popup.type === 'mark' ? `mark:${popup.id}` : popup.id && `church:${popup.id}`) === key) closePopup();
    }
    marks = [...list.mark.values()];
    if (!markById(selectedMark)) selectedMark = null;
    overrides = cleanOverrides(allowed);
    placed = cleanPlaced(spots);
    if (churchesChanged) setCustomChurches([...list.church.values()]);
    metricsCache.clear();
    for (const c of churches) churchMarkers.get(c.id).setIcon(churchIcon(c));
    drawExclusions();
    syncExclusions();
    renderPlaces();
    drawMarks();
    refreshMarks();
  }

  const categoryOf = c => (own(overrides, c.id) ? overrides[c.id] : c.category);

  // ---------------------------------------------------------------------- map
  L.drawLocal.draw.handlers.polygon.tooltip.start = t('Click to start drawing shape.');
  L.drawLocal.draw.handlers.polygon.tooltip.cont = t('Click to continue drawing shape.');
  L.drawLocal.draw.handlers.polygon.tooltip.end = t('Click first point to close this shape.');
  L.drawLocal.draw.handlers.rectangle.tooltip.start = t('Click and drag to draw rectangle.');
  L.drawLocal.draw.handlers.simpleshape.tooltip.end = t('Release mouse to finish drawing.');
  L.drawLocal.draw.handlers.polyline.error = t('<strong>Error:</strong> shape edges cannot cross!');

  const map = L.map('map', { zoomControl: false, maxZoom: 20, minZoom: 6 });
  map.attributionControl.setPrefix(false);
  L.control.zoom({ position: 'topleft', zoomInTitle: t('Zoom in'), zoomOutTitle: t('Zoom out') }).addTo(map);
  L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
  const [S, W, N, E] = DATA.meta.bbox;
  if (view) map.setView([view.lat, view.lng], view.zoom);
  else map.setView(DATA.meta.town_center, 12);

  for (const [name, z] of [['labels', 250], ['boundary', 380], ['land', 385], ['exclusion', 390], ['lots', 395], ['marks', 410], ['road', 430], ['connector', 440]]) {
    map.createPane(name).style.zIndex = z;
    if (name === 'labels') map.getPane(name).style.pointerEvents = 'none';
  }

  const osmParts = t('© {link} contributors').split('{link}');
  const OSM = `${osmParts[0]}<a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>${osmParts[1]}`;
  const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';
  const BASES = HOSTED.bases ?? {
    // Esri has no imagery deeper than zoom 17 here, so closer zooms enlarge it.
    satellite: ['Satellite', L.tileLayer(`${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`,
      { maxNativeZoom: 17, maxZoom: 20, attribution: t('Imagery © Esri, Maxar, Earthstar Geographics') })],
    // tile.openstreetmap.org refuses pages opened from file:// (no Referer),
    // so this uses the OSM France humanitarian rendering of the same data.
    osm: ['OpenStreetMap', L.tileLayer('https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png',
      { subdomains: 'abc', maxNativeZoom: 19, maxZoom: 20, attribution: t('{osm}, tiles by HOT / OSM France', { osm: OSM }) })],
    topo: ['Topo / Relief', L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
      { subdomains: 'abc', maxNativeZoom: 17, maxZoom: 20, attribution: t('{osm}, SRTM, style © OpenTopoMap (CC-BY-SA)', { osm: OSM }) })],
  };
  if (!own(BASES, ui.base)) ui.base = 'satellite';

  const labelsLayer = HOSTED.labels ?? L.tileLayer(`${ESRI}/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}`,
    { pane: 'labels', maxNativeZoom: 17, maxZoom: 20 });
  const boundaryLayer = DATA.boundary
    ? L.polygon(DATA.boundary, { pane: 'boundary', color: '#fff', weight: 2, opacity: .8, dashArray: '8 7', fill: false, interactive: false })
    : null;
  const roadLine = style => L.polyline(DATA.py02, { pane: 'road', interactive: false, lineCap: 'round', lineJoin: 'round', ...style });
  const roadLayer = L.layerGroup([
    roadLine({ color: '#ffb300', weight: 15, opacity: .22 }),
    roadLine({ color: '#1a1200', weight: 8, opacity: .9 }),
    roadLine({ color: '#ffc53d', weight: 4, opacity: 1 }),
  ]);
  // All active rules share one path, so overlaps do not get darker.
  const rulesLayer = L.polygon([], {
    pane: 'exclusion', interactive: false, className: 'exclusion-zone', stroke: false,
    fillColor: 'url(#hatch-exclusion)', fillOpacity: 1, fillRule: 'nonzero',
  });
  const lotLayers = new Map(DEVELOPMENTS.map(d => [d, L.polygon(d.lots.map(l => [l]), {
    pane: 'lots', className: 'mt-lots', color: '#e9b3ff', weight: 1, opacity: .85, fillColor: '#a21caf', fillOpacity: .5,
  }).bindTooltip(() => h('div', {}, h('b', {}, td(d.name)), h('br'), d.traced
    ? t('{by}, excluded (approximate outline)', { by: d.by })
    : t('{by}, excluded', { by: d.by })), { className: 'tip', sticky: true, direction: 'top' })]));
  const exclusionLayer = L.layerGroup([rulesLayer]);
  function drawExclusions() {
    rulesLayer.setLatLngs(Object.keys(RULES).filter(k => exclusions.rules[k]).map(k => [RULES[k].shape]));
    for (const [d, layer] of lotLayers) if (exclusions[d.group][d.id]) layer.addTo(exclusionLayer); else exclusionLayer.removeLayer(layer);
  }
  const landLayer = L.layerGroup();
  const connectorLayer = L.layerGroup().addTo(map);
  const churchLayer = L.layerGroup();
  const placeLayer = L.layerGroup().addTo(map);
  const markLayer = L.layerGroup().addTo(map);

  function toggleLayer(layer, on) { if (layer) on ? layer.addTo(map) : layer.remove(); }

  function applyLayers() {
    for (const [key, [, layer]] of Object.entries(BASES)) toggleLayer(layer, key === ui.base);
    toggleLayer(labelsLayer, ui.labels);
    toggleLayer(boundaryLayer, ui.boundary);
    toggleLayer(exclusionLayer, ui.exclusion);
    toggleLayer(landLayer, ui.openLand);
    toggleLayer(roadLayer, ui.road);
    toggleLayer(churchLayer, ui.churches);
    applyPills();
  }
  function applyPills() { $('map').classList.toggle('pills', ui.pills && map.getZoom() >= COMPACT_LABEL_ZOOM); }

  // ------------------------------------------------------------------- popups
  let popup = null; // { type, id, layer }

  function openPopup(type, id, latlng, content, options = {}) {
    closePopup();
    const layer = L.popup({ maxWidth: Math.min(320, $('map').clientWidth - 62), minWidth: Math.min(270, $('map').clientWidth - 62), autoPanPaddingTopLeft: [10, HOSTED.phone && smallScreen() ? 10 : 70], autoPanPaddingBottomRight: [10, 34], maxHeight: smallScreen() ? Math.max(170, $('map').clientHeight - (HOSTED.phone ? 100 : 150)) : null, ...options })
      .setLatLng(latlng).setContent(content);
    popup = { type, id, layer };
    layer.openOn(map);
    // Leaflet decides whether a click belongs to the popup by walking up from the
    // clicked element. Buttons that re-render the popup are detached by then, so
    // the map would take the click and close it. Stop the click here instead.
    layer.getElement().addEventListener('click', e => e.stopPropagation());
    layer.getElement().querySelector('.leaflet-popup-close-button')?.setAttribute('aria-label', t('Close popup'));
  }
  function closePopup() { if (popup) map.closePopup(popup.layer); }

  map.on('popupclose', e => {
    if (!popup || e.popup !== popup.layer) return;
    const { type } = popup;
    popup = null;
    if (type === 'church') selectChurch(null);
    if (type === 'place') { drawConnector(null); highlightPlace(null); }
    if (type === 'land') selectLand(null);
  });

  // ----------------------------------------------------------------- churches
  let selectedChurch = null;
  let visibleChurches = [];
  const churchMarkers = new Map();

  function badge(cat) {
    const s = CHURCH_STYLES[cat];
    return h('span', { class: 'badge', vars: { '--c': s.color, '--tint': s.tint } }, s.emoji);
  }

  function churchIcon(c) {
    const pill = h('span', { class: 'pill' }, `${c.elevation_m == null ? t('n/a') : `${nf(c.elevation_m)}m`} · ${nf(c.distance_py02_km, 1)}km`);
    return L.divIcon({
      className: `church-marker${c.id === selectedChurch ? ' selected' : ''}`,
      html: h('div', {}, badge(categoryOf(c)), pill), iconSize: [30, 30], iconAnchor: [15, 15],
    });
  }

  function addChurchMarker(c) {
    const m = L.marker([c.lat, c.lon], { icon: churchIcon(c), alt: td(c.name), riseOnHover: true });
    m.bindTooltip(() => {
      const s = CHURCH_STYLES[categoryOf(c)];
      return h('div', {}, h('b', {}, td(c.name)), h('br'), `${s.emoji} ${s.label}`, h('br'),
        t('Elevation {elevation}', { elevation: fmtElev(c.elevation_m) }), h('br'), t('{distance} from PY02', { distance: fmtDist(c.distance_py02_m) }));
    }, { className: 'tip', direction: 'top', offset: [0, -16] });
    m.on('click', () => { if (mode) mapAction(m.getLatLng()); else openChurch(c.id); });
    churchMarkers.set(c.id, m);
  }
  churches.forEach(addChurchMarker);

  /** Replace the user's own churches and rebuild what depends on the full list. */
  function setCustomChurches(list) {
    // Close first: deselecting still needs the church being removed or replaced.
    if (selectedChurch && churchById.get(selectedChurch).custom) closePopup();
    customChurches = list;
    churches = [...DATA.churches, ...list];
    churchById = new Map(churches.map(c => [c.id, c]));
    churchLayer.clearLayers();
    churchMarkers.clear();
    churches.forEach(addChurchMarker);
    renderUnlocated();
  }

  function churchMatches(c) {
    if (!filters.cats[categoryOf(c)]) return false;
    if (filters.maxKm != null && c.distance_py02_m > filters.maxKm * 1000) return false;
    // Unknown elevation cannot satisfy an elevation limit.
    if (filters.emin != null && !(c.elevation_m != null && c.elevation_m >= filters.emin)) return false;
    if (filters.emax != null && !(c.elevation_m != null && c.elevation_m <= filters.emax)) return false;
    const strip = value => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const q = strip(filters.search.trim());
    if (q && !strip([td(c.name), td(c.denomination), td(c.address), c.notes, CHURCH_STYLES[categoryOf(c)].label].filter(Boolean).join(' ')).includes(q)) return false;
    if (filters.hideElim && marks.some(m => m.status === 'eliminated' && m.kind !== 'pin' && inPolygon(c.lat, c.lon, m.points))) return false;
    return true;
  }

  const byName = (a, b) => a.unnamed - b.unnamed || a.name.localeCompare(b.name, 'es');
  const byElev = dir => (a, b) => (a.elevation_m == null) - (b.elevation_m == null) || dir * (a.elevation_m - b.elevation_m);
  const SORTS = {
    distance: (a, b) => a.distance_py02_m - b.distance_py02_m,
    'elev-desc': byElev(-1),
    'elev-asc': byElev(1),
    name: byName,
    category: (a, b) => CATS.indexOf(categoryOf(a)) - CATS.indexOf(categoryOf(b)) || byName(a, b),
  };

  const churchLine = c => {
    const category = CHURCH_STYLES[categoryOf(c)].label;
    const label = c.custom ? t('{category} (added by you)', { category })
      : own(overrides, c.id) ? t('{category} (your override)', { category }) : category;
    return [label, td(c.address)].filter(Boolean).join(', ');
  };

  function renderChurches() {
    visibleChurches = churches.filter(churchMatches).sort(SORTS[filters.sort] || SORTS.distance);
    const visible = new Set(visibleChurches.map(c => c.id));
    for (const [id, m] of churchMarkers) {
      if (visible.has(id)) m.addTo(churchLayer); else churchLayer.removeLayer(m);
    }
    if (selectedChurch && !visible.has(selectedChurch)) closePopup();

    $('church-count').textContent = t('{visible} of {total} churches', { visible: visibleChurches.length, total: churches.length });
    $('church-list').replaceChildren(...visibleChurches.map(c => {
      const cat = categoryOf(c);
      return h('li', {}, h('button', {
        class: `church-row${c.id === selectedChurch ? ' selected' : ''}`, 'data-church': c.id,
        onclick: () => openChurch(c.id, true),
      }, badge(cat),
      h('span', {}, h('span', { class: `name${c.unnamed ? ' unnamed' : ''}` }, td(c.name)),
        h('small', {}, churchLine(c))),
      h('span', { class: 'figures' }, h('b', {}, fmtDist(c.distance_py02_m)), h('small', {}, fmtElev(c.elevation_m)))));
    }));
    if (!visibleChurches.length) {
      $('church-list').append(h('li', { class: 'empty' }, churches.length
        ? t('No churches match these filters.') : t('OpenStreetMap has no churches mapped in this area yet.')));
    }

    // Category counts sit on both the filter chips and the layer panel.
    const counts = Object.fromEntries(CATS.map(k => [k, churches.filter(c => categoryOf(c) === k).length]));
    $('f-cats').replaceChildren(...CATS.map(k => {
      const s = CHURCH_STYLES[k];
      return h('button', { 'aria-pressed': String(filters.cats[k]), vars: { '--c': s.color }, onclick: e => {
        setCategory(k, !filters.cats[k]);
        // The chips are rebuilt on render, so put keyboard focus back.
        if (e.detail === 0) $('f-cats').children[CATS.indexOf(k)].focus();
      } }, `${s.emoji} ${s.label} ${counts[k]}`);
    }));
    for (const k of CATS) {
      $(`ov-${k}`).checked = filters.cats[k];
      $(`ov-n-${k}`).textContent = counts[k];
    }
    renderKpis();
  }

  function setCategory(k, on) { filters.cats[k] = on; save(); renderChurches(); }

  function drawConnector(c) {
    connectorLayer.clearLayers();
    if (!c) return;
    const line = [[c.lat, c.lon], c.nearest_py02];
    const opts = { pane: 'connector', interactive: false };
    L.polyline(line, { ...opts, color: '#000', weight: 5, opacity: .55 }).addTo(connectorLayer);
    L.polyline(line, { ...opts, color: '#fff', weight: 2.5, dashArray: '7 7' }).addTo(connectorLayer);
    L.circleMarker(c.nearest_py02, { ...opts, radius: 5, color: '#1a1200', weight: 2, fillColor: '#ffc53d', fillOpacity: 1 }).addTo(connectorLayer);
    L.marker([(line[0][0] + line[1][0]) / 2, (line[0][1] + line[1][1]) / 2], {
      interactive: false, keyboard: false,
      icon: L.divIcon({ className: 'connector-label', iconSize: [0, 0], html: h('span', {}, t('{distance} to PY02', { distance: fmtDist(c.distance_py02_m) })) }),
    }).addTo(connectorLayer);
  }

  function selectChurch(id) {
    const previous = selectedChurch;
    selectedChurch = id;
    for (const x of [previous, id]) churchMarkers.get(x)?.setIcon(churchIcon(churchById.get(x)));
    drawConnector(id ? churchById.get(id) : null);
    for (const row of $('church-list').querySelectorAll('.church-row')) {
      const on = row.dataset.church === id;
      row.classList.toggle('selected', on);
      if (on) row.scrollIntoView({ block: 'nearest' });
    }
  }

  function openChurch(id, fromList) {
    if (mode) setMode(null);
    const c = churchById.get(id);
    if (fromList) {
      if (!ui.churches) { ui.churches = true; $('ov-churches').checked = true; applyLayers(); save(); }
      if (smallScreen()) setCollapsed(true);
      const bounds = L.latLngBounds([[c.lat, c.lon], c.nearest_py02]);
      // Leave headroom for the popup so the whole line to PY02 stays visible.
      const { x, y } = map.getSize();
      map.fitBounds(bounds, {
        paddingTopLeft: [Math.min(170, x * .3), Math.min(400, y * .5)],
        paddingBottomRight: [Math.min(210, x * .3), 45], maxZoom: 16, animate: false,
      });
    } else if (ui.tab !== 'churches') setTab('churches');
    openPopup('church', id, [c.lat, c.lon], churchPopup(c), { offset: [0, -10] });
    selectChurch(id);
  }

  function addChurch({ lat, lng }, details = {}) {
    const c = cleanChurch({ category: 'other', ...details, lat, lon: lng });
    setCustomChurches([...customChurches, c]);
    ui.churches = true;
    $('ov-churches').checked = true;
    applyLayers();
    if (!churchMatches(c)) {
      filters = defaultFilters();
      syncFilterInputs();
      toast(t('Church filters were reset so the new church is visible.'));
    }
    saveNow();
    refreshMarks();
    openChurch(c.id);
    popup.layer.getElement().querySelector('.title-input').focus({ preventScroll: true });
    loadChurchElevation(c);
  }

  const elevationPending = new Map(); // church -> latest lookup
  async function loadChurchElevation(c) {
    const { lat, lon } = c, lookup = {};
    // Only touch the elevation line: the user may be typing in this popup.
    const showLine = failed => {
      if (popup?.id === c.id) popup.layer.getElement()?.querySelector('[data-elev]')?.replaceChildren(churchElevation(c, failed));
    };
    elevationPending.set(c, lookup);
    showLine();
    let failed = false;
    try {
      const v = await fetchElevation(lat, lon);
      if (churchById.get(c.id) !== c || c.lat !== lat || c.lon !== lon) return; // deleted or moved meanwhile
      c.elevation_m = v;
      save();
      churchMarkers.get(c.id).setIcon(churchIcon(c));
      renderChurches();
    } catch (err) {
      failed = true;
      if (elevationPending.get(c) === lookup) toast(td(err.message));
    } finally {
      if (elevationPending.get(c) === lookup) {
        elevationPending.delete(c);
        showLine(failed);
      }
    }
  }
  function churchElevation(c, failed) {
    if (c.elevation_m != null) return t('{meters} m above sea level', { meters: nf(c.elevation_m, 1) });
    if (!c.custom) return t('Not available');
    if (elevationPending.has(c)) return t('Checking…');
    return h('button', { class: 'link', onclick: () => loadChurchElevation(c) }, failed ? t('Try again') : t('Check elevation'));
  }

  function deleteChurch(c) {
    deleted.push({ marks: [], churches: [c] });
    setCustomChurches(customChurches.filter(x => x !== c));
    saveNow();
    refreshMarks();
    toast(t('Deleted {name}.', { name: td(c.name) }), t('Undo'), undoDelete);
  }

  /** Text field of a church the user added; saves as they type. */
  function churchField(c, field, el) {
    el.value = field === 'name' && c.unnamed ? '' : c[field];
    el.addEventListener('input', () => {
      if (field === 'name') { c.unnamed = !el.value.trim(); c.name = c.unnamed ? UNNAMED : el.value; } else c[field] = el.value;
      // Update the list row in place; rebuilding it could swallow a click on it.
      const row = document.querySelector(`.church-row[data-church="${CSS.escape(c.id)}"]`);
      if (row) {
        const name = row.querySelector('.name');
        name.textContent = td(c.name);
        name.classList.toggle('unnamed', c.unnamed);
        row.querySelector('small').textContent = churchLine(c);
      }
      save();
    });
    return el;
  }

  function churchPopup(c) {
    const cat = categoryOf(c), s = CHURCH_STYLES[cat], overridden = own(overrides, c.id);
    const fact = (k, v) => (v ? [h('dt', {}, k), h('dd', {}, v)] : []);
    const select = h('select', { id: 'override', onchange: () => {
      if (c.custom) c.category = select.value; else if (select.value === 'reset') delete overrides[c.id]; else overrides[c.id] = select.value;
      save();
      churchMarkers.get(c.id).setIcon(churchIcon(c));
      renderChurches();
      if (popup?.id === c.id) popup.layer.setContent(churchPopup(c));
      refreshMarks(); // church breakdowns inside sections
    } },
    CATS.map(k => h('option', { value: k, selected: k === cat }, `${CHURCH_STYLES[k].emoji} ${CHURCH_STYLES[k].label}`)),
    c.custom ? null : h('option', { value: 'reset', disabled: !overridden }, c.osm_type ? t('Reset to OSM') : t('Reset')));

    return h('div', { class: 'popup' },
      c.custom
        ? churchField(c, 'name', h('input', { type: 'text', class: 'title-input', maxLength: 200, placeholder: t('Church name'), 'aria-label': t('Church name') }))
        : h('h3', {}, td(c.name)),
      h('div', { class: 'cat' }, badge(cat), h('span', {}, h('b', {}, s.label),
        h('small', {}, overridden ? t('your override (was {reason})', { reason: td(c.category_reason) }) : td(c.category_reason)))),
      h('dl', { class: 'facts' },
        h('dt', {}, t('Elevation')), h('dd', { 'data-elev': '' }, churchElevation(c)),
        fact(t('Straight line to PY02'), t('{meters} m ({kilometers} km)', { meters: nf(c.distance_py02_m), kilometers: nf(c.distance_py02_km, 2) })),
        fact(t('Excluded area'), showExclusions(excludedBy(c.lat, c.lon))),
        c.custom ? [] : [fact(t('Denomination'), td(c.denomination)), fact(t('Address'), td(c.address))].flat(),
        fact(t('Coordinates'), fmtPos(c.lat, c.lon))),
      h('div', { class: 'override' }, h('label', { htmlFor: 'override' }, t('Category')), select),
      c.custom ? [
        churchField(c, 'denomination', h('input', { type: 'text', maxLength: 200, placeholder: t('Denomination'), 'aria-label': t('Denomination') })),
        churchField(c, 'address', h('input', { type: 'text', maxLength: 300, placeholder: t('Address or area'), 'aria-label': t('Address or area') })),
        churchField(c, 'notes', h('textarea', { rows: 2, placeholder: t('Notes'), 'aria-label': t('Notes') })),
      ] : null,
      h('div', { class: 'actions' },
        c.custom ? [
          h('button', { onclick: () => startChurchMove(c) }, t('Move')),
          h('button', { class: 'danger', onclick: () => deleteChurch(c) }, t('Delete')),
        ] : null,
        h('button', { onclick: () => copyText(fmtPos(c.lat, c.lon)) }, t('Copy coords')),
        extLink(gmaps(c.lat, c.lon), 'Google Maps'),
        !c.osm_type ? null : extLink(`https://www.openstreetmap.org/${c.osm_type}/${c.osm_id}`, 'OpenStreetMap')),
      !c.osm_type ? null : h('details', {}, h('summary', {}, t('OSM tags')), Object.entries(c.tags || {}).map(([k, v]) => h('div', {}, `${k} = ${v}`))));
  }

  // ------------------------------------------------------------------- places
  const placeBadge = cat => {
    const s = PLACE_STYLES[cat];
    return h('span', { class: 'badge place', vars: { '--c': s.color, '--tint': s.tint } }, s.emoji);
  };
  const lookUp = p => extLink(`https://www.google.com/maps/search/${encodeURIComponent(`${p.name}, Campo 9, Dr. Juan Eulogio Estigarribia`)}`, t('Look up'));

  // Plots for sale carry a price and size; other places do not.
  const fmtGs = v => `₲ ${nf(v)}`;
  const plotLine = p => p.category === 'lot' && [p.price_gs && fmtGs(p.price_gs), p.m2 && `${nf(p.m2)} m²`].filter(Boolean).join(', ');
  const placeLine = p => plotLine(p) || (p.byUser
    ? t('{kind} (placed by you)', { kind: PLACE_STYLES[p.category].one })
    : PLACE_STYLES[p.category].one);

  function renderPlaces() {
    placeLayer.clearLayers();
    const all = PLACES.map(p => [p, locate(p)]);
    for (const [, p] of all) {
      if (!p || !ui.places[p.category]) continue;
      const m = L.marker([p.lat, p.lon], { alt: p.name, riseOnHover: true,
        icon: L.divIcon({ className: 'church-marker place-marker', iconSize: [30, 30], iconAnchor: [15, 15], html: h('div', {}, placeBadge(p.category)) }) });
      m.bindTooltip(() => h('div', {}, h('b', {}, p.name), h('br'), `${PLACE_STYLES[p.category].emoji} ${PLACE_STYLES[p.category].one}`, h('br'),
        ...(plotLine(p) ? [h('b', {}, plotLine(p)), h('br')] : []),
        t('Elevation {elevation}', { elevation: fmtElev(p.elevation_m) }), h('br'), t('{distance} from PY02', { distance: fmtDist(p.distance_py02_m) })), { className: 'tip', direction: 'top', offset: [0, -16] });
      m.on('click', () => { if (mode) mapAction(m.getLatLng()); else openPlace(p.id); });
      m.addTo(placeLayer);
    }
    $('p-cats').replaceChildren(...Object.entries(PLACE_STYLES).map(([k, s], i) => h('button', {
      'aria-pressed': String(ui.places[k]), vars: { '--c': s.color },
      onclick: e => { setPlaces(k, !ui.places[k]); if (e.detail === 0) $('p-cats').children[i].focus(); },
    }, `${s.emoji} ${s.label} ${PLACES.filter(p => p.category === k).length}`)));
    for (const k of Object.keys(PLACE_STYLES)) {
      $(`pl-${k}`).checked = ui.places[k];
      $(`pl-n-${k}`).textContent = all.filter(([, p]) => p?.category === k).length; // on the map
    }

    const shown = all.filter(([p]) => ui.places[p.category]);
    const rows = shown.filter(([, p]) => p).map(([, p]) => p).sort((a, b) => a.distance_py02_m - b.distance_py02_m);
    const missing = shown.filter(([, p]) => !p).map(([p]) => p);
    $('place-list').replaceChildren(
      ...rows.map(p => h('li', {}, h('button', { class: 'church-row', 'data-place': p.id, onclick: () => openPlace(p.id, true) },
        placeBadge(p.category),
        h('span', {}, h('span', { class: 'name' }, p.name), h('small', {}, [placeLine(p), td(p.address)].filter(Boolean).join(', '))),
        h('span', { class: 'figures' }, h('b', {}, fmtDist(p.distance_py02_m)), h('small', {}, fmtElev(p.elevation_m)))))),
      ...(missing.length ? [h('li', { class: 'list-head' }, t('{count} without a location: not on the map yet', { count: missing.length }))] : []),
      ...missing.map(p => h('li', { class: 'unplaced' }, placeBadge(p.category),
        h('span', {}, h('b', {}, p.name), h('small', {}, td(p.address)), lookUp(p)),
        h('button', { onclick: () => setMode({ type: 'locate', item: p, done: at => putPlace(p, at) }) }, t('Place')))));
    if (!shown.length) $('place-list').append(h('li', { class: 'empty' }, PLACES.length ? t('Switch on a kind of place above.') : t('my_places.json has no places.')));
  }

  function setPlaces(k, on) {
    ui.places[k] = on;
    if (!on && popup?.type === 'place' && PLACES.find(p => p.id === popup.id).category === k) closePopup();
    save();
    renderPlaces();
  }
  function highlightPlace(id) {
    for (const row of $('place-list').querySelectorAll('.church-row')) row.classList.toggle('selected', row.dataset.place === id);
  }

  async function putPlace(p, { lat, lng }) {
    const spot = placed[p.id] = { lat: +lat.toFixed(7), lon: +lng.toFixed(7), elevation_m: null };
    ui.places[p.category] = true;
    saveNow();
    renderPlaces();
    refreshMarks();
    openPlace(p.id);
    try {
      const v = await fetchElevation(spot.lat, spot.lon);
      if (placed[p.id] !== spot) return; // moved or removed meanwhile
      spot.elevation_m = v;
      save();
      renderPlaces();
      if (popup?.id === p.id) { popup.layer.setContent(placePopup(locate(p))); highlightPlace(p.id); }
    } catch (err) { toast(td(err.message)); }
  }

  function openPlace(id, fromList) {
    if (mode) setMode(null);
    const p = locate(PLACES.find(x => x.id === id));
    if (fromList) {
      if (smallScreen()) setCollapsed(true);
      map.setView([p.lat, p.lon], Math.max(map.getZoom(), 15), { animate: false });
    } else if (ui.tab !== 'places') setTab('places');
    openPopup('place', id, [p.lat, p.lon], placePopup(p), { offset: [0, -10] });
    drawConnector(p);
    highlightPlace(id);
    document.querySelector(`[data-place="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
  }
  function placePopup(p) {
    const original = PLACES.find(x => x.id === p.id), why = showExclusions(excludedBy(p.lat, p.lon));
    const fact = (k, v) => (v ? [h('dt', {}, k), h('dd', {}, v)] : []);
    return h('div', { class: 'popup' }, h('h3', {}, p.name),
      h('div', { class: 'cat' }, placeBadge(p.category), h('span', {}, h('b', {}, PLACE_STYLES[p.category].one), h('small', {}, p.byUser ? t('placed by you') : t('from your list')))),
      h('dl', { class: 'facts' },
        fact(t('Price'), p.price_gs && h('b', {}, fmtGs(p.price_gs))),
        fact(t('Land'), p.m2 && h('b', {}, `${nf(p.m2)} m²`)),
        fact(t('Price per m²'), p.price_gs && p.m2 && fmtGs(p.price_gs / p.m2)),
        fact(t('Dimensions'), td(p.size)), fact(t('Note'), td(p.note)),
        fact(t('Elevation'), p.elevation_m == null ? t('Not available') : t('{meters} m above sea level', { meters: nf(p.elevation_m, 1) })),
        fact(t('Straight line to PY02'), t('{meters} m ({kilometers} km)', { meters: nf(p.distance_py02_m), kilometers: nf(p.distance_py02_km, 2) })),
        fact(t('Excluded area'), why), fact(t('Address'), td(p.address)), fact(t('Coordinates'), fmtPos(p.lat, p.lon)), fact(t('Listing seen'), p.checked)),
      h('div', { class: 'actions' },
        p.url && extLink(p.url, t('Open listing')),
        p.byUser ? [
          h('button', { onclick: () => setMode({ type: 'locate', item: original, done: at => putPlace(original, at) }) }, t('Move')),
          h('button', { class: 'danger', onclick: () => {
            const old = placed[p.id];
            closePopup();
            delete placed[p.id];
            saveNow(); renderPlaces(); refreshMarks();
            toast(t('Took {name} off the map.', { name: p.name }), t('Undo'), () => { placed[p.id] = old; saveNow(); renderPlaces(); refreshMarks(); });
          } }, t('Take off map')),
        ] : null,
        h('button', { onclick: () => copyText(fmtPos(p.lat, p.lon)) }, t('Copy coords')), extLink(gmaps(p.lat, p.lon), 'Google Maps')));
  }

  /** Listed churches with no coordinates; one placed by the user drops off. */
  function renderUnlocated() {
    const left = (DATA.unlocated ?? []).filter(c => !customChurches.some(x => x.name === c.name));
    $('unlocated').hidden = !left.length;
    $('unlocated').querySelector('summary').textContent = t('{count} listed churches have no location', { count: left.length });
    $('unlocated').querySelector('ul').replaceChildren(...left.map(c => h('li', {}, `${td(c.name)} (${td(c.address)}) `, lookUp(c),
      h('button', { class: 'link', onclick: () => setMode({ type: 'locate', item: c, done: at => addChurch(at, c) }) }, t('Place')))));
  }

  // --------------------------------------------------------------- open land
  const landRect = m => `${m} × ${Math.round(m * LAND_RATIO)} m`;
  const openLandName = id => t('Open land {id}', { id });
  /** Marks made from open land carry its English name; show it in the page's language. */
  const markName = m => m.name.replace(/^Open land (\d+)$/, (all, id) => openLandName(id));
  const fitText = fit => (fit >= 300 ? t('Fits {size} or more', { size: landRect(fit) }) : t('Fits {size}', { size: landRect(fit) }));
  const fitSize = fit => (fit >= 300 ? t('{size} or more', { size: landRect(fit) }) : landRect(fit));
  const landById = new Map(LAND.map(p => [p.id, p]));
  const landColor = p => (p.doubt ? LAND_DOUBT_COLOR : LAND_KINDS[p.kind].color);
  const landDoubt = p => p.doubt && (LAND_DOUBTS[p.doubt] ?? t('Doubtful'));
  const landShapes = new Map(LAND.map(p => {
    const k = LAND_KINDS[p.kind], color = landColor(p);
    const layer = L.polygon(p.rings, { pane: 'land', className: 'open-land', color, weight: 2, opacity: .95, dashArray: k.dash, fillColor: color, fillOpacity: p.doubt ? .14 : k.fill });
    layer.bindTooltip(() => h('div', {}, h('b', {}, t('Open land {id}, {area}', { id: p.id, area: fmtHa(p.ha * 1e4) })), h('br'), k.label, h('br'), ...(p.doubt ? [landDoubt(p), h('br')] : []), fitText(p.fit)), { className: 'tip', sticky: true, direction: 'top' });
    layer.on('click', e => { L.DomEvent.stopPropagation(e); if (mode) mapAction(e.latlng); else openLand(p.id, e.latlng); });
    return [p.id, layer];
  }));
  const LAND_SORTS = { size: (a, b) => b.ha - a.ha, small: (a, b) => a.ha - b.ha, distance: (a, b) => a.py02 - b.py02 };
  const landMatches = p => p.fit >= ui.land.min && (ui.land.doubt || !p.doubt);
  const landShown = p => ui.land[p.kind] && landMatches(p);
  const landCountText = (count, area, small, off) => {
    const vars = { count, area, small, off }, one = count === 1;
    if (small && off) {
      if (one) return t('{count} piece, {area} ha in all. Hidden: {small} smaller and {off} of kinds that are not ticked.', vars);
      return t('{count} pieces, {area} ha in all. Hidden: {small} smaller and {off} of kinds that are not ticked.', vars);
    }
    if (small) {
      if (one) return t('{count} piece, {area} ha in all. Hidden: {small} smaller.', vars);
      return t('{count} pieces, {area} ha in all. Hidden: {small} smaller.', vars);
    }
    if (off) {
      if (one) return t('{count} piece, {area} ha in all. Hidden: {off} of kinds that are not ticked.', vars);
      return t('{count} pieces, {area} ha in all. Hidden: {off} of kinds that are not ticked.', vars);
    }
    if (one) return t('{count} piece, {area} ha in all.', vars);
    return t('{count} pieces, {area} ha in all.', vars);
  };

  function renderLand() {
    const rows = LAND.filter(landShown).sort(LAND_SORTS[ui.land.sort] ?? LAND_SORTS.size), on = new Set(rows.map(p => p.id));
    for (const [id, layer] of landShapes) if (on.has(id)) layer.addTo(landLayer); else landLayer.removeLayer(layer);
    if (popup?.type === 'land' && !on.has(popup.id)) closePopup();
    $('land-min').value = ui.land.min;
    $('land-min-out').textContent = `${landRect(ui.land.min)} (${nf(ui.land.min ** 2 * LAND_RATIO / 1e4, 1)} ha)`;
    $('land-min').setAttribute('aria-valuetext', landRect(ui.land.min));
    for (const b of $('land-presets').children) b.setAttribute('aria-pressed', String(+b.dataset.m === ui.land.min));
    for (const k of Object.keys(LAND_KINDS)) {
      $(`land-${k}`).checked = ui.land[k];
      $(`land-n-${k}`).textContent = LAND.filter(p => p.kind === k && landMatches(p)).length;
    }
    $('land-doubt').checked = ui.land.doubt;
    $('land-n-doubt').textContent = LAND.filter(p => p.doubt && p.fit >= ui.land.min && ui.land[p.kind]).length;
    $('ov-n-openLand').textContent = rows.length;
    const small = LAND.filter(p => !on.has(p.id) && !p.doubt && ui.land[p.kind] && p.fit < ui.land.min).length;
    const off = LAND.filter(p => !on.has(p.id) && !p.doubt && !ui.land[p.kind]).length;
    $('land-count').textContent = landCountText(rows.length, nf(rows.reduce((s, p) => s + p.ha, 0)), small, off);
    $('land-list').replaceChildren(...rows.map(p => h('li', {}, h('button', { class: 'church-row', 'data-land': p.id, onclick: () => openLand(p.id, null, true) },
      h('span', { class: `swatch${LAND_KINDS[p.kind].dash ? ' dashed' : ''}`, vars: { '--c': landColor(p) } }),
      h('span', {}, h('span', { class: 'name' }, openLandName(p.id)), h('small', {}, fitText(p.fit)), p.doubt && h('small', { class: 'doubt' }, landDoubt(p))),
      h('span', { class: 'figures' }, h('b', {}, fmtHa(p.ha * 1e4)), h('small', {}, fmtDist(p.py02)))))));
    if (!rows.length) $('land-list').append(h('li', { class: 'empty' }, LAND.length ? t('Nothing this large. Lower the minimum size.') : t('open_land.js is missing.')));
    if (popup?.type === 'land') selectLand(popup.id);
  }
  function selectLand(id) {
    for (const [k, layer] of landShapes) {
      const s = LAND_KINDS[landById.get(k).kind];
      layer.setStyle(k === id ? { weight: 4, color: '#ffffff', dashArray: null } : { weight: 2, color: landColor(landById.get(k)), dashArray: s.dash ?? null });
    }
    for (const row of $('land-list').querySelectorAll('.church-row')) row.classList.toggle('selected', +row.dataset.land === id);
  }
  function openLand(id, at, fromList) {
    if (mode) setMode(null);
    const p = landById.get(id);
    if (!ui.openLand) { ui.openLand = true; $('ov-openLand').checked = true; applyLayers(); save(); }
    if (fromList) {
      if (smallScreen()) setCollapsed(true);
      map.fitBounds(landShapes.get(id).getBounds(), { padding: [80, 80], maxZoom: 17, animate: false });
    } else if (ui.tab !== 'land') setTab('land');
    openPopup('land', id, at ?? [p.lat, p.lon], landPopup(p));
    selectLand(id);
    document.querySelector(`[data-land="${id}"]`)?.scrollIntoView({ block: 'nearest' });
  }
  function landPopup(p) {
    const k = LAND_KINDS[p.kind], why = showExclusions(excludedBy(p.lat, p.lon));
    const fact = (label, v) => (v ? [h('dt', {}, label), h('dd', {}, v)] : []);
    return h('div', { class: 'popup' }, h('h3', {}, openLandName(p.id)),
      h('div', { class: 'cat' }, h('span', { class: `swatch${k.dash ? ' dashed' : ''}`, vars: { '--c': landColor(p) } }), h('span', {}, h('b', {}, k.label), h('small', {}, k.hint))),
      p.doubt && h('p', { class: 'note doubt' }, t('Doubtful: {reason}.', { reason: landDoubt(p) })),
      h('dl', { class: 'facts' },
        fact(t('Open area'), fmtHa(p.ha * 1e4)),
        fact(t('Largest fit'), fitSize(p.fit)),
        fact(t('Whole parcel'), p.parcel_ha && fmtHa(p.parcel_ha * 1e4)),
        fact(t('Titles touched'), p.titles && String(p.titles)),
        fact(t('Cadastral no.'), p.cadastre),
        fact(t('Tree cover'), t('about {percent}%', { percent: p.trees })),
        fact(t('Elevation'), p.elevation_m == null ? t('Not available') : t('{meters} m above sea level', { meters: nf(p.elevation_m, 1) })),
        fact(t('Straight line to PY02'), fmtDist(p.py02)),
        fact(t('Excluded area'), why), fact(t('Coordinates'), fmtPos(p.lat, p.lon))),
      h('div', { class: 'actions' },
        h('button', { onclick: () => {
          const name = openLandName(p.id), either = [name, `Open land ${p.id}`, window.ES?.['Open land {id}']?.replace('{id}', p.id)], had = marks.find(m => either.includes(m.name));
          if (had) openMark(had.id); else addMark('polygon', p.rings[0], { status: 'watchlist', name });
        } }, t('Add to watchlist')),
        h('button', { onclick: () => copyText(fmtPos(p.lat, p.lon)) }, t('Copy coords')), extLink(gmaps(p.lat, p.lon), 'Google Maps')));
  }

  function buildLand() {
    const change = () => { save(); renderLand(); };
    $('land-kinds').append(...Object.entries(LAND_KINDS).map(([k, s]) => h('label', { title: s.hint },
      h('input', { type: 'checkbox', id: `land-${k}`, onchange: e => { ui.land[k] = e.target.checked; change(); } }),
      h('span', {}, h('span', { class: `swatch${s.dash ? ' dashed' : ''}`, vars: { '--c': s.color } }), s.label), h('span', { class: 'n', id: `land-n-${k}` }))));
    $('land-presets').append(...[[50, '50 × 60'], [80, '80 × 96'], [100, t('Church site 100 × 120')], [150, '150 × 180']].map(([m, label]) => h('button', { 'data-m': m, onclick: () => { ui.land.min = m; change(); } }, label)));
    $('land-min').addEventListener('input', e => { ui.land.min = +e.target.value; change(); });
    $('land-doubt').addEventListener('change', e => { ui.land.doubt = e.target.checked; change(); });
    if (!own(LAND_SORTS, ui.land.sort)) ui.land.sort = 'size';
    $('land-sort').value = ui.land.sort;
    $('land-sort').addEventListener('change', e => { ui.land.sort = e.target.value; change(); });
    $('land-note').textContent = LAND.length ? t('Worked out on {date} from satellite images, mapped buildings and the public cadastre map, then checked by eye. It does not mean the land is for sale. Visit, and confirm title and boundaries before any offer.', { date: window.OPEN_LAND.made }) : '';
    renderLand();
  }

  // --------------------------------------------------------------- land marks
  let selectedMark = null;
  const markLayers = new Map();
  const metricsCache = new Map(); // id -> geometry metrics, dropped when the shape changes
  const markById = id => marks.find(m => m.id === id);

  function metrics(m) {
    if (!metricsCache.has(m.id)) {
      const g = measure(m.kind, m.points);
      metricsCache.set(m.id, g);
    }
    return metricsCache.get(m.id);
  }
  function excluded(m) {
    const g = metrics(m);
    if (!g.excluded) {
      const why = m.kind === 'pin' ? excludedBy(...m.points[0]) : [];
      g.excluded = m.kind === 'pin' ? { share: why.length ? 100 : 0, why } : exclusionShare(m.points);
    }
    return g.excluded;
  }
  function measure(kind, points) {
    const g = kind === 'pin' ? { area: 0, centroid: points[0] } : areaAndCentroid(points);
    return { ...g, center_m: nearestRoad(...g.centroid).meters, edge_m: kind === 'pin' ? null : edgeToRoad(points) };
  }
  function churchesInside(m) {
    const inside = churches.filter(c => inPolygon(c.lat, c.lon, m.points));
    return { total: inside.length, ...Object.fromEntries(CATS.map(k => [k, inside.filter(c => categoryOf(c) === k).length])) };
  }

  function markStyle(m) {
    const s = MARK_STATUSES[m.status], dim = ui.focus && m.status === 'eliminated';
    return {
      color: s.color, weight: m.id === selectedMark ? 4.5 : 2.5, opacity: dim ? .35 : 1,
      fillColor: dim ? '#e5383b' : s.fill, fillOpacity: dim ? .08 : s.fillOpacity,
    };
  }
  function pinIcon(m) {
    const s = MARK_STATUSES[m.status];
    const cls = `${m.id === selectedMark ? ' selected' : ''}${ui.focus && m.status === 'eliminated' ? ' dim' : ''}`;
    return L.divIcon({
      className: `mark-pin${cls}`, iconSize: [26, 26], iconAnchor: [13, 31],
      html: h('span', { vars: { '--c': s.color, '--on': s.on || '#0b1012' } }, h('i', {}, s.glyph)),
    });
  }

  function makeLayer(m) {
    let layer;
    if (m.kind === 'pin') layer = L.marker(m.points[0], { icon: pinIcon(m), alt: m.name });
    else {
      const opts = { pane: 'marks', editing: {}, ...markStyle(m) };
      layer = m.kind === 'rectangle' ? L.rectangle(L.latLngBounds(m.points), opts) : L.polygon(m.points, opts);
    }
    layer.bindTooltip(() => h('div', {}, h('b', {}, markName(m) || t('Untitled')), h('br'),
      m.kind === 'pin' ? MARK_STATUSES[m.status].label : t('{status}, {area}', { status: MARK_STATUSES[m.status].label, area: fmtHa(metrics(m).area) })),
    { className: 'tip', sticky: m.kind !== 'pin', direction: 'top', offset: m.kind === 'pin' ? [0, -30] : [0, -6] });
    layer.on('click', e => {
      L.DomEvent.stopPropagation(e);
      if (mode) mapAction(e.latlng); else openMark(m.id, false, m.kind === 'pin' ? null : e.latlng);
    });
    return layer;
  }

  function drawMarks() {
    markLayer.clearLayers();
    markLayers.clear();
    for (const m of marks) {
      const layer = makeLayer(m);
      markLayers.set(m.id, layer);
      if (ui.show[m.status]) layer.addTo(markLayer);
    }
  }
  function restyleMarks() {
    for (const m of marks) {
      const layer = markLayers.get(m.id);
      if (ui.show[m.status]) layer.addTo(markLayer); else markLayer.removeLayer(layer);
      if (m.kind === 'pin') layer.setIcon(pinIcon(m)); else layer.setStyle(markStyle(m));
    }
  }

  /** Re-render everything derived from marks. */
  function refreshMarks() {
    restyleMarks();
    renderMarkPanel();
    renderChurches();
    if (popup?.type === 'mark') {
      const m = markById(popup.id);
      if (m && ui.show[m.status]) popup.layer.setContent(markEditor(m)); else closePopup();
    }
  }

  function renderMarkPanel() {
    const total = s => marks.filter(m => m.status === s && m.kind !== 'pin').reduce((sum, m) => sum + metrics(m).area, 0);
    const dot = s => h('span', { class: `dot${s === 'eliminated' ? ' hatch' : ''}`, vars: { '--c': MARK_STATUSES[s].color } });
    $('mark-summary').replaceChildren(...STATUSES.map(s => h('tr', {},
      h('td', {}, dot(s), MARK_STATUSES[s].label),
      h('td', {}, String(marks.filter(m => m.status === s).length)),
      h('td', {}, fmtHa(total(s))),
      h('td', {}, h('input', { type: 'checkbox', checked: ui.show[s], 'aria-label': t('Show {status} on map', { status: MARK_STATUSES[s].label }), onchange: e => {
        ui.show[s] = e.target.checked;
        save();
        refreshMarks();
        $('mark-summary').rows[STATUSES.indexOf(s)].querySelector('input').focus();
      } })))));

    $('mark-list').replaceChildren(...STATUSES.filter(s => marks.some(m => m.status === s)).map(s => h('div', {},
      h('h2', { class: 'group-title' }, dot(s), MARK_STATUSES[s].label, ' ', h('span', {}, ui.show[s] ? '' : t('(hidden on map)'))),
      marks.filter(m => m.status === s).map(m => {
        const g = metrics(m), on = m.id === selectedMark;
        return h('div', { class: `mark${on ? ' selected' : ''}${ui.show[s] ? '' : ' off'}`, 'data-mark': m.id, vars: { '--c': MARK_STATUSES[s].color } },
          h('button', { class: 'mark-head', 'aria-expanded': String(on), onclick: () => {
            if (on) { selectedMark = null; closePopup(); refreshMarks(); } else openMark(m.id, true);
          } },
          h('span', { class: 'name', 'data-name': m.id }, markName(m) || t('Untitled')),
          h('span', { class: 'figures' }, h('b', {}, m.kind === 'pin' ? t('Pin') : fmtHa(g.area)), h('small', {}, t('{distance} to PY02', { distance: fmtDist(g.center_m) })))),
          on ? markEditor(m) : null);
      }))));
    if (!marks.length) {
      $('mark-list').append(h('p', { class: 'empty' }, t('Nothing marked yet. Pick a status in the map toolbar, then draw a polygon or rectangle over a section of land, or drop a pin on a lot.')));
    }
    $('io-undo').disabled = !deleted.length;
    $('io-clear').disabled = !marks.length;
    $('io-geojson').disabled = !marks.length && !customChurches.length;
    renderKpis();
  }

  /** Name / notes / status / figures. Used in both the popup and the sidebar. */
  function markEditor(m) {
    const g = metrics(m), pin = m.kind === 'pin';
    const text = (field, el) => {
      el.dataset.field = `${m.id}:${field}`;
      el.value = m[field];
      el.addEventListener('input', () => {
        m[field] = el.value;
        // Mirror into the other copy without rebuilding the one being typed in.
        for (const other of document.querySelectorAll(`[data-field="${CSS.escape(el.dataset.field)}"]`)) if (other !== el) other.value = el.value;
        if (field === 'name') for (const n of document.querySelectorAll(`[data-name="${CSS.escape(m.id)}"]`)) n.textContent = markName(m) || t('Untitled');
        save();
      });
      return el;
    };
    const facts = [];
    const fact = (k, v) => facts.push(h('dt', {}, k), h('dd', {}, v));
    if (!pin) {
      fact(t('Area'), h('span', {}, h('b', {}, fmtHa(g.area)), h('br'), t('{acres} ac, {squareMeters} m²', { acres: nf(g.area / 4046.8564224, 2), squareMeters: nf(g.area) })));
      fact(t('Center to PY02'), fmtDist(g.center_m));
      fact(t('Nearest edge to PY02'), g.edge_m === 0 ? t('Road crosses it') : fmtDist(g.edge_m));
      const n = churchesInside(m);
      fact(t('Churches inside'), n.total ? t('{count} ({breakdown})', { count: n.total, breakdown: CATS.map(k => `${CHURCH_STYLES[k].emoji} ${n[k]}`).join('  ') }) : t('None mapped'));
      const near = PLACES.map(locate).filter(p => p && inPolygon(p.lat, p.lon, m.points));
      if (near.length) fact(t('Places inside'), Object.keys(PLACE_STYLES).map(k => [k, near.filter(p => p.category === k).length]).filter(([, c]) => c).map(([k, c]) => `${PLACE_STYLES[k].emoji} ${c}`).join('  '));
    } else {
      fact(t('Distance to PY02'), fmtDist(g.center_m));
    }
    const ex = excluded(m);
    fact(t('Excluded'), ex.share ? h('span', {}, h('b', { class: 'warn' }, pin ? t('Yes') : exclusionText(ex.share)), h('br'), showExclusions(ex.why)) : t('No'));
    fact(pin ? t('Coordinates') : t('Center'), fmtPos(...g.centroid));

    const elevButton = h('button', { class: 'link', onclick: async () => {
      elevButton.disabled = true;
      elevButton.textContent = t('Checking…');
      const at = g.centroid;
      try {
        const v = await fetchElevation(...at);
        const current = markById(m.id);
        // Discard if the mark was deleted or reshaped meanwhile.
        if (!current || metrics(current).centroid !== at) return;
        current.elevation_m = v;
        save();
        refreshMarks();
      } catch (err) {
        elevButton.disabled = false;
        elevButton.textContent = t('Check elevation');
        toast(td(err.message));
      }
    } }, m.elevation_m == null ? t('Check elevation') : t('Refresh'));
    fact(pin ? t('Elevation') : t('Elevation at center'), h('span', {}, m.elevation_m == null ? '' : `${fmtElev(m.elevation_m)} `, elevButton));

    return h('div', { class: 'editor' },
      text('name', h('input', { type: 'text', class: 'title-input', maxLength: 200, placeholder: t('Name'), 'aria-label': t('Name') })),
      h('div', { class: 'statuses', role: 'group', 'aria-label': t('Status') }, STATUSES.map(s => h('button', {
        class: `status-btn${s === 'eliminated' ? ' hatch' : ''}`, 'aria-pressed': String(s === m.status), vars: { '--c': MARK_STATUSES[s].color },
        onclick: () => {
          m.status = s;
          if (!ui.show[s]) ui.show[s] = true; // never make a mark vanish on click
          save();
          refreshMarks();
        },
      }, MARK_STATUSES[s].label))),
      h('dl', { class: 'facts' }, facts),
      text('notes', h('textarea', { rows: 2, placeholder: t('Notes: owner, price, access, contact…'), 'aria-label': t('Notes') })),
      h('div', { class: 'actions' },
        h('button', { onclick: () => startEdit(m.id) }, pin ? t('Move pin') : t('Edit vertices')),
        h('button', { onclick: () => zoomTo(m) }, t('Zoom to')),
        h('button', { class: 'danger', onclick: () => deleteMark(m.id) }, t('Delete')),
        extLink(gmaps(...g.centroid), 'Google Maps')));
  }

  function zoomTo(m) {
    if (smallScreen()) setCollapsed(true);
    if (m.kind === 'pin') map.setView(m.points[0], Math.max(map.getZoom(), 16), { animate: false });
    else map.fitBounds(L.latLngBounds(m.points), { padding: [60, 60], maxZoom: 18, animate: false });
  }

  function openMark(id, fromList, at) {
    if (mode) setMode(null);
    const m = markById(id);
    if (!m) return;
    closePopup();
    selectedMark = id;
    if (ui.tab !== 'marks') setTab('marks');
    refreshMarks();
    if (fromList) {
      // The sidebar already shows the editor, so just bring the land into view.
      if (ui.show[m.status]) zoomTo(m);
    } else {
      openPopup('mark', id, at || metrics(m).centroid, markEditor(m), m.kind === 'pin' ? { offset: [0, -24] } : {});
    }
    document.querySelector(`.mark[data-mark="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  function addMark(kind, points, details = {}) {
    const status = details.status ?? ui.newStatus;
    const autoName = n => (kind === 'pin' ? t('Lot {number}', { number: n }) : t('Section {number}', { number: n }));
    let n = 1;
    while (marks.some(m => m.name === autoName(n))) n++;
    const m = cleanMark({ kind, points, status, name: details.name ?? autoName(n) });
    marks.push(m);
    ui.show[status] = true;
    const layer = makeLayer(m);
    markLayers.set(m.id, layer);
    layer.addTo(markLayer);
    saveNow();
    openMark(m.id);
  }

  function removeMarks(list) {
    deleted.push({ marks: list, churches: [] });
    const ids = new Set(list.map(m => m.id));
    marks = marks.filter(m => !ids.has(m.id));
    for (const id of ids) metricsCache.delete(id);
    if (ids.has(selectedMark)) selectedMark = null;
    closePopup();
    saveNow();
    drawMarks();
    refreshMarks();
  }
  function deleteMark(id) {
    const m = markById(id);
    if (!m) return;
    removeMarks([m]);
    toast(t('Deleted {name}.', { name: markName(m) || t('mark') }), t('Undo'), undoDelete);
  }
  function undoDelete() {
    const entry = deleted.pop();
    if (!entry) return;
    const list = [...entry.marks, ...entry.churches];
    const present = new Set(marks.map(m => m.id));
    marks.push(...entry.marks.filter(m => !present.has(m.id)));
    if (entry.churches.length) setCustomChurches([...customChurches, ...entry.churches.filter(c => !churchById.has(c.id))]);
    saveNow();
    drawMarks();
    refreshMarks();
    toast(list.length === 1
      ? t('Restored {name}.', { name: list[0].name || t('mark') })
      : t('Restored {count} items.', { count: list.length }));
  }

  // -------------------------------------------- modes: draw, pin, elevation, edit
  let mode = null; // { type, handler?, mark?, layer? }

  function setMode(next) {
    const old = mode;
    mode = null;
    if (old?.handler) old.handler.disable();
    if (old?.type === 'edit') stopEdit(old);
    mode = next;
    if (next && !next.keepPopup) closePopup();
    document.body.classList.toggle('crosshair', ['pin', 'elevation', 'church', 'locate'].includes(next?.type));
    for (const b of document.querySelectorAll('[data-tool]')) {
      const on = next?.type === b.dataset.tool;
      b.setAttribute('aria-pressed', String(on));
      b.classList.toggle('tool-on', on);
    }
    $('modebar').hidden = !next;
    if (!next) return;
    const cancel = h('button', { onclick: () => setMode(null) }, next.type === 'elevation' ? t('Done') : t('Cancel'));
    const bar = {
      polygon: [t('Click each corner of the land. Click the first corner again to finish.'), [
        h('button', { onclick: () => mode?.handler.deleteLastVertex() }, t('Undo corner')),
        h('button', { class: 'primary', onclick: () => {
          if (mode?.handler._markers?.length >= 3) mode.handler.completeShape(); else toast(t('A section needs at least 3 corners.'));
        } }, t('Finish')), cancel]],
      rectangle: [t('Press and drag across the land.'), [cancel]],
      pin: [t('Click the map to drop a pin.'), [cancel]],
      church: [t('Click where the church stands. Zoom in first for accuracy.'), [
        h('a', { href: gmapsChurches(), target: '_blank', rel: 'noopener', onclick: e => { e.currentTarget.href = gmapsChurches(); } }, t('Look on Google Maps')), cancel]],
      locate: [t('Click where {name} is.', { name: td(next.item?.name) }), [cancel]],
      elevation: [t('Click anywhere to read the elevation. Nothing is saved.'), [cancel]],
      edit: ['', [h('button', { class: 'primary', onclick: finishEdit }, t('Save changes')), cancel]],
    }[next.type];
    $('mode-text').textContent = bar[0];
    $('mode-actions').replaceChildren(...bar[1]);
    if (next.type === 'edit') updateEditText();
    if (smallScreen()) setCollapsed(true);
  }

  function startTool(tool) {
    if (mode?.type === tool) return setMode(null);
    if (['pin', 'elevation', 'church'].includes(tool)) return setMode({ type: tool });
    const color = MARK_STATUSES[ui.newStatus].color;
    const handler = tool === 'polygon'
      ? new L.Draw.Polygon(map, { allowIntersection: false, showArea: false, showLength: true, shapeOptions: { color, weight: 3 } })
      // showArea must stay off: Leaflet.draw 1.0.4 throws on it for rectangles.
      : new L.Draw.Rectangle(map, { showArea: false, shapeOptions: { color, weight: 3 } });
    setMode({ type: tool, handler });
    handler.enable();
  }

  map.on(L.Draw.Event.CREATED, e => {
    const kind = e.layerType;
    // Leaflet.draw is still finishing this event; clean up after it.
    setTimeout(() => {
      setMode(null);
      addMark(kind, layerPoints(e.layer));
    });
  });
  // Esc inside Leaflet.draw disables its handler; follow it out of the mode.
  map.on(L.Draw.Event.DRAWSTOP, () => setTimeout(() => { if (mode?.handler && !mode.handler.enabled()) setMode(null); }));

  function layerPoints(layer) {
    const pts = layer instanceof L.Marker ? [layer.getLatLng()] : layer.getLatLngs()[0];
    return pts.map(p => [+p.lat.toFixed(7), +p.lng.toFixed(7)]);
  }

  function mapAction(latlng) {
    if (mode?.type === 'pin') {
      setMode(null);
      addMark('pin', [[+latlng.lat.toFixed(7), +latlng.lng.toFixed(7)]]);
    } else if (mode?.type === 'locate') {
      const { done } = mode;
      setMode(null);
      done(latlng);
    } else if (mode?.type === 'church') {
      setMode(null);
      addChurch(latlng);
    } else if (mode?.type === 'elevation') showElevation(latlng);
  }
  map.on('click', e => mapAction(e.latlng));

  async function showElevation({ lat, lng }) {
    const line = h('b', {}, t('Checking elevation…'));
    const copy = h('button', { disabled: true }, t('Copy'));
    const box = h('div', { class: 'popup' }, line, h('div', {}, fmtPos(lat, lng)),
      h('div', {}, t('{distance} from PY02', { distance: fmtDist(nearestRoad(lat, lng).meters) })),
      h('div', { class: 'actions' }, copy, extLink(gmaps(lat, lng), t('Open in Google Maps'))));
    openPopup('elevation', null, [lat, lng], box, { minWidth: 210 });
    try {
      const v = await fetchElevation(lat, lng);
      line.textContent = t('{meters} m above sea level', { meters: nf(v) });
      copy.disabled = false;
      copy.addEventListener('click', () => copyText(`${fmtPos(lat, lng)}, ${nf(v)} m`));
    } catch (err) {
      line.textContent = td(err.message);
    }
  }

  function startEdit(id) {
    const m = markById(id);
    if (!m) return;
    ui.show[m.status] = true;
    setMode(null);
    closePopup();
    restyleMarks();
    const layer = markLayers.get(id);
    if (!map.getBounds().intersects(L.latLngBounds(m.points))) zoomTo(m);
    layer.closeTooltip();
    if (m.kind === 'pin') layer.dragging.enable(); else layer.editing.enable();
    layer.on('edit drag', updateEditText);
    setMode({ type: 'edit', mark: m, layer });
  }
  function startChurchMove(c) {
    setMode(null);
    closePopup();
    const layer = churchMarkers.get(c.id);
    layer.closeTooltip();
    layer.dragging.enable();
    layer.on('drag', updateEditText);
    setMode({ type: 'edit', church: c, layer });
  }
  function updateEditText() {
    if (mode?.type !== 'edit') return;
    if (mode.church) {
      const { lat, lng } = mode.layer.getLatLng();
      $('mode-text').textContent = t('Drag the church. {distance} to PY02', { distance: fmtDist(nearestRoad(lat, lng).meters) });
      return;
    }
    const { mark, layer } = mode, g = measure(mark.kind, layerPoints(layer));
    $('mode-text').textContent = mark.kind === 'pin'
      ? t('Drag the pin. {distance} to PY02', { distance: fmtDist(g.center_m) })
      : t('Drag the handles. {area}, edge {distance} from PY02', { area: fmtHa(g.area), distance: fmtDist(g.edge_m) });
  }
  function stopEdit({ mark, church, layer }) {
    layer.off('edit drag', updateEditText);
    if (church) {
      layer.dragging?.disable();
      layer.setLatLng([church.lat, church.lon]); // reverts a cancelled move
      return;
    }
    if (mark.kind === 'pin') layer.dragging?.disable(); else layer.editing.disable();
    drawMarks(); // redraw from saved points, which also reverts a cancelled edit
  }
  function finishEdit() {
    const { mark, church, layer } = mode;
    if (church) {
      const { lat, lng } = layer.getLatLng();
      const moved = lat !== church.lat || lng !== church.lon;
      if (moved) {
        placeChurch(church, lat, lng);
        church.elevation_m = null; // belonged to the old position
        saveNow();
      }
      setMode(null);
      refreshMarks();
      openChurch(church.id);
      if (moved) loadChurchElevation(church);
      return;
    }
    const points = layerPoints(layer);
    if (JSON.stringify(points) !== JSON.stringify(mark.points)) {
      mark.points = points;
      mark.elevation_m = null; // belonged to the old position
      metricsCache.delete(mark.id);
      saveNow();
    }
    setMode(null);
    openMark(mark.id);
  }

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && mode && !mode.handler && !$('dialog').open) setMode(null);
  });

  // ----------------------------------------------------------- import / export
  const stamp = () => new Date().toISOString().slice(0, 10);

  function exportJson() {
    download(`campo9-land-marks-${stamp()}.json`, JSON.stringify({
      app: 'campo9-land-map', version: 1, exported_at: new Date().toISOString(), marks, overrides, churches: customChurches, exclusions, placed, filters,
    }, null, 2), 'application/json');
  }

  function exportGeoJson() {
    const features = marks.map(m => {
      const g = metrics(m), s = MARK_STATUSES[m.status];
      const ring = m.points.map(([lat, lng]) => [lng, lat]);
      // RFC 7946: outer rings run counter-clockwise and repeat the first point.
      const twice = ring.reduce((sum, [x1, y1], i) => { const [x2, y2] = ring[(i + 1) % ring.length]; return sum + (x2 - x1) * (y2 + y1); }, 0);
      if (twice > 0) ring.reverse();
      const section = m.kind === 'pin' ? {} : {
        area_ha: +(g.area / 1e4).toFixed(4), area_acres: +(g.area / 4046.8564224).toFixed(4), area_m2: Math.round(g.area),
        edge_to_py02_m: Math.round(g.edge_m), churches_inside: churchesInside(m).total,
        stroke: s.color, 'stroke-width': 2, fill: s.color, 'fill-opacity': 0.3,
      };
      return {
        type: 'Feature', id: m.id,
        properties: {
          name: m.name, description: m.notes, status: m.status, kind: m.kind, center_to_py02_m: Math.round(g.center_m),
          excluded_pct: Math.round(excluded(m).share), excluded_by: excluded(m).why.join(', '),
          elevation_m: m.elevation_m, ...section, ...(m.kind === 'pin' ? { 'marker-color': s.color } : {}),
        },
        geometry: m.kind === 'pin' ? { type: 'Point', coordinates: ring[0] } : { type: 'Polygon', coordinates: [[...ring, ring[0]]] },
      };
    });
    for (const c of customChurches) {
      features.push({
        type: 'Feature', id: c.id,
        properties: {
          name: c.name, description: c.notes, kind: 'church', category: c.category, denomination: c.denomination, address: c.address,
          center_to_py02_m: c.distance_py02_m, elevation_m: c.elevation_m, 'marker-color': CHURCH_STYLES[c.category].color,
        },
        geometry: { type: 'Point', coordinates: [c.lon, c.lat] },
      });
    }
    download(`campo9-land-marks-${stamp()}.geojson`, JSON.stringify({ type: 'FeatureCollection', features }, null, 2), 'application/geo+json');
  }

  async function importJson(file) {
    let incoming, bad;
    try {
      const data = JSON.parse(await file.text());
      if (!isObj(data) || !Array.isArray(data.marks)) throw new Error();
      const cleaned = data.marks.map(cleanMark);
      const placed = (Array.isArray(data.churches) ? data.churches : []).map(cleanChurch);
      bad = [...cleaned, ...placed].filter(x => !x).length;
      incoming = {
        churches: [...new Map(placed.filter(Boolean).map(c => [c.id, c])).values()], marks: [...new Map(cleaned.filter(Boolean).map(m => [m.id, m])).values()], overrides: cleanOverrides(data.overrides), filters: data.filters, exclusions: data.exclusions, placed: cleanPlaced(data.placed),
      };
    } catch {
      return toast(t('That file is not a backup from this map. Choose a file made with Export JSON.'));
    }
    const n = incoming.marks.length, k = incoming.churches.length, o = Object.keys(incoming.overrides).length;
    const choice = await ask(t('Import backup'),
      t('{file} has {marks} marks, {churches} added churches and {corrections} category corrections. Merge adds them to what you have, and the file wins where both have the same item. Replace first removes your current {currentMarks} marks, {currentChurches} added churches and all corrections.', {
        file: file.name, marks: n, churches: k, corrections: o, currentMarks: marks.length, currentChurches: customChurches.length,
      }),
      [[null, t('Cancel')], ['replace', t('Replace'), 'danger'], ['merge', t('Merge'), 'primary']]);
    if (!choice) return;
    setMode(null);
    closePopup();
    selectedMark = null;
    if (choice === 'replace') {
      if (marks.length || customChurches.length) deleted.push({ marks, churches: customChurches });
      setCustomChurches(incoming.churches);
      marks = incoming.marks;
      overrides = incoming.overrides;
      placed = incoming.placed;
      if (isObj(incoming.filters)) filters = fill(defaultFilters(), incoming.filters);
      if (isObj(incoming.exclusions)) { exclusions = fill(defaultExclusions(), incoming.exclusions); drawExclusions(); syncExclusions(); }
    } else {
      marks = [...new Map([...marks, ...incoming.marks].map(m => [m.id, m])).values()];
      overrides = { ...overrides, ...incoming.overrides };
      placed = { ...placed, ...incoming.placed };
      setCustomChurches([...new Map([...customChurches, ...incoming.churches].map(c => [c.id, c])).values()]);
    }
    metricsCache.clear();
    saveNow();
    for (const c of churches) churchMarkers.get(c.id).setIcon(churchIcon(c));
    syncFilterInputs();
    renderPlaces();
    drawMarks();
    refreshMarks();
    toast(bad
      ? t('Imported {marks} marks and {churches} churches. Skipped {bad} unreadable.', { marks: n, churches: k, bad })
      : t('Imported {marks} marks and {churches} churches.', { marks: n, churches: k }));
  }

  async function clearAll() {
    const ok = await ask(t('Clear all marks?'), t('This removes all {count} sections and pins. Churches you added stay. You can undo it until you close or reload the page.', { count: marks.length }),
      [[null, t('Cancel')], [true, t('Clear all marks'), 'danger']]);
    if (!ok) return;
    setMode(null);
    removeMarks(marks);
    toast(t('All marks cleared.'), t('Undo'), undoDelete);
  }

  // ------------------------------------------------------------------ sidebar
  function renderKpis() {
    const elev = visibleChurches.map(c => c.elevation_m).filter(v => v != null);
    const area = s => marks.filter(m => m.status === s && m.kind !== 'pin').reduce((sum, m) => sum + metrics(m).area, 0);
    const kpi = (label, value, note) => h('div', {}, h('dt', {}, label), h('dd', {}, value, note ? h('small', {}, note) : null));
    $('kpis').replaceChildren(
      kpi(t('Visible churches'), String(visibleChurches.length),
        CATS.map(k => `${CHURCH_STYLES[k].emoji} ${visibleChurches.filter(c => categoryOf(c) === k).length}`).join('   ')),
      kpi(t('Church elevation'), elev.length ? `${nf(Math.min(...elev))}–${nf(Math.max(...elev))} m` : t('n/a'),
        elev.length ? t('average {meters} m', { meters: nf(elev.reduce((a, b) => a + b, 0) / elev.length) }) : ' '),
      kpi(t('Ideal land'), fmtHa(area('ideal'))),
      kpi(t('Eliminated land'), fmtHa(area('eliminated'))));
  }

  function setTab(tab) {
    ui.tab = ['marks', 'land', 'exclusions', 'places'].includes(tab) ? tab : 'churches';
    for (const b of document.querySelectorAll('[data-tab]')) {
      const on = b.dataset.tab === ui.tab;
      b.setAttribute('aria-selected', String(on));
      $(`panel-${b.dataset.tab}`).hidden = !on;
    }
    save();
  }

  function setCollapsed(on) {
    ui.collapsed = on;
    $('app').classList.toggle('collapsed', on);
    $('collapse').textContent = on ? '›' : '‹';
    $('collapse').title = on ? t('Show sidebar') : t('Hide sidebar');
    $('collapse').setAttribute('aria-expanded', String(!on));
    $('collapse').setAttribute('aria-label', $('collapse').title);
    map.invalidateSize({ animate: false });
    save();
  }

  function exclusionsChanged() {
    save();
    for (const g of metricsCache.values()) g.excluded = null;
    drawExclusions();
    syncExclusions();
    refreshMarks();
    if (popup?.type === 'church') popup.layer.setContent(churchPopup(churchById.get(popup.id)));
  }
  function syncExclusions() {
    for (const input of document.querySelectorAll('[data-ex]')) {
      const [group, key] = input.dataset.ex.split(':');
      input.checked = exclusions[group][key];
      input.closest('label').classList.toggle('off', !input.checked);
    }
  }
  function buildExclusions() {
    const box = (group, key, ...label) => h('label', {}, h('input', { type: 'checkbox', 'data-ex': `${group}:${key}`, onchange: e => {
      exclusions[group][key] = e.target.checked;
      exclusionsChanged();
    } }), ...label);
    $('ex-rules').append(...Object.entries(RULES).map(([k, r]) => box('rules', k, RULE_DISPLAY[k])));
    const siteLink = (url, text, name) => {
      const label = td(text);
      const a = extLink(url, `${label} ↗`);
      a.setAttribute('aria-label', t('{name} {text}, opens the developer\'s page', { name: td(name), text: label }));
      return a;
    };
    const row = d => h('li', {},
      box(d.group, d.id, td(d.name), d.listed ? h('span', { class: 'n' }, t('{count} lots', { count: d.listed })) : null),
      ...(d.links ?? (d.url ? [['Site', d.url]] : [])).map(([text, url]) => siteLink(url, text, d.name)),
      h('button', { class: 'link', 'aria-label': t('Show {name} on the map', { name: td(d.name) }), onclick: () => {
        if (smallScreen()) setCollapsed(true);
        map.fitBounds([[d.box[0], d.box[1]], [d.box[2], d.box[3]]], { padding: [60, 60], maxZoom: 17, animate: false });
      } }, t('Show')));
    for (const [p, list] of [['mt', MITIERRA], ['ot', OTHERS]]) {
      $(`ex-${p}`).append(...list.map(row));
      const setAll = on => { for (const d of list) exclusions[d.group][d.id] = on; exclusionsChanged(); };
      $(`${p}-all`).addEventListener('click', () => setAll(true));
      $(`${p}-none`).addEventListener('click', () => setAll(false));
    }
    $('ot-note').textContent = OTHERS.length ? t('Most outlines were traced from satellite images, so the edges are approximate. Correct them in loteamientos.js.') : t('loteamientos.js is missing or empty.');
    const missing = window.LOTEAMIENTOS_UNLOCATED ?? [];
    $('ot-missing').hidden = !missing.length;
    $('ex-missing').append(...missing.map(d => h('li', {}, h('span', { class: 'grow' }, td(d.name)), siteLink(d.url, 'Site', d.name))));
    $('mt-note').textContent = MITIERRA.length ? t('Lot outlines copied from Mi Tierra\'s public map on {date}.', { date: window.MITIERRA.copied }) : t('mitierra.js is missing, so no lots are excluded.');
    if (MITIERRA.length) $('mt-note').append(' ', extLink('https://lotes.mitierra.com.py/mapa', t('Open their map ↗')));
    syncExclusions();
  }

  const PRESETS = [[null, t('All')], [1, '≤1 km'], [3, '≤3 km'], [5, '≤5 km'], [10, '≤10 km']];
  function syncDistance() {
    $('f-dist').value = filters.maxKm ?? SLIDER_MAX;
    $('f-dist-out').textContent = filters.maxKm == null ? t('Any distance') : t('up to {distance} km', { distance: filters.maxKm });
    [...$('f-presets').children].forEach((b, i) => b.setAttribute('aria-pressed', String(PRESETS[i][0] === filters.maxKm)));
  }
  function syncFilterInputs() {
    $('f-search').value = filters.search;
    $('f-emin').value = filters.emin ?? '';
    $('f-emax').value = filters.emax ?? '';
    if (!own(SORTS, filters.sort)) filters.sort = 'distance';
    $('f-sort').value = filters.sort;
    $('f-hide-elim').checked = filters.hideElim;
    syncDistance();
  }

  function init() {
    const meta = DATA.meta, firstVisit = !view;
    $('subtitle').textContent = 'Dr. J. E. Estigarribia, Caaguazú, Paraguay';

    // Layer panel
    $('base-list').append(...Object.entries(BASES).map(([key, [label]]) => h('label', {},
      h('input', { type: 'radio', name: 'base', checked: ui.base === key, onchange: () => { ui.base = key; applyLayers(); save(); } }), td(label))));
    const overlay = (key, label, opts = {}) => h('label', { class: opts.disabled ? 'disabled' : '', title: opts.title }, h('input', {
      type: 'checkbox', id: `ov-${key}`, checked: ui[key] && !opts.disabled, disabled: opts.disabled,
      onchange: e => { ui[key] = e.target.checked; if (key === 'churches' && !ui.churches && popup?.type === 'church') closePopup(); if (key === 'openLand' && !ui.openLand && popup?.type === 'land') closePopup(); applyLayers(); save(); },
    }), label, opts.count ? h('span', { class: 'n', id: `ov-n-${key}` }) : null);
    $('overlay-list').append(
      overlay('labels', t('Labels')),
      overlay('road', t('Ruta PY02')),
      overlay('openLand', t('Open land'), { count: true, title: t('Set the minimum size in the Open land tab') }),
      overlay('exclusion', t('Excluded areas'), { title: t('Choose what is excluded in the Exclusions tab') }),
      overlay('boundary', meta.has_boundary ? t('District boundary') : t('Boundary (not in OSM)'),
        { disabled: !meta.has_boundary, title: meta.has_boundary ? null : t('OpenStreetMap has no polygon for this district') }),
      overlay('churches', t('Show churches')),
      ...CATS.map(k => h('label', { class: 'sub' },
        h('input', { type: 'checkbox', id: `ov-${k}`, onchange: e => setCategory(k, e.target.checked) }),
        `${CHURCH_STYLES[k].emoji} ${CHURCH_STYLES[k].label}`, h('span', { class: 'n', id: `ov-n-${k}` }))),
      ...Object.entries(PLACE_STYLES).map(([k, s]) => h('label', {},
        h('input', { type: 'checkbox', id: `pl-${k}`, onchange: e => setPlaces(k, e.target.checked) }),
        `${s.emoji} ${s.label}`, h('span', { class: 'n', id: `pl-n-${k}` }))),
      overlay('pills', t('Compact labels'), { title: t('Elevation and distance under each church, from zoom {zoom}', { zoom: COMPACT_LABEL_ZOOM }) }));
    $('layers').open = ui.layersOpen;
    $('layers').addEventListener('toggle', () => { ui.layersOpen = $('layers').open; save(); });

    // Toolbar
    $('new-status').append(...STATUSES.map(s => h('option', { value: s }, MARK_STATUSES[s].label)));
    $('new-status').value = ui.newStatus;
    $('new-status').addEventListener('change', e => {
      ui.newStatus = e.target.value;
      save();
      if (mode?.handler) { const tool = mode.type; setMode(null); startTool(tool); } // redraw in the new color
    });
    for (const b of document.querySelectorAll('[data-tool]')) b.addEventListener('click', () => startTool(b.dataset.tool));
    for (const id of ['tools', 'modebar', 'layers', 'toast', 'collapse']) {
      L.DomEvent.disableClickPropagation($(id));
      L.DomEvent.disableScrollPropagation($(id));
    }

    // Tabs, collapse
    for (const b of document.querySelectorAll('[data-tab]')) b.addEventListener('click', () => setTab(b.dataset.tab));
    $('collapse').addEventListener('click', () => setCollapsed(!ui.collapsed));

    // Church filters
    const onFilter = () => { save(); renderChurches(); };
    $('f-dist').max = SLIDER_MAX;
    $('f-presets').append(...PRESETS.map(([km, label]) => h('button', { onclick: () => { filters.maxKm = km; syncDistance(); onFilter(); } }, label)));
    $('f-search').addEventListener('input', e => { filters.search = e.target.value; onFilter(); });
    $('f-dist').addEventListener('input', e => { const v = +e.target.value; filters.maxKm = v >= SLIDER_MAX ? null : v; syncDistance(); onFilter(); });
    for (const key of ['emin', 'emax']) $(`f-${key}`).addEventListener('input', e => { filters[key] = e.target.value === '' ? null : numOrNull(+e.target.value); onFilter(); });
    $('f-sort').addEventListener('change', e => { filters.sort = e.target.value; onFilter(); });
    $('f-hide-elim').addEventListener('change', e => { filters.hideElim = e.target.checked; onFilter(); });
    $('f-reset').addEventListener('click', () => { filters = defaultFilters(); syncFilterInputs(); onFilter(); });

    // Land marks
    $('f-focus').checked = ui.focus;
    $('f-focus').addEventListener('change', e => { ui.focus = e.target.checked; save(); restyleMarks(); });
    $('io-export').addEventListener('click', exportJson);
    $('io-geojson').addEventListener('click', exportGeoJson);
    $('io-import').addEventListener('click', () => $('io-file').click());
    $('io-file').addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; if (f) importJson(f); });
    $('io-undo').addEventListener('click', undoDelete);
    $('io-clear').addEventListener('click', clearAll);

    // Bottom bar
    let frame = 0, last = null;
    map.on('mousemove', e => {
      last = e.latlng;
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        $('ro-pos').textContent = fmtPos(last.lat, last.lng);
        $('ro-dist').textContent = fmtDist(nearestRoad(last.lat, last.lng).meters);
        const why = excludedBy(last.lat, last.lng);
        $('ro-ex').textContent = $('ro-ex').title = why.length ? t('Excluded: {reasons}', { reasons: showExclusions(why) }) : '';
      });
    });
    const road = meta.py02_elevation;
    const creditTemplate = t('Data from {date}, refresh with {command}. ', {
      date: new Date(meta.fetched_at).toLocaleDateString(I18N.dateLocale, { day: 'numeric', month: 'short', year: 'numeric' }),
    });
    const creditParts = creditTemplate.split('{command}');
    $('credit').append(
      h('span', { class: 'long' }, road ? t('PY02 elevation {min}–{max} m. ', { min: nf(road.min), max: nf(road.max) }) : '',
        creditParts[0], h('code', {}, 'python fetch_data.py'), creditParts[1]),
      HOSTED.credit ?? t('© OpenStreetMap contributors, Open-Meteo, Esri'));

    $('gmaps-churches').addEventListener('click', e => { e.currentTarget.href = gmapsChurches(); });
    map.on('zoomend', applyPills);
    map.on('moveend', () => { const c = map.getCenter(); view = { lat: c.lat, lng: c.lng, zoom: map.getZoom() }; save(); });

    renderUnlocated();
    renderPlaces();
    buildExclusions();
    buildLand();
    drawExclusions();
    syncFilterInputs();
    setTab(ui.tab);
    setCollapsed(ui.collapsed);
    applyLayers();
    drawMarks();
    refreshMarks();
    // First visit: frame the whole screened area rather than just the town.
    if (firstVisit) map.fitBounds([[S, W], [N, E]], { animate: false });
  }

  init();
  HOSTED.ready?.(map);
  HOSTED.sync?.start({
    saved: stored.sync,
    // The marks every device adds by itself, as they came.
    given: window.ADDED_MARKS && { flag: `batch:${ADDED_MARKS.id}`, items: ADDED_MARKS.marks.map(m => [`mark:${m.id}`, cleanMark(m)]) },
    items: () => sharedItems({ marks, overrides, churches: customChurches, exclusions, placed, batches }),
    // What the page came with. A device that has never synced starts from this.
    original: () => {
      const s = HOSTED.saved ?? {};
      return sharedItems({
        marks: (s.marks ?? []).map(cleanMark).filter(Boolean), churches: (s.churches ?? []).map(cleanChurch).filter(Boolean),
        overrides: cleanOverrides(s.overrides), placed: cleanPlaced(s.placed), exclusions: fill(defaultExclusions(), s.exclusions),
      });
    },
    apply: applyShared,
    write: writeState,
    // Do not redraw under someone who is drawing or typing.
    busy: () => !!mode || $('dialog').open || !!document.activeElement?.closest('.editor input, .editor textarea, .popup input, .popup textarea, .popup select'),
  });
})();
