/* Phone menus: a bar at the bottom that opens Lists, Mark and Layers as sheets.
   Used by both online copies. On larger screens it stays out of the way. */
(() => {
  const { t } = window.I18N;
  const small = window.matchMedia('(max-width: 760px), (max-height: 500px)');
  const $ = id => document.getElementById(id);
  const app = $('app'), layers = $('layers'), tools = $('tools'), elev = $('ro-elev'), readout = $('readout');
  const sheets = { lists: $('sidebar'), tools, layers };
  const el = (tag, props = {}, ...kids) => {
    const e = Object.assign(document.createElement(tag), props);
    if (props.ariaLabel) e.setAttribute('aria-label', props.ariaLabel);
    if (props.ariaHidden) e.setAttribute('aria-hidden', props.ariaHidden);
    e.append(...kids);
    return e;
  };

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
  const current = () => Object.keys(open).find(k => open[k]()) ?? null;

  // #map holds the map controls. The bars are named one by one because #tools
  // lives in #topbar and is itself a sheet, so its ancestors cannot be inert.
  // Messages stay usable: they carry Undo and Export.
  const inertBehind = on => {
    for (const id of ['map', 'modebar', 'collapse']) $(id)?.toggleAttribute('inert', on);
  };
  const update = () => {
    let any = false;
    for (const k of Object.keys(open)) { const on = open[k](); any ||= on; buttons[k].setAttribute('aria-expanded', String(on)); }
    app.classList.toggle('sheet-open', any);
    inertBehind(any && small.matches);
  };
  const show = (name, focus = false) => {
    const before = current();
    for (const k of Object.keys(set)) set[k](k === name);
    update();
    const after = current();
    if (after && focus) sheets[after].querySelector('.sheet-close')?.focus({ preventScroll: true });
    if (!after && focus && before) buttons[before]?.focus({ preventScroll: true });
  };

  const bar = el('nav', { id: 'phonebar', ariaLabel: t('Menus') });
  const buttons = {};
  for (const [name, icon, text, target] of [['lists', '☰', t('Lists'), 'sidebar'], ['tools', '✏️', t('Mark'), 'tools'], ['layers', '🗺️', t('Layers'), 'layers']]) {
    const b = buttons[name] = el('button', { type: 'button' }, el('span', { className: 'icon', ariaHidden: 'true' }, icon), text);
    b.dataset.menu = name;
    b.setAttribute('aria-controls', target);
    b.addEventListener('click', () => show(open[name]() ? null : name, true));
    bar.append(b);
  }
  app.append(bar);

  const scrim = el('div', { id: 'scrim' });
  scrim.addEventListener('click', () => show(null, true));
  app.append(scrim);

  const closer = () => { const b = el('button', { type: 'button', className: 'sheet-close', ariaLabel: t('Close') }, '✕'); b.addEventListener('click', () => show(null, true)); return b; };
  const head = title => el('div', { className: 'sheet-head' }, el('b', {}, title), closer());
  tools.prepend(head(t('Mark and measure')));
  layers.querySelector('summary').after(head(t('Layers')));
  const listHead = document.querySelector('#sidebar .head');
  listHead.append(closer());

  // Swipe a sheet's heading down to close it.
  for (const h of [listHead, ...document.querySelectorAll('.sheet-head')]) {
    let y = null;
    h.addEventListener('touchstart', e => { y = e.touches[0].clientY; }, { passive: true });
    h.addEventListener('touchend', e => { if (small.matches && y !== null && e.changedTouches[0].clientY - y > 45) show(null, true); y = null; });
  }
  // Picking a tool closes the sheet, so the map is free to tap. Focus stays put.
  tools.addEventListener('click', e => { if (e.target.closest('[data-tool], #sim-open')) set.tools(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && small.matches && !document.querySelector('dialog[open]')) show(null, true); });

  // The symbol is separate so the button text stays one plain translated string.
  const setElevIcon = on => {
    const icon = [...elev.children].find(x => x.classList.contains('menu-icon'));
    const label = elev.querySelector('.menu-label');
    if (on) {
      if (icon) return;
      const symbol = el('span', { className: 'menu-icon' }, '⛰️');
      symbol.setAttribute('aria-hidden', 'true');
      const text = el('span', { className: 'menu-label' });
      text.append(...elev.childNodes);
      elev.replaceChildren(symbol, text);
    } else if (label) {
      elev.replaceChildren(...label.childNodes);
    } else icon?.remove();
  };
  // If the button text is rewritten, put the separate symbol back without joining it into the text.
  new MutationObserver(() => { if (small.matches && tools.contains(elev) && !elev.querySelector('.menu-icon')) setElevIcon(true); }).observe(elev, { childList: true });

  // The sync dialog is made by web.js. Give any late dialog a label unless it has one.
  const labelDialog = d => {
    if (!(d instanceof HTMLDialogElement) || d.hasAttribute('aria-labelledby')) return;
    const title = d.querySelector('h2');
    if (!title) return;
    if (!title.id) title.id = `${d.id || 'dialog'}-title`;
    d.setAttribute('aria-labelledby', title.id);
  };
  const labelDialogs = root => {
    if (root instanceof HTMLDialogElement) labelDialog(root);
    if (root.querySelectorAll) root.querySelectorAll('dialog').forEach(labelDialog);
  };
  new MutationObserver(records => records.forEach(r => r.addedNodes.forEach(labelDialogs))).observe(document.body, { childList: true });
  document.querySelectorAll('dialog').forEach(labelDialog);

  new MutationObserver(update).observe(app, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(update).observe(layers, { attributes: true, attributeFilter: ['open'] });

  // The position line shows only when there is a position to show.
  const hasPos = () => readout.classList.toggle('empty', $('ro-pos').textContent.trim() === '–');
  new MutationObserver(hasPos).observe($('ro-pos'), { childList: true, characterData: true, subtree: true });
  hasPos();

  const fit = () => {
    if (small.matches) { tools.append(elev); setElevIcon(true); show(null); }
    else { set.tools(false); setElevIcon(false); $('credit').before(elev); }
    update();
  };
  // Tablets have little map beside the list, so Layers stays closed until asked for.
  const tablet = window.matchMedia('(pointer: coarse) and (max-width: 1100px)');
  if (tablet.matches) layers.open = false;
  $('sidebar').addEventListener('click', () => { if (tablet.matches) layers.open = false; });
  small.addEventListener('change', fit);
  fit();
})();
