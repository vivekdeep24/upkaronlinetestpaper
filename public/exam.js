(() => {
  const $ = (id) => document.getElementById(id);
  const D = JSON.parse($('data').textContent);
  const Q = D.questions, state = {}, dirty = new Set();
  let cur = 0, since = Date.now(), endAt = Date.now() + D.remaining, saving = null, finished = false, timer;
  for (const q of Q) { const a = D.answers[q.id]; state[q.id] = { v: a?.v ?? null, m: !!a?.m, t: a?.t || 0, seen: !!a }; }
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const filled = (s) => (Array.isArray(s.v) ? s.v.length > 0 : s.v != null && s.v !== '');
  const L = 'ABCDEFGH';

  function both(o, cls) { // text in English and Hindi; the language button shows one
    const d = el('div', cls);
    if (o.en && o.hi) { d.append(el('span', 'en', o.en)); const h = el('span', 'hi', o.hi); h.lang = 'hi'; d.append(h); } else d.append(el('span', '', o.en || o.hi || ''));
    return d;
  }

  // ----- answer sheet -----
  const rows = Q.map((q, i) => {
    const b = el('button', 'omr-row'); b.type = 'button';
    b.append(el('b', '', q.n));
    if (q.type === 'numeric') b.append(el('em')); else q.options.forEach((_, k) => b.append(el('i', '', L[k])));
    b.addEventListener('click', () => { go(i); $('omr').classList.remove('show'); });
    $('omr-rows').append(b);
    return b;
  });
  function paint(i) {
    const q = Q[i], s = state[q.id], b = rows[i];
    b.className = `omr-row${s.m ? ' marked' : s.seen && !filled(s) ? ' seen' : ''}`;
    if (q.type === 'numeric') b.querySelector('em').textContent = filled(s) ? s.v : '____';
    else b.querySelectorAll('i').forEach((e, k) => e.classList.toggle('on', !!s.v?.includes(k)));
    b.setAttribute('aria-current', i === cur);
    const ans = !filled(s) ? 'not answered' : q.type === 'numeric' ? `answer ${s.v}` : `answer ${s.v.map((k) => L[k]).join(', ')}`;
    b.setAttribute('aria-label', `Question ${q.n}, ${ans}${s.m ? ', marked for review' : ''}`);
  }

  // ----- sections -----
  if (D.sections.length > 1) D.sections.forEach((s, i) => { const b = el('button', '', s.name); b.type = 'button'; b.addEventListener('click', () => go(Q.findIndex((q) => q.s === i))); $('tabs').append(b); });

  // ----- question -----
  function clock() { const s = state[Q[cur].id], now = Date.now(); s.t += Math.max(0, now - since) / 1000; since = now; dirty.add(Q[cur].id); }
  function go(i) {
    if (i < 0 || i >= Q.length || finished) return;
    clock();
    const old = cur; cur = i;
    state[Q[i].id].seen = true; dirty.add(Q[i].id);
    show(); paint(old); paint(i); rows[i].scrollIntoView({ block: 'nearest' }); save();
  }
  function change(v) { const q = Q[cur]; state[q.id].v = v; dirty.add(q.id); paint(cur); clearTimeout(timer); timer = setTimeout(save, 600); }
  function show() {
    const q = Q[cur], s = state[q.id], sec = D.sections[q.s], box = $('question');
    $('qno').textContent = `Question ${q.n} of ${Q.length}`;
    $('qmarks').textContent = `${sec.marks} marks${sec.negative ? `, ${sec.negative} cut if wrong` : ''}`;
    box.replaceChildren();
    if (q.passage?.en || q.passage?.hi) box.append(both(q.passage, 'passage pre'));
    box.append(both(q.text, 'q-text pre'));
    if (q.image) { const im = el('img', 'q-img'); im.src = q.image; im.alt = 'Figure for this question'; box.append(im); }
    if (q.type === 'numeric') {
      const l = el('label', '', 'Your answer'), inp = el('input', 'numeric'); inp.inputMode = 'decimal'; inp.autocomplete = 'off'; inp.value = s.v ?? ''; inp.maxLength = 30;
      inp.addEventListener('input', () => { const c = inp.value.replace(/[^\d.\-]/g, ''); if (c !== inp.value) inp.value = c; change(c || null); });
      l.append(inp); box.append(l);
    } else {
      if (q.type === 'multi') box.append(el('p', 'muted', 'More than one option can be correct. Marks are given only when you choose all of them and no other.'));
      q.options.forEach((o, k) => {
        const l = el('label', 'choice'), inp = el('input'); inp.type = q.type === 'multi' ? 'checkbox' : 'radio'; inp.name = 'choice'; inp.checked = !!s.v?.includes(k);
        inp.addEventListener('change', () => { if (q.type === 'single') return change([k]); const set = new Set(state[q.id].v || []); if (inp.checked) set.add(k); else set.delete(k); change(set.size ? [...set].sort() : null); });
        l.append(inp, el('i', '', L[k]), both(o, 'pre')); box.append(l);
      });
    }
    window.renderMath?.(box);
    $('mark').setAttribute('aria-pressed', s.m); $('mark').textContent = s.m ? 'Marked for review' : 'Mark for review';
    $('prev').disabled = cur === 0; $('next').textContent = cur === Q.length - 1 ? 'Save' : 'Save and next';
    $('tabs').querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-current', i === q.s));
    $('qscroll').scrollTop = 0;
  }

  // ----- saving -----
  const pack = (ids) => ids.map((id) => ({ q: id, v: state[id].v, m: state[id].m, t: Math.round(state[id].t) }));
  async function send(method, url, ids, timeout = 15000) {
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ answers: pack(ids) }), signal: AbortSignal.timeout(timeout) });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(body.error || 'The server did not accept the answers.'), { done: body.done, status: r.status });
    return body;
  }
  function note(text, bad) { $('save').textContent = text; $('save').classList.toggle('bad', !!bad); }
  function save() {
    if (saving || finished || !dirty.size) return saving;
    const ids = [...dirty]; dirty.clear();
    saving = send('PUT', `/attempts/${D.id}/answers`, ids).then((b) => { endAt = Date.now() + b.remaining; note('Saved'); }, (e) => {
      ids.forEach((i) => dirty.add(i));
      if (e.done) { finished = true; location.replace(`/attempts/${D.id}/result`); return; }
      note(e.status === 401 ? 'You are logged out. Log in again in another tab.' : 'Not saved. Trying again.', true);
    }).finally(() => { saving = null; });
    return saving;
  }
  setInterval(() => { if (!finished) { clock(); save(); } }, 15000);
  document.addEventListener('visibilitychange', () => { if (document.hidden && !finished) { clock(); save(); } });
  addEventListener('online', () => save());

  // ----- submitting -----
  let submitting = false, retryAt = 0;
  async function submit(auto) {
    if (submitting || finished) return;
    submitting = true; $('yes').disabled = true; $('submit-error').hidden = true;
    clock(); clearTimeout(timer);
    try {
      await saving;
      const b = await send('POST', `/attempts/${D.id}/submit`, Q.map((q) => q.id).filter((id) => state[id].seen), 30000);
      finished = true; location.replace(b.url);
    } catch (e) {
      retryAt = Date.now() + 5000;
      note('Not submitted. Check your connection.', true);
      $('submit-error').textContent = auto ? 'Time is up, but the paper could not be sent. Trying again. Answers already saved are safe.' : 'The paper could not be sent. Check your connection, then submit again. Your answers are still here.';
      $('submit-error').hidden = false;
      if (auto && !$('confirm').open) $('confirm').showModal();
    } finally { submitting = false; $('yes').disabled = false; }
  }
  function tick() {
    const left = Math.max(0, Math.ceil((endAt - Date.now()) / 1000)), p = (n) => String(n).padStart(2, '0');
    $('timer').textContent = `${p(Math.floor(left / 3600))}:${p(Math.floor((left % 3600) / 60))}:${p(left % 60)}`;
    $('timer').classList.toggle('low', left <= 300);
    if (!left && Date.now() >= retryAt) submit(true);
  }
  setInterval(tick, 500); tick();

  $('prev').addEventListener('click', () => go(cur - 1));
  $('next').addEventListener('click', () => { if (cur < Q.length - 1) go(cur + 1); else { clock(); save(); } });
  $('clear').addEventListener('click', () => { change(null); show(); });
  $('mark').addEventListener('click', () => { const s = state[Q[cur].id]; s.m = !s.m; dirty.add(Q[cur].id); $('mark').setAttribute('aria-pressed', s.m); $('mark').textContent = s.m ? 'Marked for review' : 'Mark for review'; paint(cur); save(); });
  $('sheet').addEventListener('click', () => $('omr').classList.add('show'));
  $('sheet-close').addEventListener('click', () => $('omr').classList.remove('show'));
  $('submit').addEventListener('click', () => {
    const list = Q.map((q) => state[q.id]), a = list.filter(filled).length, m = list.filter((s) => s.m).length;
    $('summary').textContent = `${a} of ${Q.length} questions answered, ${Q.length - a} blank${m ? `, ${m} marked for review` : ''}.`;
    $('submit-error').hidden = true; $('confirm').showModal();
  });
  $('no').addEventListener('click', () => $('confirm').close());
  $('yes').addEventListener('click', () => submit(false));

  state[Q[0].id].seen = true; dirty.add(Q[0].id);
  rows.forEach((_, i) => paint(i)); show();
})();
