/* Languages. The page follows the browser: English browsers get English, Spanish and
   all others get Spanish. The link in the header switches and is remembered.
   English text is the key; es.js holds the Spanish. */
(() => {
  const KEY = 'campo9-lang';
  const ES = window.ES ?? {};
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch { /* storage blocked */ }
  const asked = new URLSearchParams(location.search).get('lang');
  const lang = saved === 'en' || saved === 'es' ? saved
    : asked === 'en' || asked === 'es' ? asked
    : /^en\b/i.test(navigator.languages?.[0] ?? navigator.language ?? '') ? 'en' : 'es';
  const missing = new Set();

  /** t('Copied {text}', { text }) gives the text in the current language. */
  function t(text, vars) {
    let out = text;
    if (lang === 'es' && typeof text === 'string' && text.trim()) {
      if (Object.prototype.hasOwnProperty.call(ES, text)) out = ES[text]; else missing.add(text);
    }
    return vars ? String(out).replace(/\{(\w+)\}/g, (all, k) => (k in vars ? vars[k] : all)) : out;
  }

  /** Translate text written directly in index.html. */
  function page(root) {
    const swap = s => { const key = s.replace(/\s+/g, ' ').trim(); return /[A-Za-z]{2}/.test(key) ? s.replace(/^(\s*)[\s\S]*?(\s*)$/, (_, a, b) => a + t(key) + b) : s; };
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => (n.parentElement.closest('script, style, noscript') ? 2 : 1) });
    while (walk.nextNode()) walk.currentNode.data = swap(walk.currentNode.data);
    for (const e of root.querySelectorAll('[title], [placeholder], [aria-label]')) {
      for (const a of ['title', 'placeholder', 'aria-label']) if (e.hasAttribute(a)) e.setAttribute(a, swap(e.getAttribute(a)));
    }
  }

  window.I18N = {
    lang, t, missing,
    locale: lang === 'es' ? 'es-PY' : 'en-US',
    dateLocale: lang === 'es' ? 'es-PY' : 'en-GB',
  };
  document.documentElement.lang = lang;
  document.title = t(document.title);
  if (lang === 'es') page(document.body);

  const other = lang === 'es' ? 'en' : 'es';
  const link = Object.assign(document.createElement('button'), { id: 'lang', type: 'button', className: 'link', textContent: other === 'es' ? 'Español' : 'English', lang: other });
  link.addEventListener('click', () => {
    let remembered = true;
    try { localStorage.setItem(KEY, other); } catch { remembered = false; }
    if (remembered) return location.reload();
    const url = new URL(location.href);
    url.searchParams.set('lang', other);
    location.assign(url.href); // keeps the hash, also over file://
  });
  document.querySelector('.head').append(link);
})();
