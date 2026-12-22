/* Keeps marks, added churches, placed places, corrections and exclusions the same on
   every device. Shared by both online copies; each brings its own storage. */
(() => {
  const { t } = window.I18N;
  // ---------------------------------------------------------------- syncing
  // Each item is one record in this page's storage, private to the
  // person. `base` is the last value both sides agreed on, so a change can
  // be told apart from an old copy, also after being offline.
  const canon = v => (v && typeof v === 'object'
    ? Array.isArray(v) ? `[${v.map(canon)}]` : `{${Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => `${JSON.stringify(k)}:${canon(v[k])}`)}}`
    : JSON.stringify(v));
  const docId = key => key.replace(/[^A-Za-z0-9_.:@+-]/g, c => `~${c.codePointAt(0).toString(16)}~`);
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const READY = '_ready'; // present once the storage has been filled
  const STAMP_TTL = 300000; // a deletion only has to outlive stale reads, not block a later new item

  /**
   * store.connect(handlers) starts listening and store.write([[id, record or null]], rev) saves.
   * store.batch: how many records one write may carry. Stores that count their reads
   * can use rev to refuse a write planned against older data.
   */
  window.makeSync = store => {
    let app, stopped = false, remote = null, base = new Map(), edited = new Map(), stamp = new Map();
    let timer = 0, running = false, again = false, retry = 0, sentAt = new Map(), last = new Map(), skipped = new Map(), firstAnswer = 0;
    let filled = false, owner = false, given = new Map(), flag = '';
    const values = items => new Map([...items].map(([k, v]) => [k, canon(v)]));
    const say = (text, warn) => {
      let el = document.getElementById('sync');
      if (!el) { el = document.createElement('p'); el.id = 'sync'; el.setAttribute('role', 'status'); document.querySelector('.head').append(el); }
      if (el.textContent !== text) el.textContent = text;
      el.classList.toggle('warn', !!warn);
    };
    const soon = ms => { clearTimeout(timer); timer = setTimeout(reconcile, ms); };
    const stop = (text, warn = true) => { stopped = true; clearTimeout(timer); clearTimeout(firstAnswer); say(text, warn); };
    const write = (list, rev) => Promise.race([store.write(list, rev), wait(20000).then(() => { throw { code: 'unavailable' }; })]);

    /** Compare this device, the storage and the last agreed state; returns what to take in and what to send. */
    function plan() {
      for (const [key, at] of stamp) if (!base.has(key) && (!Number.isFinite(at) || Date.now() - at >= STAMP_TTL)) stamp.delete(key);
      const local = values(app.items()), take = [], send = [];
      for (const key of new Set([...base.keys(), ...local.keys(), ...remote.keys()])) {
        const b = base.get(key), l = local.get(key), doc = remote.get(key);
        let r = doc?.text;
        // The storage can briefly show what it held before our own last write.
        const fresh = Date.now() - (sentAt.get(key) ?? 0) < 15000;
        if (r !== b && (doc ? doc.at < (stamp.get(key) ?? 0) : fresh && b !== undefined)) { r = b; again ||= !doc; }
        if (l === r) { if (r === undefined) base.delete(key); else base.set(key, r); edited.delete(key); }
        else if (l === undefined && skipped.get(key) === r) continue; // this version cannot show it
        else if (l === b) take.push(key);
        else if (r === b || r === undefined) send.push([key, l]);
        else if (l === undefined || doc.at > (edited.get(key) ?? 0)) take.push(key); // changed on both: the later edit stays
        else send.push([key, l]);
      }
      return { take, send };
    }

    async function reconcile() {
      if (stopped || !remote || !app) return;
      if (running) { again = true; return; }
      // Visitors only get storage of their own once they change something.
      if (!filled && !owner && !edited.size) return say(t('Changes you make here sync across your devices'));
      running = true; again = false;
      try {
        const plannedRev = store.revision?.();
        let { take, send } = plan();
        if (take.length && !app.busy()) {
          app.apply(take.map(k => [k, remote.get(k)?.value]));
          const now = values(app.items());
          for (const k of take) {
            const doc = remote.get(k);
            edited.delete(k);
            if (doc) stamp.set(k, doc.at);
            if (!doc) base.delete(k); else if (now.has(k)) base.set(k, doc.text); else skipped.set(k, doc.text);
          }
          app.write();
          ({ take, send } = plan());
        }
        if (send.length) say(t('Saving to your account…'));
        for (let i = 0; i < send.length; i += store.batch) {
          const part = send.slice(i, i + store.batch).map(([key, text]) => ({
            key, text, value: text === undefined ? undefined : JSON.parse(text),
            // The time of the edit, not of sending, so that the later edit wins after being offline.
            at: Math.max(edited.get(key) ?? Date.now(), (remote.get(key)?.at ?? 0) + 1, (stamp.get(key) ?? 0) + 1),
          }));
          await write(part.map(({ key, value, at }) => [docId(key), value === undefined ? null : { key, value, at }]), plannedRev);
          const current = values(app.items());
          for (const { key, text, value, at } of part) {
            sentAt.set(key, Date.now()); stamp.set(key, at);
            if (current.get(key) === text) { edited.delete(key); last.delete(key); }
            if (value === undefined) { base.delete(key); remote.delete(key); } else { base.set(key, text); remote.set(key, { value, text, at }); }
          }
        }
        // Last, so an interrupted first upload is never read as deletions.
        if (!filled) { await write([[READY, { at: Date.now() }]], plannedRev); filled = true; }
        if (send.length) app.write();
        retry = 0;
        const left = plan();
        if (left.take.length || left.send.length) {
          say(t('Saving to your account…'));
          soon(left.send.length ? 300 : 1500);
        } else {
          say(t('Synced across your devices'));
          if (again) soon(send.length ? 300 : 16000);
        }
      } catch (e) {
        app.write();
        if (e?.code === 'conflict') soon(Math.min(10000, 300 * 2 ** retry++)); // another device saved first: its changes are in, so compare again
        else if (e?.code === 'stop') stop(e.text);
        else if (e?.code === 'invalid_argument') stop(t('Not syncing: your account cannot save here. Changes stay on this device.'));
        else if (e?.code === 'quota_exceeded') stop(t('Not syncing: this page’s storage is full. Changes stay on this device.'));
        else if (['revoked', 'not_granted', 'capability_disabled', 'capability_removed'].includes(e?.code)) stop(t('Syncing stopped. Reload the page to continue. Changes are kept on this device.'));
        else { if (!e?.code) console.error(e); say(t('Offline. Changes are kept here and sent later.'), true); soon(Math.min(60000, 4000 * 2 ** retry++)); }
      } finally { running = false; }
    }

    return {
      state: () => ({ base: [...base], edited: [...edited], stamp: [...stamp].filter(([k, at]) => base.has(k) || (Number.isFinite(at) && Date.now() - at < STAMP_TTL)) }),
      /** Called just before the app saves: note what was edited and when. */
      changed() {
        if (!app) return;
        const local = values(app.items());
        for (const key of new Set([...base.keys(), ...local.keys()])) {
          const l = local.get(key);
          if (l === base.get(key)) { edited.delete(key); last.delete(key); }
          else if (!last.has(key) || last.get(key) !== l) { edited.set(key, Date.now()); last.set(key, l); }
        }
        if (edited.size && remote && !stopped) soon(1000);
      },
      async start(api) {
        const s = api.saved, map = v => new Map(Array.isArray(v) ? v.filter(Array.isArray) : []);
        base = s ? map(s.base) : values(api.original());
        edited = map(s?.edited); stamp = map(s?.stamp);
        const local = values(api.items());
        if (api.given) { flag = api.given.flag; given = values(new Map(api.given.items)); }
        for (const key of new Set([...base.keys(), ...local.keys()])) if (local.get(key) !== base.get(key)) {
          // Added by the page itself on every device, so not an edit by the person.
          if (!base.has(key) && (key === flag || local.get(key) === given.get(key))) { edited.delete(key); last.set(key, local.get(key)); continue; }
          last.set(key, local.get(key)); if (!edited.has(key)) edited.set(key, Date.now()); }
        app = api;
        window.addEventListener('online', () => soon(200));
        document.addEventListener('visibilitychange', () => soon(100));
        await this.connect();
      },
      /** Also called again when the person connects or disconnects this device. */
      async connect() {
        stopped = false; remote = null; filled = false; retry = 0;
        clearTimeout(timer); clearTimeout(firstAnswer);
        say(t('Connecting to your account…'));
        firstAnswer = setTimeout(() => say(t('Not connected yet. Changes are kept here and sent later.'), true), 10000);
        await store.connect({
          stop,
          owner: on => { owner = on; },
          offline: () => { clearTimeout(firstAnswer); if (!stopped) say(t('Offline. Changes are kept here and sent later.'), true); },
          docs(docs) {
            clearTimeout(firstAnswer);
            const next = new Map();
            let ready = false;
            for (const [id, d] of docs) {
              if (id === READY) { ready = true; continue; }
              if (typeof d?.key === 'string' && docId(d.key) === id && Number.isFinite(d.at)) next.set(d.key, { value: d.value, text: canon(d.value), at: d.at });
            }
            remote = next;
            filled ||= ready;
            // Never filled: nothing was deleted elsewhere, so send what this device has.
            if (!filled) for (const key of [...base.keys()]) if (!next.has(key)) base.delete(key);
            // Another device already shared these: what is missing or different there was changed on purpose.
            if (next.has(flag)) {
              const local = values(app.items());
              for (const [key, text] of given) if (!base.has(key) && !(edited.has(key) && local.has(key))) base.set(key, text);
            }
            reconcile();
          },
        });
      },
    };
  };
})();
