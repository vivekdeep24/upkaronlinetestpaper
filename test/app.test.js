// Needs a running MongoDB. Uses its own database, which it empties first.
const test = require('node:test');
const assert = require('node:assert/strict');
const url = process.env.TEST_MONGO_URL || 'mongodb://127.0.0.1:27017/testseries_test';
if (!/_test$/.test(url)) throw new Error('The test database name must end in _test, because the tests empty it.');
const M = require('../src/db');
const { connect, mongoose, User, Series, Plan, Question, Paper, Enrolment, Attempt } = M;
const { createApp } = require('../src/app');
const { hashPassword } = require('../src/auth');
const S = require('../src/scoring');
const imp = require('../src/import');
const U = require('../src/util');

let base, server;
class Client {
  constructor() { this.cookie = ''; }
  async req(method, path, body, headers = {}) {
    const h = { cookie: this.cookie, origin: base, ...headers };
    let b;
    if (body instanceof FormData) b = body;
    else if (headers.json) { delete h.json; h['content-type'] = 'application/json'; h.accept = 'application/json'; b = JSON.stringify(body); }
    else if (body) { h['content-type'] = 'application/x-www-form-urlencoded'; const p = new URLSearchParams(); for (const [k, v] of Object.entries(body)) for (const x of [v].flat()) p.append(k, x); b = p; }
    const r = await fetch(base + path, { method, headers: h, body: b, redirect: 'manual' });
    const set = r.headers.getSetCookie().find((c) => c.startsWith('ts_session='));
    if (set) this.cookie = set.split(';')[0];
    return { status: r.status, to: r.headers.get('location') || '', text: await r.text() };
  }
  get(p) { return this.req('GET', p); }
  post(p, b = {}) { return this.req('POST', p, b); }
  json(m, p, b) { return this.req(m, p, b, { json: true }); }
}
const admin = new Client(), a = new Client(), b = new Client(), c = new Client();
const oid = (s) => s.match(/[0-9a-f]{24}/)[0];
let series, paper, qs;

test.before(async () => {
  await connect(url);
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(mongoose.models).map((m) => m.syncIndexes()));
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  await User.create({ name: 'Admin', email: 'admin@test.local', role: 'admin', passHash: await hashPassword('admin-pass-1') });
});
test.after(async () => { server.close(); server.closeAllConnections(); await mongoose.disconnect(); });

test('marking rules', () => {
  const single = { type: 'single', answer: [2] }, multi = { type: 'multi', answer: [0, 2] }, numq = { type: 'numeric', value: 72, tolerance: 0.5 };
  assert.deepEqual([S.judge(single, [2]), S.judge(single, [1]), S.judge(single, null), S.judge(single, [])], [1, -1, 0, 0]);
  assert.deepEqual([S.judge(multi, [2, 0]), S.judge(multi, [0]), S.judge(multi, [0, 1, 2])], [1, -1, -1]);
  assert.deepEqual([S.judge(numq, '72.5'), S.judge(numq, '73'), S.judge(numq, ''), S.judge(numq, '-')], [1, -1, 0, -1]);
  assert.equal(S.judge({ type: 'single', answer: [0, 1] }, [1]), 1);
  assert.equal(U.ratio('1/3'), 1 / 3);
  assert.equal(U.toInput(U.parseIst('2027-01-05T10:00')), '2027-01-05T10:00');
  assert.throws(() => U.ratio('5'));
});

