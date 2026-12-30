(() => {
  const root = document.body;
  let stored = null;
  try { stored = localStorage.getItem('lang'); } catch { /* storage is off */ }
  function setLang(l) {
    root.classList.toggle('lang-hi', l === 'hi'); root.classList.toggle('lang-en', l === 'en');
    document.querySelectorAll('[data-lang]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.lang === l));
  }
  setLang(stored === 'en' ? 'en' : 'hi');
  window.renderMath = (el) => { if (window.renderMathInElement) renderMathInElement(el, { throwOnError: false, delimiters: [{ left: '\\(', right: '\\)', display: false }, { left: '\\[', right: '\\]', display: true }] }); };
  document.querySelectorAll('.math').forEach(window.renderMath);

  document.addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.lang) { setLang(t.dataset.lang); try { localStorage.setItem('lang', t.dataset.lang); } catch { /* storage is off */ } }
    if ('back' in t.dataset) history.back();
    if ('print' in t.dataset) print();
    if (t.dataset.filter) {
      document.querySelectorAll('[data-filter]').forEach((b) => b.setAttribute('aria-pressed', b === t));
      document.querySelectorAll('.sol').forEach((s) => { s.hidden = t.dataset.filter !== 'all' && s.dataset.r !== t.dataset.filter; });
    }
    if ('addSection' in t.dataset) {
      const box = document.getElementById('sections'), n = box.children.length;
      if (n >= 10) return;
      const c = box.lastElementChild.cloneNode(true); c.hidden = false;
      c.querySelectorAll('[name]').forEach((i) => { i.name = i.name.replace(/\[\d+\]/, `[${n}]`); });
      box.append(c); c.querySelector('input').focus();
    }
  });
  document.addEventListener('submit', (e) => { const m = e.target.dataset.confirm; if (m && !confirm(m)) e.preventDefault(); });
  document.querySelector('[data-all]')?.addEventListener('change', (e) => document.querySelectorAll('[name=questions]').forEach((c) => { c.checked = e.target.checked; }));

  const type = document.getElementById('qtype');
  if (type) {
    const boxes = [...document.querySelectorAll('[name=answer]')], any = document.querySelector('[name=acceptAny]');
    const sync = () => { document.getElementById('choice').hidden = type.value === 'numeric'; document.getElementById('number').hidden = type.value !== 'numeric'; document.getElementById('accept').hidden = type.value !== 'single'; };
    boxes.forEach((b) => b.addEventListener('change', () => { if (b.checked && type.value === 'single' && !any.checked) boxes.forEach((o) => { o.checked = o === b; }); }));
    type.addEventListener('change', sync); sync();
  }
})();
