/* Phone menus: a bar at the bottom that opens Lists, Mark and Layers as sheets.
   Used by both online copies. On larger screens it stays out of the way. */
(() => {
  const { t } = window.I18N;
  const small = window.matchMedia('(max-width: 760px), (max-height: 500px)');
  const $ = id => document.getElementById(id);
  const app = $('app'), layers = $('layers'), tools = $('tools'), elev = $('ro-elev'), readout = $('readout');
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

  const open = {
    lists: () => !app.classList.contains('collapsed'),
    tools: () => app.classList.contains('tools-open'),
    layers: () => layers.open,
  };
  const set = {
    lists: on => { if (on !== open.lists()) $('collapse').click(); },
    tools: on => app.classList.toggle('tools-open', on),
    layers: on => { layers.open = on; },
  };
  const show = name => { for (const k of Object.keys(set)) set[k](k === name); };

  const bar = el('nav', { id: 'phonebar', ariaLabel: t('Menus') });
  const buttons = {};
  for (const [name, icon, text, target] of [['lists', '☰', t('Lists'), 'sidebar'], ['tools', '✏️', t('Mark'), 'tools'], ['layers', '🗺️', t('Layers'), 'layers']]) {
    const b = buttons[name] = el('button', { type: 'button' }, el('span', { className: 'icon', ariaHidden: 'true' }, icon), text);
    b.dataset.menu = name;
    b.setAttribute('aria-controls', target);
    b.addEventListener('click', () => show(open[name]() ? null : name));
    bar.append(b);
  }
  app.append(bar);

  const scrim = el('div', { id: 'scrim' });
  scrim.addEventListener('click', () => show(null));
  app.append(scrim);

  const closer = () => { const b = el('button', { type: 'button', className: 'sheet-close', ariaLabel: t('Close') }, '✕'); b.addEventListener('click', () => show(null)); return b; };
  const head = title => el('div', { className: 'sheet-head' }, el('b', {}, title), closer());
  tools.prepend(head(t('Mark and measure')));
  layers.querySelector('summary').after(head(t('Layers')));
  const listHead = document.querySelector('#sidebar .head');
  listHead.append(closer());

  // Swipe a sheet's heading down to close it.
  for (const h of [listHead, ...document.querySelectorAll('.sheet-head')]) {
    let y = null;
    h.addEventListener('touchstart', e => { y = e.touches[0].clientY; }, { passive: true });
    h.addEventListener('touchend', e => { if (small.matches && y !== null && e.changedTouches[0].clientY - y > 45) show(null); y = null; });
  }
  // Picking a tool closes the sheet, so the map is free to tap.
  tools.addEventListener('click', e => { if (e.target.closest('[data-tool], #sim-open')) set.tools(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && small.matches && !document.querySelector('dialog[open]')) show(null); });

  const update = () => {
    let any = false;
    for (const k of Object.keys(open)) { const on = open[k](); any ||= on; buttons[k].setAttribute('aria-expanded', String(on)); }
    app.classList.toggle('sheet-open', any);
  };
  new MutationObserver(update).observe(app, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(update).observe(layers, { attributes: true, attributeFilter: ['open'] });

  // The position line shows only when there is a position to show.
  const hasPos = () => readout.classList.toggle('empty', $('ro-pos').textContent.trim() === '–');
  new MutationObserver(hasPos).observe($('ro-pos'), { childList: true, characterData: true, subtree: true });
  hasPos();

  const fit = () => {
    if (small.matches) { tools.append(elev); show(null); }
    else { set.tools(false); $('credit').before(elev); }
    update();
  };
  // Tablets have little map beside the list, so Layers stays closed until asked for.
  const tablet = window.matchMedia('(pointer: coarse) and (max-width: 1100px)');
  if (tablet.matches) layers.open = false;
  $('sidebar').addEventListener('click', () => { if (tablet.matches) layers.open = false; });
  small.addEventListener('change', fit);
  fit();
})();
