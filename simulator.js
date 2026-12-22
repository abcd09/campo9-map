// Church size simulator: from a lot's width and depth, works out the largest church
// that fits with its parking, sizes every room to match and draws it to scale.
// The figures are planning rules of thumb, not building rules. Adjust them here.
'use strict';
(() => {
  const { t } = window.I18N;
  const RULES = {
    seat: 0.933,      // m² of main salon per person, aisles included
    platform: 0.133,  // m² of platform per person, at least 12 and at most 120
    salonShare: 0.5,  // the main salon is never less than this share of the whole building
    foyer: 0.2, kitchen: 0.06, nursery: 0.05, offices: 0.05, bathrooms: 0.1, storage: 0.07,
    peoplePerRoom: 100, roomSize: 20, // one 20 m² meeting room per 100 people
    walls: 1.15,      // walls and corridors add 15%
    peoplePerMotorcycle: 6, motorcyclesPerStall: 5,
    stallWidth: 2.5, stallDepth: 5, lane: 6,
    edge: 1,          // strip between parking and the lot line
    buildingEdge: 2,  // strip between the building and the lot line
    gap: 1.5,         // path between building and parking
    longest: 2.2,     // the building is at most this many times longer than wide
  };
  const SPACES = [
    ['salon', t('Main salon'), '#9278ff'], ['foyer', t('Entrance hall'), '#c79bff'], ['kitchen', t('Kitchen'), '#ff6b6b'],
    ['rooms', t('Meeting rooms'), '#2ec4b6'], ['nursery', t('Nursery'), '#ff8fc7'], ['offices', t('Offices'), '#5aa9e6'], ['bathrooms', t('Bathrooms'), '#4cc9f0'], ['storage', t('Storage and sound'), '#a3b18a'],
  ];

  /** Net floor areas for a number of people, in m². */
  function program(n) {
    const r = RULES, platform = Math.min(120, Math.max(12, n * r.platform)), rooms = Math.max(1, Math.round(n / r.peoplePerRoom));
    const salon = n * r.seat + platform;
    const rest = {
      foyer: Math.max(6, n * r.foyer), kitchen: Math.max(6, n * r.kitchen), rooms: rooms * Math.min(r.roomSize, Math.max(9, n * .2)),
      nursery: n < 60 ? 0 : Math.max(6, n * r.nursery), offices: Math.max(6, n * r.offices), bathrooms: Math.max(5, n * r.bathrooms), storage: Math.max(3, n * r.storage),
    };
    // Shrink the other rooms if they would take the salon below its share.
    const sum = Object.values(rest).reduce((a, b) => a + b, 0), most = salon / r.salonShare / r.walls - salon, k = Math.min(1, most / sum);
    for (const key of Object.keys(rest)) rest[key] *= k;
    const net = salon + sum * k;
    return { area: { salon, ...rest }, platform, rooms, net, building: net * r.walls };
  }

  /** Split a length into parking aisles: a lane with a row of stalls on one or both sides. */
  function aislesOver(len, laneFirst) {
    const { stallDepth: s, lane: l } = RULES, out = [];
    let at = 0;
    if (laneFirst && len >= l + s) { out.push({ lane: 0, rows: [l] }); at = l + s; }
    for (; at + 2 * s + l <= len + 1e-9; at += 2 * s + l) out.push({ lane: at + s, rows: [at, at + s + l] });
    if (at + s + l <= len + 1e-9) out.push({ lane: at + s, rows: [at] });
    return out;
  }

  /**
   * Park around a building standing in the back left corner. The street is at y = D.
   * streetward: lanes run from the street inwards. Otherwise they run along the
   * street and meet a lane on the right that leads out.
   * Returns the cheapest set of aisles with enough stalls, or null.
   */
  function park(W, D, bw, bd, want, streetward, laneFirst, cross, aisles) {
    const { stallWidth: sw, stallDepth: s, lane: l, edge: e, buildingEdge: be, gap } = RULES;
    const across = (streetward ? W : D) - 2 * e, side = (streetward ? bw : bd) + be + gap, far = (streetward ? bd : bw) + be + gap;
    const near = (streetward ? D : W) - e - (streetward && !cross ? 0 : l);
    const start = at => at + e < side - 1e-9 ? far : e; // where the building stops blocking
    const all = [];
    let spaces = 0, top = 0, next = 0;
    for (const a of aisles ?? aislesOver(across, laneFirst)) {
      const from = start(a.lane), counts = [];
      let cells = 0;
      for (const r of a.rows) {
        const count = Math.max(0, Math.floor((near - Math.max(from, start(r)) + 1e-9) / sw));
        counts.push(count);
        cells += count;
      }
      if (cells <= 1) continue;
      const holds = cells - 1; // one stall per aisle stays empty for turning
      all.push({ lane: a.lane, rows: a.rows, counts, holds });
      spaces += holds;
      if (holds > top) { next = top; top = holds; } else if (holds > next) next = holds;
    }
    if ((streetward && !cross ? top + next : spaces) < want) return null;
    all.sort((a, b) => b.holds - a.holds || (streetward ? 0 : b.lane - a.lane));
    const used = [];
    let left = want, paved = want * sw * s;
    for (const a of all) {
      if (left <= 0) break;
      if (streetward && !cross && used.length === 2) break; // at most two ways out to the street
      const take = Math.min(left, a.holds), cells = take + 1, low = a.counts.length > 1 ? Math.min(...a.counts) : 0;
      const deep = cells <= 2 * low ? Math.ceil(cells / 2) : cells - low;
      used.push({ ...a, take, deep });
      left -= take;
      paved += sw * s + deep * sw * l;
    }
    if (left > 0) return null;
    const lanes = used.map(a => a.lane + e), first = Math.min(...lanes), last = Math.max(...lanes);
    if (!streetward) paved += (D - first) * l;
    else if (cross) paved += (last + l - first) * l + e * l;
    else paved += used.length * e * l;
    return { used, near, paved, first, last, streetward, cross };
  }

  /** Turn a parking plan into boxes to draw. */
  function boxes(k, D) {
    const { stallWidth: sw, stallDepth: s, lane: l, edge: e } = RULES, stalls = [], lanes = [];
    const put = (a, y, w, h) => k.streetward ? [a + e, y, w, h] : [y, a + e, h, w];
    for (const a of k.used) {
      const cells = a.rows.flatMap((r, i) => Array.from({ length: a.counts[i] }, (_, n) => [n, r])).sort((x, y) => x[0] - y[0]);
      cells.slice(0, a.take).forEach(([n, r]) => stalls.push(put(r, k.near - (n + 1) * sw, s, sw)));
      const [n, r] = cells[a.take];
      lanes.push(put(r, k.near - (n + 1) * sw, s, sw), put(a.lane, k.near - a.deep * sw, l, a.deep * sw + (k.streetward && !k.cross ? e : 0)));
    }
    if (!k.streetward) lanes.push([k.near, k.first, l, D - k.first]);
    else if (k.cross) lanes.push([k.first, k.near, k.last + l - k.first, l], [k.last, k.near + l, l, e]);
    return { stalls, lanes };
  }

  function parkingAisles(W, D) {
    const out = {};
    for (const streetward of [false, true]) for (const laneFirst of [false, true]) out[`${streetward}${laneFirst}`] = aislesOver((streetward ? W : D) - 2 * RULES.edge, laneFirst);
    return out;
  }

  /** Lay out a church for this many people; null if it does not fit. With `best`, the plan that leaves most ground free. */
  function layout(people, lot, best = true, aisleSets = parkingAisles(lot.width, lot.depth)) {
    const { width: W, depth: D } = lot, r = RULES, p = program(people);
    const cars = Math.ceil(people / lot.perCar), motorcycles = Math.round(people / r.peoplePerMotorcycle), motoStalls = Math.ceil(motorcycles / r.motorcyclesPerStall);
    const iw = W - 2 * r.buildingEdge, id = D - 2 * r.buildingEdge, most = W * D * (1 - lot.free / 100) - p.building;
    if (most <= 0) return null;
    const low = Math.max(4, Math.sqrt(p.building / r.longest), p.building / id), high = Math.min(iw, Math.sqrt(p.building * r.longest), p.building / 4);
    const step = Math.max(.25, (high - low) / 80);
    let found = null;
    for (let bw = low; bw <= high + 1e-9; bw += step) {
      const bd = p.building / bw;
      for (const [streetward, cross] of [[true, false], [true, true], [false, false]]) for (const laneFirst of [false, true]) {
        const k = park(W, D, bw, bd, cars + motoStalls, streetward, laneFirst, cross, aisleSets[`${streetward}${laneFirst}`]);
        if (!k || k.paved > most || (found && k.paved >= found.k.paved)) continue;
        found = { k, bw, bd };
        if (!best) return found;
      }
    }
    if (!found) return null;
    const { k, bw, bd } = found, b = [r.buildingEdge, r.buildingEdge, bw, bd], drawn = boxes(k, D);
    // Motorcycles take the stalls nearest the building.
    const away = ([x, y, w, h]) => Math.hypot(Math.max(0, x + w / 2 - b[0] - bw), Math.max(0, y + h / 2 - b[1] - bd));
    const stalls = drawn.stalls.map(box => ({ box, d: away(box) })).sort((x, y) => x.d - y.d).map(({ box }, i) => ({ box, moto: i < motoStalls }));
    return { people, ...p, cars, motorcycles, buildingBox: b, spaces: roomsIn(b, p), stalls, lanes: drawn.lanes, paved: k.paved, free: W * D - p.building - k.paved, lotArea: W * D };
  }

  /** Divide the building into rooms: groups along its long side, stacked across it. */
  function roomsIn([x, y, w, d], p) {
    const groups = [['salon'], ['bathrooms', 'nursery', 'foyer'], ['storage', 'kitchen', 'offices', 'rooms']].map(g => g.filter(k => p.area[k] > 0));
    const wide = w >= d, long = wide ? w : d, across = wide ? d : w, out = [];
    let at = 0;
    for (const g of groups) {
      const sum = g.reduce((s, k) => s + p.area[k], 0), len = long * sum / p.net;
      let off = 0;
      for (const key of g) {
        const size = across * p.area[key] / sum;
        out.push({ key, box: wide ? [x + at, y + off, len, size] : [x + off, y + at, size, len] });
        off += size;
      }
      at += len;
    }
    return out;
  }

  /** The largest church that fits the lot, or null. */
  function largest(lot) {
    const aisleSets = parkingAisles(lot.width, lot.depth), fits = n => layout(n, lot, false, aisleSets);
    let low = 10, high = Math.min(20000, Math.max(11, Math.floor(lot.width * lot.depth)));
    if (!fits(low)) return null;
    while (high - low > 1) { const mid = (low + high) >> 1; if (fits(mid)) low = mid; else high = mid; }
    // Rows come in whole stalls, so a slightly larger church can fit where a smaller one just failed.
    const top = Math.min(20000, low + Math.min(25, Math.max(12, Math.round(low * .02))));
    for (let n = top; n > low; n--) if (fits(n)) { low = n; break; }
    return layout(low, lot, true, aisleSets);
  }
  window.CHURCH_SIZE = { RULES, program, layout, largest };

  // ---------------------------------------------------------------------- page
  const KEY = 'campo9-church-size.v2', $ = id => document.getElementById(id);
  const DEFAULTS = { width: 100, depth: 120, goal: 600, perCar: 3, free: 10 };
  const LIMITS = { width: [5, 1000], depth: [5, 1000], goal: [10, 20000], perCar: [1, 10], free: [0, 60] };
  const nf = (v, d = 0) => v.toLocaleString(window.I18N.locale, { maximumFractionDigits: d });
  const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) if (k in e && k !== 'style') e[k] = v; else e.setAttribute(k, v); e.append(...kids); return e; };
  const svg = (tag, attrs = {}, text) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text != null) e.textContent = text; return e; };

  let lot = { ...DEFAULTS };
  try {
    const s = JSON.parse(localStorage.getItem(KEY));
    for (const k of Object.keys(DEFAULTS)) if (typeof s?.[k] === typeof DEFAULTS[k] && valid(k, s[k])) lot[k] = s[k];
  } catch { /* start with the defaults */ }
  function valid(k, v) { return Number.isFinite(v) && v >= LIMITS[k][0] && v <= LIMITS[k][1] && (k !== 'goal' || Number.isInteger(v)); }

  function drawPlan(plan) {
    const { width: W, depth: D } = lot, unit = Math.max(W / 440, D / 460), fs = 12 * unit, pad = 22 * unit;
    const root = svg('svg', { viewBox: `${-pad} ${-pad} ${W + 2 * pad} ${D + 2.4 * pad}`, role: 'img', 'aria-label': plan ? t('Plan of the lot with a church for {people} people', { people: plan.people }) : t('Empty lot') });
    const box = ([x, y, w, h], attrs) => root.append(svg('rect', { x, y, width: w, height: h, ...attrs }));
    const text = (x, y, label, attrs = {}) => root.append(svg('text', { x, y, 'font-size': fs, 'text-anchor': 'middle', 'dominant-baseline': 'central', ...attrs }, label));
    box([0, 0, W, D], { fill: '#2f5d3a', stroke: '#cfe8d3', 'stroke-width': unit * 1.5 });
    if (plan) {
      const [bx, by, bw, bd] = plan.buildingBox;
      for (const l of plan.lanes) box(l, { fill: '#59666b', stroke: '#59666b', 'stroke-width': unit * .5 });
      // One path per stall kind keeps large plans out of thousands of DOM nodes.
      for (const moto of [true, false]) {
        const d = plan.stalls.filter(s => s.moto === moto).map(({ box: [x, y, w, h] }) => `M${x} ${y}h${w}v${h}h${-w}z`).join('');
        if (d) root.append(svg('path', { d, fill: moto ? '#e0a84f' : '#8b999e', stroke: '#dfe6e8', 'stroke-width': unit * .5 }));
      }
      for (const s of plan.spaces) {
        const [, name, color] = SPACES.find(x => x[0] === s.key), [x, y, w, h] = s.box, i = SPACES.findIndex(x => x[0] === s.key) + 1;
        box(s.box, { fill: color, stroke: '#101618', 'stroke-width': unit });
        if (name.length * fs * .56 < w && h > fs * 1.3) text(x + w / 2, y + h / 2, name, { class: 'on' });
        else if (Math.min(w, h) > fs * .95) text(x + w / 2, y + h / 2, i, { class: 'on' });
      }
      box([bx, by, bw, bd], { fill: 'none', stroke: '#fff', 'stroke-width': unit * 1.5 });
    }
    text(W / 2, -pad * .5, `${nf(W, 1)} m`);
    text(-pad * .5, D / 2, `${nf(D, 1)} m`, { transform: `rotate(-90 ${-pad * .5} ${D / 2})` });
    text(W / 2, D + pad * .7, t('Street'));
    $('sim-plan').replaceChildren(root);
  }

  let frame = false, saveTimer = 0, saveDirty = false;
  function saveNow() {
    if (!saveDirty) return;
    clearTimeout(saveTimer);
    saveTimer = 0;
    saveDirty = false;
    try { localStorage.setItem(KEY, JSON.stringify(lot)); } catch { /* not kept */ }
  }
  function saveSoon() {
    saveDirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 300);
  }
  function update() {
    saveSoon();
    render();
  }
  function updateSoon() {
    saveSoon();
    if (frame) return;
    frame = true;
    requestAnimationFrame(() => { frame = false; render(); });
  }
  window.addEventListener('pagehide', saveNow);
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });

  function render() {
    const plan = largest(lot), ha = lot.width * lot.depth / 1e4;
    const answer = $('sim-answer'), rows = $('sim-rows');
    $('sim-free-out').textContent = `${lot.free}%`;
    for (const b of $('sim-presets').children) b.setAttribute('aria-pressed', String(b.dataset.w === String(lot.width) && b.dataset.d === String(lot.depth)));
    drawPlan(plan);
    if (!plan) {
      answer.replaceChildren(el('b', {}, t('Too small')), el('span', {}, t('{area} m² cannot hold even a 10-person church with parking under these settings.', { area: nf(lot.width * lot.depth) })));
      rows.replaceChildren();
      $('sim-table').hidden = true;
      return;
    }
    $('sim-table').hidden = false;
    const goal = plan.people >= lot.goal ? t('Your goal of {goal} fits.', { goal: nf(lot.goal) }) : t('That is {short} short of your goal of {goal}.', { short: nf(lot.goal - plan.people), goal: nf(lot.goal) });
    answer.replaceChildren(el('b', { className: plan.people >= lot.goal ? 'good' : 'short' }, t('Up to {people} people', { people: nf(plan.people) })), el('span', {}, t('on {area} m² ({hectares} ha). {goal}', { area: nf(lot.width * lot.depth), hectares: nf(ha, 2), goal })));
    const side = Math.sqrt(1 / RULES.walls), size = k => { const [, , w, h] = plan.spaces.find(s => s.key === k).box; return `${nf(w * side)} × ${nf(h * side)} m`; };
    const extra = {
      salon: t('{seats} seats and a {platform} m² platform, about {size}, {share}% of the building', { seats: nf(plan.people), platform: nf(plan.platform), size: size('salon'), share: nf(plan.area.salon / plan.building * 100) }),
      rooms: t('{rooms} of about {size} m²', { rooms: plan.rooms, size: nf(plan.area.rooms / plan.rooms) }),
    };
    const row = (color, name, note, area, i) => el('tr', {}, el('td', {}, el('i', { style: `background:${color}` }, i ?? '')), el('td', {}, name, note ? el('small', {}, note) : ''), el('td', {}, `${nf(area)} m²`));
    rows.replaceChildren(
      ...SPACES.map(([k, name, color], i) => plan.area[k] > 0 && row(color, name, extra[k], plan.area[k], i + 1)).filter(Boolean),
      row('#4b5559', t('Walls and corridors'), t('{percent}% extra', { percent: nf((RULES.walls - 1) * 100) }), plan.building - plan.net),
      (() => { const r = row('transparent', t('Whole building'), t('one floor, {width} × {depth} m', { width: nf(plan.buildingBox[2]), depth: nf(plan.buildingBox[3]) }), plan.building); r.className = 'total'; return r; })(),
      row('#8b999e', t('Parking and lanes'), t('{cars} cars and {motorcycles} motorcycles, {area} m² per space', { cars: nf(plan.cars), motorcycles: nf(plan.motorcycles), area: nf(plan.paved / plan.stalls.length) }), plan.paved),
      row('#2f5d3a', t('Free ground'), t('edges, paths, trees and drainage, {share}% of the lot', { share: nf(plan.free / plan.lotArea * 100) }), plan.free));
  }

  function refreshError() {
    const bad = Object.keys(DEFAULTS).find(k => $(`sim-${k}`).getAttribute('aria-invalid') === 'true');
    $('sim-error').textContent = bad ? t('Enter a number from {min} to {max}. The plan shows the last valid value.', { min: LIMITS[bad][0], max: nf(LIMITS[bad][1]) }) : '';
  }

  /** Open with sizes found on the map; estimated ones say so in one line. */
  function open(width, depth, estimated = false) {
    const clamp = (key, value) => {
      const [min, max] = LIMITS[key], v = Number.isFinite(value) ? value : DEFAULTS[key];
      return Math.min(max, Math.max(min, v));
    };
    lot.width = clamp('width', width);
    lot.depth = clamp('depth', depth);
    for (const key of ['width', 'depth']) {
      const input = $(`sim-${key}`);
      input.value = lot[key];
      input.removeAttribute('aria-invalid');
    }
    $('sim-estimate').hidden = !estimated;
    $('sim-estimate').textContent = estimated ? t('These dimensions are estimates.') : '';
    refreshError();
    update();
    if (!$('sim').open) $('sim').showModal();
  }
  window.CHURCH_SIZE.open = open;

  function init() {
    const field = (key) => {
      const input = $(`sim-${key}`);
      input.value = lot[key];
      input.addEventListener('input', () => {
        const v = input.valueAsNumber, good = valid(key, v);
        input.setAttribute('aria-invalid', String(!good));
        refreshError();
        if (good) { lot[key] = v; updateSoon(); }
      });
    };
    Object.keys(DEFAULTS).forEach(field);
    $('sim-presets').append(...[[50, 60], [80, 100], [100, 120], [120, 150]].map(([w, d]) => el('button', {
      type: 'button', 'data-w': w, 'data-d': d,
      onclick: () => { lot.width = w; lot.depth = d; for (const k of ['width', 'depth']) { $(`sim-${k}`).value = lot[k]; $(`sim-${k}`).removeAttribute('aria-invalid'); } refreshError(); update(); },
    }, `${w} × ${d}`)));
    $('sim-open').addEventListener('click', () => { $('sim-estimate').hidden = true; update(); $('sim').showModal(); });
    $('sim-close').addEventListener('click', () => $('sim').close());
    document.querySelector('.sim-in').addEventListener('submit', e => e.preventDefault());
    $('sim').addEventListener('click', e => { if (e.target === $('sim')) $('sim').close(); });
  }
  init();
})();
