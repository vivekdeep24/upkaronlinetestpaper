(() => {
  const $ = (id) => document.getElementById(id), Q = JSON.parse($('pdata').textContent), L = 'ABCDEFGH', marks = [];
  let i = 0, v = null, busy = false;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  function both(o, cls) {
    const d = el('div', cls);
    if (o?.en && o?.hi) { const h = el('span', 'hi', o.hi); h.lang = 'hi'; d.append(el('span', 'en', o.en), h); } else d.append(el('span', '', o?.en || o?.hi || ''));
    return d;
  }
  const filled = () => (Array.isArray(v) ? v.length > 0 : !!v);
  function dots() { $('dots').replaceChildren(...Q.map((_, k) => el('i', k === i && marks[k] === undefined ? 'now' : marks[k] === 1 ? 'r' : marks[k] === -1 ? 'w' : ''))); }
  function show() {
    const q = Q[i], box = $('box'); v = null;
    $('count').textContent = `Question ${i + 1} of ${Q.length}`; dots(); box.replaceChildren(); $('after').replaceChildren(); $('check').hidden = false; $('check').disabled = true; $('go').hidden = true;
    if (q.passage?.en || q.passage?.hi) box.append(both(q.passage, 'passage pre'));
    box.append(both(q.text, 'q-text pre'));
    if (q.image) { const im = el('img', 'q-img'); im.src = q.image; im.alt = 'Figure for this question'; box.append(im); }
    if (q.type === 'numeric') { const l = el('label', '', 'Your answer'), n = el('input', 'numeric'); n.inputMode = 'decimal'; n.autocomplete = 'off'; n.addEventListener('input', () => { v = n.value.trim(); $('check').disabled = !filled(); }); l.append(n); box.append(l); } else {
      if (q.type === 'multi') box.append(el('p', 'muted', 'More than one option can be correct.'));
      q.options.forEach((o, k) => {
        const l = el('label', 'choice'), n = el('input'); n.type = q.type === 'multi' ? 'checkbox' : 'radio'; n.name = 'c';
        n.addEventListener('change', () => { if (q.type === 'single') v = [k]; else { const s = new Set(v || []); if (n.checked) s.add(k); else s.delete(k); v = [...s]; } $('check').disabled = !filled(); });
        l.append(n, el('i', '', L[k]), both(o, 'pre')); box.append(l);
      });
    }
    window.renderMath?.(box);
  }
  async function check() {
    if (busy || !filled()) return;
    busy = true; $('check').disabled = true;
    try {
      const r = await fetch('/practice/answer', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ q: Q[i].id, v }) }), a = await r.json();
      if (!r.ok) throw new Error(a.error);
      marks[i] = a.r; dots();
      $('box').querySelectorAll('input').forEach((n) => { n.disabled = true; });
      $('box').querySelectorAll('.choice').forEach((c, k) => { if (a.answer.includes(k)) c.classList.add('right'); else if (v.includes(k)) c.classList.add('wrong'); });
      const out = el('div', 'exp'), right = Q[i].type === 'numeric' ? a.value : a.answer.map((k) => L[k]).join(', ');
      out.append(el('h3', '', a.r === 1 ? '✓ Correct' : `✕ Wrong. The answer is ${right}.`));
      if (a.explanation?.en || a.explanation?.hi) out.append(both(a.explanation, 'pre'));
      if (a.explanationImage) { const im = el('img', 'q-img'); im.src = a.explanationImage; im.alt = 'Figure for the explanation'; out.append(im); }
      $('after').replaceChildren(out); window.renderMath?.(out);
      $('check').hidden = true; $('go').hidden = false; $('go').textContent = i === Q.length - 1 ? 'See how you did' : 'Next question'; $('go').focus();
    } catch (e) { $('after').replaceChildren(el('p', 'alert', e.message || 'The answer could not be checked. Try again.')); $('check').disabled = false; }
    busy = false;
  }
  function end() {
    const right = marks.filter((m) => m === 1).length, row = el('p', 'row'), again = el('a', 'btn', 'Practise 10 more'), back = el('a', 'btn ghost', 'Choose another topic');
    again.href = location.href; back.href = '/practice'; row.append(again, back);
    $('count').textContent = 'Finished'; $('after').replaceChildren(); $('box').replaceChildren(el('h2', '', `${right} of ${Q.length} correct`), row); $('go').hidden = true;
  }
  $('check').addEventListener('click', check);
  $('go').addEventListener('click', () => { i++; if (i < Q.length) show(); else end(); });
  show();
})();
