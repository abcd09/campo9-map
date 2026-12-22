/* Settings of the copy on an ordinary web address (web/). It loads the same sharp
   photo as the local map. Input stays in the browser, and can be synced through one
   file in a private GitHub repository. Each device keeps its own access key, which
   should open that repository only. */
(() => {
  const { t } = window.I18N;
  const REPO = 'abcd09/campo9-map-data';
  const API = `https://api.github.com/repos/${REPO}/contents/sync.json`;
  const NEW_KEY = `https://github.com/settings/personal-access-tokens/new?${new URLSearchParams({
    name: `${t('Campo 9 map')} ${Math.random().toString(36).slice(2, 6)}`, // GitHub wants a different name for every key
    description: t('Syncs the Campo 9 map. Choose only the {repository} repository.', { repository: REPO.split('/')[1] }),
    target_name: REPO.split('/')[0], expires_in: '366', contents: 'write' })}`;
  const KEY = 'campo9-sync-key';
  const EVERY = 15000;

  const readKey = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  const encode = text => { const b = new TextEncoder().encode(text); let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return btoa(s); };
  const decode = b64 => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), c => c.charCodeAt(0)));

  // ------------------------------------------------------------ the storage
  let on = null, sha = null, etag = null, items = {}, failed = false, timer = 0, turn = 0, saved = 0, rev = 0, replaced = new Set();
  // One request at a time, so an old answer cannot replace a newer one.
  let line = Promise.resolve();
  const queue = job => { const p = line.then(job); line = p.catch(() => {}); return p; };

  async function call(init = {}, headers = {}) {
    let r;
    const ctl = new AbortController();
    setTimeout(() => ctl.abort(), 15000); // also covers reading the answer
    try {
      r = await fetch(API, { ...init, cache: 'no-store', headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${readKey()}`, ...headers }, signal: ctl.signal });
    } catch { throw { code: 'unavailable' }; }
    if (r.ok || r.status === 304) return r;
    if (r.status === 409 || r.status === 422) throw { code: 'conflict' };
    if (r.status === 429 || r.status >= 500 || r.headers.get('x-ratelimit-remaining') === '0' || r.headers.get('retry-after')) throw { code: 'unavailable' };
    if (r.status === 401) throw { code: 'stop', text: t('Not syncing: the access key is wrong or has expired. Connect again. Changes stay on this device.') };
    if (r.status === 404) throw { code: 'stop', text: t('Not syncing: the sync file was not found. Check that the access key was given access to campo9-map-data. Changes stay on this device.') };
    throw { code: 'stop', text: t('Not syncing: the access key cannot save to the sync repository. Connect again. Changes stay on this device.') };
  }

  /** Returns true when the stored items are new to this device. */
  async function read() {
    const r = await call({}, etag ? { 'If-None-Match': etag } : {});
    if (r.status === 304) return false;
    const file = await r.json();
    if (file.encoding !== 'base64' || typeof file.content !== 'string' || !file.content.length) {
      throw { code: 'stop', text: t('Not syncing: the sync file is too large or unreadable. Changes stay on this device.') };
    }
    if (file.sha === sha) return false;
    // Right after saving, GitHub can still answer with the copy that was just replaced.
    if (replaced.has(file.sha) && Date.now() - saved < 60000) { etag = null; return false; }
    const data = JSON.parse(decode(file.content) || '{}');
    items = data?.items && typeof data.items === 'object' ? data.items : {};
    sha = file.sha; etag = r.headers.get('etag'); rev++;
    return true;
  }

  async function poll(mine, first) {
    clearTimeout(timer);
    if (mine !== turn) return;
    try {
      const fresh = await queue(read);
      if (mine !== turn) return;
      if (fresh || first || failed) { failed = false; on.docs(Object.entries(items)); }
    } catch (e) {
      if (mine !== turn) return;
      if (e?.code === 'stop') { showButton(); return on.stop(e.text); }
      if (!e?.code) { console.error(e); return on.stop(t('Not syncing: the sync file cannot be read. Changes stay on this device.')); }
      failed = true; on.offline();
    }
    timer = setTimeout(() => poll(mine), document.hidden ? EVERY * 6 : EVERY);
  }

  const store = {
    batch: Infinity,
    write: (list, plannedRev) => queue(async () => {
      // A poll that finished after the plan was made makes that plan unsafe.
      if (plannedRev !== undefined && plannedRev !== rev) throw { code: 'conflict' };
      const next = { ...items };
      for (const [id, record] of list) if (record === null) delete next[id]; else next[id] = record;
      try {
        const r = await call({ method: 'PUT', body: JSON.stringify({ message: 'Sync', content: encode(JSON.stringify({ items: next }, null, 1)), sha }) });
        const done = await r.json();
        if (sha !== done.content.sha) replaced.add(sha);
        items = next; sha = done.content.sha; etag = null; saved = Date.now(); replaced.delete(sha);
      } catch (e) {
        if (e?.code === 'conflict') { sha = etag = null; if (await read()) on.docs(Object.entries(items)); }
        throw e;
      }
    }),
    revision: () => rev,
    async connect(handlers) {
      on = handlers; turn++; sha = etag = null; items = {}; failed = false; rev++; replaced.clear();
      clearTimeout(timer);
      showButton();
      if (!readKey()) return on.stop(t('Changes stay in this browser.'), false);
      on.owner(true); // whoever holds the key owns the file
      await poll(turn, true);
    },
  };
  const wake = () => { if (on && readKey() && !document.hidden && timer) poll(turn); };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);

  // -------------------------------------------------------- connect a device
  const sync = makeSync(store);
  const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
  const button = el('button', { id: 'sync-open', type: 'button', className: 'link', onclick: openDialog });
  function showButton() { button.textContent = readKey() ? t('Sync settings') : t('Sync my devices'); }

  function openDialog() {
    const d = el('dialog', { id: 'sync-dialog' });
    const close = () => d.close();
    d.addEventListener('close', () => d.remove());
    if (readKey()) {
      d.append(el('h2', {}, t('Sync settings')),
        el('p', {}, t('This device is connected. Disconnecting removes the access key from this browser. Your marks stay here and on your other devices.')),
        el('div', { className: 'dialog-actions' },
          el('button', { type: 'button', className: 'danger', onclick: () => { try { localStorage.removeItem(KEY); } catch { /* storage blocked */ } close(); sync.connect(); } }, t('Disconnect')),
          el('button', { type: 'button', className: 'primary', onclick: close }, t('Close'))));
    } else {
      const input = el('input', { type: 'password', id: 'sync-key', autocomplete: 'off', placeholder: 'github_pat_…', spellcheck: false });
      const error = el('p', { className: 'warn', role: 'alert' });
      const save = e => {
        e.preventDefault();
        const key = input.value.trim();
        if (!/^github_pat_[A-Za-z0-9_]{20,}$/.test(key)) { error.textContent = t('That is not a key made with the steps above. It starts with github_pat_.'); return; }
        try { localStorage.setItem(KEY, key); } catch { error.textContent = t('This browser does not allow saving the key.'); return; }
        close(); sync.connect();
      };
      d.append(el('h2', {}, t('Sync my devices')),
        el('p', {}, t('Your changes are kept in a private file in your own GitHub account. Do this once on each device:')),
        el('ol', {},
          el('li', {}, el('a', { href: NEW_KEY, target: '_blank', rel: 'noopener' }, t('Make an access key on GitHub ↗'))),
          el('li', {}, t('Under Repository access, choose Only select repositories, then campo9-map-data.')),
          el('li', {}, t('Tap Generate token, copy it, and paste it here.'))),
        el('form', { onsubmit: save }, el('label', { htmlFor: 'sync-key' }, t('Access key')), input, error,
          el('div', { className: 'dialog-actions' }, el('button', { type: 'button', onclick: close }, t('Cancel')), el('button', { className: 'primary' }, t('Connect')))),
        el('p', { className: 'note' }, t('The key is kept in this browser. Do not connect a device other people use.')));
    }
    document.body.append(d);
    d.showModal();
  }

  window.MAP_HOSTED = {
    saved: window.MAP_SAVED,
    phone: true,
    sync,
    ready() { document.querySelector('.head').append(el('p', { id: 'sync', role: 'status' }), button); },
  };
})();
