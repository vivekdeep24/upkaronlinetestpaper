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

  // Long admin menu: bring the current page into view.
  const cur = document.querySelector('.aside [aria-current]');
  if (cur && cur.offsetTop > innerHeight - 80) document.getElementById('aside').scrollTop = cur.offsetTop - innerHeight / 2;

  // Menus: one open at a time; Escape or a click outside closes it.
  const opener = (id) => document.querySelector(`[data-toggle="${id}"]`);
  function setOpen(id, open) {
    if (id === 'aside-m') { document.getElementById('aside').classList.toggle('show', open); return; }
    document.getElementById(id).hidden = !open;
    document.querySelectorAll(`[data-toggle="${id}"]`).forEach((b) => b.setAttribute('aria-expanded', open));
  }
  const MENUS = ['mega', 'more', 'account', 'drawer', 'aside-m'].filter(opener);
  const isOpen = (id) => (id === 'aside-m' ? document.getElementById('aside').classList.contains('show') : !document.getElementById(id).hidden);
  const closeAll = (but) => MENUS.forEach((m) => { if (m !== but && isOpen(m)) setOpen(m, false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { const o = MENUS.find(isOpen); if (o) { setOpen(o, false); opener(o).focus(); } } });
  document.addEventListener('click', (e) => { if (!e.target.closest('[data-toggle], .pop-menu, .mega, .drawer, .aside')) closeAll(); });

  // Tabs (exam categories). Arrow keys move between them; in the header menu, pointing at one is enough.
  function pickTab(t) {
    const g = t.dataset.tab;
    document.querySelectorAll(`[data-tab="${g}"]`).forEach((b) => { const on = b === t; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; });
    document.querySelectorAll(`[data-panel="${g}"]`).forEach((p) => { p.hidden = p.id !== t.getAttribute('aria-controls'); });
  }
  document.querySelectorAll('[data-tab]').forEach((t) => {
    if (t.dataset.tab === 'mega') t.addEventListener('mouseenter', () => pickTab(t));
    t.addEventListener('keydown', (e) => {
      const all = [...document.querySelectorAll(`[data-tab="${t.dataset.tab}"]`)], i = all.indexOf(t), n = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1 }[e.key];
      if (n === undefined) return;
      e.preventDefault(); const x = all[(n + all.length) % all.length]; pickTab(x); x.focus();
    });
  });

  // Offer bar: stays closed once a visitor closes it.
  const offer = document.querySelector('[data-offer]');
  if (offer) {
    let gone = null; try { gone = localStorage.getItem('offer'); } catch { /* storage is off */ }
    offer.hidden = gone === offer.dataset.offer;
    offer.querySelector('[data-offer-close]').addEventListener('click', () => { offer.hidden = true; try { localStorage.setItem('offer', offer.dataset.offer); } catch { /* storage is off */ } });
  }

  async function toggleSave(b) {
    try {
      const r = await fetch(`/bookmarks/${b.dataset.save}`, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: '{}' });
      if (!r.ok) throw new Error();
      const { saved } = await r.json();
      b.setAttribute('aria-pressed', saved); b.querySelector('span').textContent = saved ? 'Saved' : 'Save';
    } catch { b.querySelector('span').textContent = 'Not saved. Try again'; }
  }

  document.addEventListener('click', (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.dataset.toggle) { const id = t.dataset.toggle, open = !isOpen(id); closeAll(id); setOpen(id, open); }
    if (t.dataset.tab) pickTab(t);
    if (t.dataset.save) toggleSave(t);
    if (t.dataset.sure && !confirm(t.dataset.sure)) e.preventDefault();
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