test('accounts and access', async () => {
  for (const [cl, n] of [[a, 'Asha'], [b, 'Bharat'], [c, 'Charu']]) {
    const r = await cl.post('/register', { name: n, email: `${n}@test.local`, phone: '9876543210', password: 'password-1' });
    assert.equal(r.to, '/dashboard');
  }
  assert.equal((await new Client().post('/register', { name: 'Asha', email: 'asha@test.local', phone: '9876543210', password: 'password-1' })).status, 409);
  assert.equal((await new Client().post('/login', { email: 'asha@test.local', password: 'nope' })).status, 401);
  assert.equal((await new Client().post('/login', { 'email[$ne]': 'x', 'password[$ne]': 'x' })).status, 401);
  assert.equal((await a.get('/admin')).status, 403);
  assert.match((await new Client().get('/admin')).to, /^\/login/);
  assert.equal((await a.req('POST', '/logout', {}, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await admin.post('/login', { email: 'admin@test.local', password: 'admin-pass-1' })).to, '/admin');
  const r = await new Client().post('/login', { email: 'asha@test.local', password: 'password-1', next: '//evil.example' });
  assert.equal(r.to, '/dashboard');
});

test('admin builds a set of papers', async () => {
  let r = await admin.post('/admin/series', { title: 'CSAT 2027' });
  series = oid(r.to);
  r = await admin.post(`/admin/series/${series}`, { title: 'CSAT 2027', phases: 'Phase 1\nPhase 2\nPhase 3', published: '1' });
  assert.equal(r.status, 302);

  // questions through the form
  r = await admin.post('/admin/questions', { type: 'single', subject: 'CSAT', topic: 'Percentage', text_en: 'x <script>alert(1)</script>', text_hi: 'प्रश्न', option0_en: '1', option1_en: '2', option2_en: '3', answer: '2', explanation_en: 'why' });
  assert.equal(r.status, 302, r.text);
  assert.equal((await admin.post('/admin/questions', { type: 'single', text_en: 'x', option0_en: '1', option1_en: '2' })).status, 400);
  assert.equal((await admin.post('/admin/questions', { type: 'single', text_en: 'x', option0_en: '1', option2_en: '2', answer: '0' })).status, 400);

  // questions through Excel
  const rows = [...Array(29).keys()].map((i) => imp.COLUMNS.map((k) => ({ subject: 'CSAT', topic: `T${i % 3}`, question_en: `Q${i}`, option_a_en: 'a', option_b_en: 'b', option_c_en: 'c', option_d_en: 'd', answer: 'B' })[k] || ''));
  const send = async (data) => { const f = new FormData(); f.append('file', new Blob([await imp.sheet(imp.COLUMNS, data)]), 'q.xlsx'); return admin.req('POST', '/admin/questions/import', f); };
  const bad = rows.map((x) => [...x]); bad[3][imp.COLUMNS.indexOf('answer')] = 'E';
  r = await send(bad);
  assert.equal(r.status, 400); assert.match(r.text, /Row 5/);
  assert.equal(await Question.countDocuments(), 1);
  r = await send(rows);
  assert.equal(r.status, 302, r.text);
  assert.equal(await Question.countDocuments(), 30);
  const csv = new FormData(); csv.append('file', new Blob(['question_en,option_a_en,option_b_en,answer\n"1, 2 or 3?",1/2,3,A\n']), 'q.csv');
  assert.equal((await admin.req('POST', '/admin/questions/import', csv)).status, 302);
  assert.equal((await Question.findOne({ 'text.en': '1, 2 or 3?' })).options[0].en, '1/2');

  // the builder: 3 phases x 5 papers x 2 questions, none repeated
  const form = { phases: ['0', '1', '2'], perPhase: '5', pattern: 'Test {n}', durationMin: '120', attemptsAllowed: '1', fill: '1', startsAt: '2027-01-01T10:00', gapDays: '7', openDays: '5', 'sections[0][name]': 'CSAT', 'sections[0][count]': '3', 'sections[0][marks]': '2.5', 'sections[0][negative]': '1/3', 'sections[0][subject]': 'CSAT' };
  r = await admin.post(`/admin/series/${series}/build`, form);
  assert.equal(r.status, 400); assert.match(r.text, /needs 45/); assert.equal(await Paper.countDocuments(), 0);
  r = await admin.post(`/admin/series/${series}/build`, { ...form, 'sections[0][count]': '2' });
  assert.equal(r.status, 302, r.text);
  const made = await Paper.find().sort({ order: 1 }).lean();
  assert.equal(made.length, 15);
  assert.equal(new Set(made.flatMap((p) => p.sections[0].questions.map(String))).size, 30);
  assert.equal(made[1].startsAt - made[0].startsAt, 7 * 864e5);
  assert.equal(made[0].startsAt.toISOString(), '2027-01-01T04:30:00.000Z');
});

test('taking a paper, marking and ranking', async () => {
  let r = await admin.post(`/admin/series/${series}/papers`, { title: 'Live', phase: '0' });
  paper = oid(r.to);
  assert.equal((await admin.post(`/admin/papers/${paper}/publish`)).status, 400);
  const p = await Paper.findById(paper);
  qs = await Question.insertMany([
    { subject: 'CSAT', topic: 'A', text: { en: 'one' }, options: [{ en: 'a' }, { en: 'b' }], answer: [0], explanation: { en: 'SECRET-EXPLANATION' } },
    { type: 'multi', subject: 'CSAT', topic: 'A', text: { en: 'two' }, options: [{ en: 'a' }, { en: 'b' }, { en: 'c' }], answer: [0, 2] },
    { type: 'numeric', subject: 'CSAT', topic: 'B', text: { en: 'three' }, value: 72 },
    { subject: 'CSAT', topic: 'B', text: { en: 'four' }, options: [{ en: 'a' }, { en: 'b' }], answer: [1] },
  ]);
  const q = qs.map((x) => String(x._id));
  assert.equal((await admin.post(`/admin/papers/${paper}/add`, { section: String(p.sections[0]._id), questions: q })).status, 302);
  r = await admin.post(`/admin/papers/${paper}`, { title: 'Live', phase: '0', durationMin: '60', attemptsAllowed: '2', 'sections[0][id]': String(p.sections[0]._id), 'sections[0][name]': 'CSAT', 'sections[0][marks]': '2.5', 'sections[0][negative]': '1/3' });
  assert.equal(r.status, 302, r.text);
  assert.equal((await admin.post(`/admin/papers/${paper}/publish`)).status, 302);

  // paid paper is shut until the enrolment is approved
  assert.equal((await a.post(`/papers/${paper}/start`)).status, 403);
  await admin.post(`/admin/series/${series}/plans`, { name: 'Practice', price: '1999', mrp: '5000', phases: '0', active: '1' });
  const plan = String((await Plan.findOne())._id);
  assert.equal((await a.post(`/buy/plan/${plan}`, { reference: '' })).status, 400);
  assert.equal((await a.post(`/buy/plan/${plan}`, { reference: 'UPI12345' })).status, 302);
  assert.equal((await a.post(`/buy/plan/${plan}`, { reference: 'UPI12345' })).status, 409);
  assert.equal((await a.post(`/papers/${paper}/start`)).status, 403);
  const e = await Enrolment.findOne();
  assert.equal((await a.post(`/admin/orders/${e._id}`, { status: 'active' })).status, 403);
  await admin.post(`/admin/orders/${e._id}`, { status: 'active' });
  for (const m of ['bharat', 'charu']) await admin.post('/admin/orders', { email: `${m}@test.local`, product: `plan:${plan}` });

  const start = async (cl) => { const x = await cl.post(`/papers/${paper}/start`); assert.equal(x.status, 302, x.text); return oid(x.to.split('/attempts/')[1]); };
  const A = await start(a), B = await start(b), C = await start(c);
  assert.equal(await start(a), A); // starting twice resumes
  r = await a.get(`/attempts/${A}`);
  assert.equal(r.status, 200);
  assert.doesNotMatch(r.text, /SECRET-EXPLANATION|"answer":|"value":|tolerance/);
  assert.equal((await b.get(`/attempts/${A}`)).status, 404);
  assert.equal((await a.get(`/attempts/${A}/solutions`)).to, `/attempts/${A}`);

  const save = (cl, id, answers) => cl.json('PUT', `/attempts/${id}/answers`, { answers });
  assert.equal((await save(a, A, [{ q: q[0], v: [0], t: 5 }, { q: 'bad.$key', v: [0] }, { q: '0'.repeat(24), v: [0] }])).status, 200);
  assert.deepEqual(Object.keys((await Attempt.findById(A).lean()).answers), [q[0]]);
  assert.equal((await save(b, A, [{ q: q[0], v: [1] }])).status, 404);
  // A: 3 right, 1 wrong = 7.5 - 0.83 = 6.67
  r = await a.json('POST', `/attempts/${A}/submit`, { answers: [{ q: q[1], v: [2, 0] }, { q: q[2], v: '72' }, { q: q[3], v: [0] }] });
  assert.equal(r.status, 200);
  let got = await Attempt.findById(A).lean();
  assert.deepEqual([got.score, got.maxScore, got.correct, got.wrong, got.blank], [6.67, 10, 3, 1, 0]);
  assert.equal((await save(a, A, [{ q: q[3], v: [1] }])).status, 409);
  // B: 4 right. C: 1 right, rest blank
  await b.json('POST', `/attempts/${B}/submit`, { answers: [{ q: q[0], v: [0] }, { q: q[1], v: [0, 2] }, { q: q[2], v: '72.0' }, { q: q[3], v: [1] }] });
  await c.json('POST', `/attempts/${C}/submit`, { answers: [{ q: q[3], v: [1] }] });
  assert.deepEqual((await S.leaderboard(new mongoose.Types.ObjectId(paper))).map((x) => [x.rank, x.user.name, x.score]), [[1, 'Bharat', 10], [2, 'Asha', 6.67], [3, 'Charu', 2.5]]);
  const rk = await S.rankOf(await Attempt.findById(A).lean());
  assert.deepEqual([rk.rank, rk.total, rk.percentile], [2, 3, 66.67]);

  for (const u of [`/attempts/${A}/result`, `/attempts/${A}/solutions`, `/papers/${paper}/ranking`, '/series/csat-2027/ranking', '/series/csat-2027', '/dashboard', '/my-tests', '/progress', '/orders', `/papers/${paper}`, '/', '/account']) assert.equal((await a.get(u)).status, 200, u);
  assert.match((await a.get(`/attempts/${A}/solutions`)).text, /SECRET-EXPLANATION/);
  assert.equal((await b.get(`/attempts/${A}/result`)).status, 404);

  // a second attempt is allowed but never changes the ranking
  const A2 = await start(a);
  await a.json('POST', `/attempts/${A2}/submit`, { answers: [{ q: q[0], v: [0] }, { q: q[1], v: [0, 2] }, { q: q[2], v: '72' }, { q: q[3], v: [1] }] });
  assert.equal((await S.leaderboard(new mongoose.Types.ObjectId(paper)))[1].score, 6.67);
  assert.equal((await a.post(`/papers/${paper}/start`)).status, 403);
});

test('correcting a key marks the results again', async () => {
  const q = String(qs[3]._id);
  assert.equal((await admin.post(`/admin/papers/${paper}/remove`, { question: q })).status, 400);
  assert.equal((await admin.post(`/admin/questions/${q}`, { type: 'numeric', value: '3', text_en: 'four' })).status, 400);
  const r = await admin.post(`/admin/questions/${q}`, { type: 'single', subject: 'CSAT', topic: 'B', text_en: 'four', option0_en: 'a', option1_en: 'b', answer: '0' });
  assert.equal(r.status, 302, r.text);
  assert.deepEqual((await S.leaderboard(new mongoose.Types.ObjectId(paper))).map((x) => [x.user.name, x.score]), [['Asha', 10], ['Bharat', 6.67], ['Charu', -0.83]]);
});

test('time limit, windows and late answers', async () => {
  const p = await Paper.findById(paper).lean(), uid = (await User.findOne({ email: 'charu@test.local' }))._id, q = String(qs[0]._id);
  const old = await Attempt.create({ user: uid, paper: p._id, series: p.series, no: 2, startedAt: Date.now() - 4e6, expiresAt: Date.now() - 4e5, answers: { [q]: { v: [0], t: 9 } } });
  assert.equal((await c.json('PUT', `/attempts/${old._id}/answers`, { answers: [{ q, v: [1] }] })).status, 409);
  await S.sweep();
  const done = await Attempt.findById(old._id).lean();
  assert.deepEqual([done.status, done.auto, done.score, done.timeTaken], ['done', true, 2.5, 3600]);

  const series2 = await Series.create({ title: 'W', slug: 'w', published: true });
  const mk = (x) => Paper.create({ series: series2._id, title: 'W', free: true, published: true, sections: [{ marks: 1, questions: [qs[0]._id] }], ...x });
  const soon = await mk({ startsAt: Date.now() + 1e6 }), shut = await mk({ endsAt: Date.now() - 1e6 }), hidden = await mk({ published: false }), hold = await mk({ endsAt: Date.now() + 1e6, showSolutions: 'end' });
  assert.equal((await a.post(`/papers/${soon._id}/start`)).status, 403);
  assert.equal((await a.post(`/papers/${shut._id}/start`)).status, 403);
  assert.equal((await a.post(`/papers/${hidden._id}/start`)).status, 404);
  const h = oid((await a.post(`/papers/${hold._id}/start`)).to);
  await a.json('POST', `/attempts/${h}/submit`, { answers: [] });
  assert.equal((await a.get(`/attempts/${h}/solutions`)).status, 403);
  assert.equal((await a.get(`/attempts/${h}/result`)).status, 200);
});

test('every admin page opens, and student text is escaped', async () => {
  const q = String((await Question.findOne({ 'text.en': /script/ }))._id), p = String((await Paper.findOne({ title: 'Test 1' }))._id);
  for (const u of ['', '/series', `/series/${series}`, `/series/${series}/build`, `/papers/${paper}`, `/papers/${p}`, `/papers/${paper}/preview`, `/papers/${paper}/results`, `/papers/${paper}/results.xlsx`, '/questions', '/questions?q=(&page=1', `/questions?paper=${p}&section=${'a'.repeat(24)}`, '/questions/new', '/questions/import', '/questions/template.xlsx', `/questions/${q}`, '/orders', '/orders?status=active', '/orders/export.xlsx', '/students?q=asha', `/students/${(await User.findOne({ email: 'asha@test.local' }))._id}`, '/students/export.xlsx', '/questions/export.xlsx', '/papers', '/papers?kind=quiz', '/doubts', '/reports', '/reports?days=7', '/staff', '/activity', '/settings', ...require('../src/modules').flatMap((m) => [`/content/${m.key}`, `/content/${m.key}/new`])]) {
    const r = await admin.get(`/admin${u}`);
    assert.equal(r.status, 200, u);
    assert.doesNotMatch(r.text, /<script>alert/, u);
  }
  assert.doesNotMatch((await admin.get('/admin/reports')).text, /No tests were taken/);
  assert.equal((await admin.get('/admin/papers/xyz')).status, 404);
  const img = new FormData(); for (const [k, v] of Object.entries({ type: 'single', text_en: 'pic', option0_en: 'a', option1_en: 'b', answer: '0' })) img.append(k, v);
  img.append('image', new Blob(['<svg onload=alert(1)>']), 'x.png');
  assert.equal((await admin.req('POST', '/admin/questions', img)).status, 400);
});

test('an admin can block a student and delete an attempt', async () => {
  const at = await Attempt.findOne({ paper, no: 1 }).sort({ score: -1 }).lean(); // Asha, who has two attempts
  await admin.post(`/admin/attempts/${at._id}/delete`);
  assert.equal((await Attempt.find({ paper, user: at.user }).lean()).map((x) => x.no).join(), '1');
  const u = await User.findOne({ email: 'bharat@test.local' });
  await admin.post(`/admin/students/${u._id}`, { action: 'block' });
  assert.match((await b.get('/dashboard')).to, /^\/login/);
});

test('passes, coupons and single papers', async () => {
  const add = (key, v) => admin.post(`/admin/content/${key}`, { active: '1', ...v });
  assert.equal((await add('passes', { name: 'Year Pass', days: '365', price: '1000', mrp: '2000', features: 'One\nTwo' })).status, 302);
  assert.equal((await add('coupons', { code: 'save20', kind: 'percent', value: '20', maxDiscount: '150', perUser: '1', maxUses: '0' })).status, 302);
  assert.equal((await add('coupons', { code: 'SAVE20', kind: 'flat', value: '5' })).status, 409);
  assert.equal((await add('coupons', { code: 'TOOBIG', kind: 'percent', value: '120' })).status, 400);
  const pass = await M.Pass.findOne();
  let r = await admin.post('/admin/papers', { kind: 'live', title: 'Paid live' });
  const pid = oid(r.to), p = await Paper.findById(pid);
  await admin.post(`/admin/papers/${pid}/add`, { section: String(p.sections[0]._id), questions: String(qs[0]._id) });
  await Paper.updateOne({ _id: pid }, { $set: { published: true, free: false } });
  assert.equal((await c.post(`/papers/${pid}/start`)).status, 403);

  assert.match((await c.get(`/buy/pass/${pass._id}?coupon=SAVE20`)).text, /850/); // 20% is 200, capped at 150
  assert.match((await c.get(`/buy/pass/${pass._id}?coupon=NOPE`)).text, /not valid/);
  assert.equal((await c.post(`/buy/pass/${pass._id}`, { coupon: 'save20', reference: '' })).status, 400);
  assert.equal((await c.post(`/buy/pass/${pass._id}`, { coupon: 'save20', reference: 'UPI999' })).status, 302);
  const o = await Enrolment.findOne({ kind: 'pass' });
  assert.deepEqual([o.price, o.listPrice, o.coupon, o.status], [850, 1000, 'SAVE20', 'pending']);
  assert.equal((await c.post(`/papers/${pid}/start`)).status, 403);
  await admin.post(`/admin/orders/${o._id}`, { status: 'active' });
  assert.equal((await c.post(`/papers/${pid}/start`)).status, 302);
  assert.equal((await c.post(`/buy/plan/${(await Plan.findOne())._id}`, { coupon: 'SAVE20', reference: 'UPI998' })).status, 400); // one use each
  await Enrolment.updateOne({ _id: o._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  await Attempt.deleteMany({ paper: pid });
  assert.equal((await c.post(`/papers/${pid}/start`)).status, 403); // the pass has run out
  assert.equal((await admin.post(`/admin/content/passes/${pass._id}/delete`)).status, 400); // still used by an order
});

test('practice never opens the key of a paper', async () => {
  const inPaper = String(qs[0]._id), [free] = await Question.insertMany([{ subject: 'Maths', topic: 'P', text: { en: 'practise me' }, options: [{ en: 'a' }, { en: 'b' }], answer: [1], explanation: { en: 'WHY-B' } }]);
  await admin.post('/admin/questions/bulk', { action: 'practice-on', questions: [inPaper, String(free._id)] });
  assert.equal((await Question.findById(inPaper)).practice, false);
  assert.equal((await a.json('POST', '/practice/answer', { q: inPaper, v: [0] })).status, 404);
  const page = await a.get('/practice/start?subject=Maths&topic=P');
  assert.equal(page.status, 200); assert.doesNotMatch(page.text, /WHY-B|"answer"/);
  const r = JSON.parse((await a.json('POST', '/practice/answer', { q: String(free._id), v: [1] })).text);
  assert.deepEqual([r.r, r.answer, r.explanation.en], [1, [1], 'WHY-B']);
  const p = await Paper.findOne({ title: 'Test 2' });
  assert.equal((await admin.post(`/admin/papers/${p._id}/add`, { section: String(p.sections[0]._id), questions: String(free._id) })).status, 400);
});

test('bookmarks and doubts need open answers', async () => {
  const [hiddenQ] = await Question.insertMany([{ text: { en: 'unseen' }, options: [{ en: 'a' }, { en: 'b' }], answer: [1] }]), q = String(qs[1]._id);
  assert.equal((await a.json('POST', `/bookmarks/${hiddenQ._id}`, {})).status, 403);
  assert.equal((await a.post('/doubts', { question: String(hiddenQ._id), text: 'Tell me the answer' })).status, 403);
  assert.deepEqual(JSON.parse((await a.json('POST', `/bookmarks/${q}`, {})).text), { saved: true });
  assert.match((await a.get('/saved')).text, /two/);
  assert.equal((await a.post('/doubts', { question: q, kind: 'error', text: 'Option C looks <b>wrong</b>' })).status, 302);
  const d = await M.Doubt.findOne();
  assert.match((await admin.get('/admin/doubts')).text, /&lt;b&gt;wrong/);
  await admin.post(`/admin/doubts/${d._id}`, { reply: 'It is right.' });
  assert.match((await a.get('/doubts')).text, /It is right\./);
  assert.match((await a.get('/inbox')).text, /repl/i);
  assert.doesNotMatch((await c.get('/doubts')).text, /It is right\./);
});

test('content modules, notes for pass holders and switched-off modules', async () => {
  const add = (key, v) => admin.post(`/admin/content/${key}`, { active: '1', ...v });
  await add('categories', { name: 'SSC', icon: 'briefcase' });
  const cat = await M.Category.findOne();
  assert.equal((await add('exams', { name: 'SSC CGL' })).status, 400); // no category
  assert.equal((await add('exams', { name: 'SSC CGL', category: String(cat._id), about: 'Hi <img src=x onerror=alert(1)>' })).status, 302);
  assert.equal((await admin.post(`/admin/content/categories/${cat._id}/delete`)).status, 400);
  let r = await a.get('/exams/ssc-cgl');
  assert.equal(r.status, 200); assert.doesNotMatch(r.text, /<img src=x/);
  assert.match((await a.get('/')).text, /SSC CGL/);

  const pdf = (body) => { const f = new FormData(); for (const [k, v] of Object.entries({ title: 'Paid note', subject: 'Maths', active: '1', body: 'PAID-TEXT' })) f.append(k, v); f.append('file', new Blob([body], { type: 'application/pdf' }), 'n.pdf'); return admin.req('POST', '/admin/content/notes', f); };
  assert.equal((await pdf('<html>')).status, 400);
  assert.equal((await pdf('%PDF-1.4 test')).status, 302);
  const n = await M.Note.findOne();
  try {
    r = await a.get(`/notes/${n._id}`);
    assert.equal(r.status, 200); assert.doesNotMatch(r.text, /PAID-TEXT/);
    assert.equal((await a.get(`/notes/${n._id}/file`)).status, 403);
    assert.equal((await admin.get(`/notes/${n._id}/file`)).status, 200);
  } finally { require('fs').rmSync(require('path').join(require('../src/files').FILES, require('path').basename(n.file))); }
  assert.equal((await add('classes', { title: 'Paid class', startsAt: '2099-01-01T10:00', link: 'https://meet.example/SECRET' })).status, 302);
  assert.doesNotMatch((await a.get('/classes')).text, /SECRET/);
  await add('announcements', { title: 'Hello', place: 'both', link: 'javascript:alert(1)' });
  assert.doesNotMatch((await a.get('/')).text, /javascript:/);

  for (const u of ['/exams', '/test-series', '/live-tests', '/quizzes', '/previous-papers', '/pass', '/practice', '/notes', '/current-affairs', '/classes', '/books', '/search?q=ssc', '/saved', '/doubts', '/inbox']) assert.equal((await a.get(u)).status, 200, u);
  for (const u of ['/', '/exams', '/test-series', '/pass', '/practice', '/notes', '/classes', '/search?q=(']) assert.equal((await new Client().get(u)).status, 200, u);
  await M.Setting.updateOne({ _id: 'site' }, { $set: { hidden: ['books'] } }, { upsert: true });
  require('../src/site').refresh();
  assert.equal((await a.get('/books')).status, 404);
  assert.doesNotMatch((await a.get('/')).text, /href="\/books"/);
});

test('staff roles open only their own part of the admin', async () => {
  await User.create({ name: 'Ed', email: 'ed@test.local', role: 'editor', passHash: await hashPassword('editor-pass') });
  await User.create({ name: 'Su', email: 'su@test.local', role: 'support', passHash: await hashPassword('support-pass') });
  const ed = new Client(), su = new Client();
  await ed.post('/login', { email: 'ed@test.local', password: 'editor-pass' });
  await su.post('/login', { email: 'su@test.local', password: 'support-pass' });
  const codes = async (cl, list) => Promise.all(list.map(async (u) => (await cl.get(`/admin${u}`)).status));
  const pages = ['', '/questions', '/content/notes', '/orders', '/students', '/content/coupons', '/staff', '/settings', '/reports', '/activity'];
  assert.deepEqual(await codes(ed, pages), [200, 200, 200, 403, 403, 403, 403, 403, 403, 403]);
  assert.deepEqual(await codes(su, pages), [200, 403, 403, 200, 200, 403, 403, 403, 403, 403]);
  assert.equal((await su.post('/admin/questions/bulk', { action: 'delete', questions: String(qs[0]._id) })).status, 403);
  assert.ok(await M.Log.countDocuments());
});
