const express = require('express');
const { User, Series, Plan, Paper, Enrolment, Attempt, Session, Pass, Exam, Article, Faq, Testimonial, Bookmark, Doubt } = require('../db');
const auth = require('../auth');
const S = require('../scoring');
const { rights, mayOpen, windowState, solutionsOpen, count, total, openPaper, valid } = require('../access');
const { priceWith } = require('../coupons');
const { fail, str, arr, id, round2 } = require('../util');

const r = express.Router();
const { needUser } = auth;

// Adds what a paper card shows: is it open, may I take it, my attempts.
async function dress(req, papers) {
  const [me, mine] = await Promise.all([rights(req.user), req.user ? Attempt.find({ user: req.user._id, paper: { $in: papers.map((p) => p._id) } }).select('-answers -results').sort({ no: 1 }).lean() : []]);
  for (const p of papers) { p.allowed = mayOpen(me, p); p.window = windowState(p); p.attempts = mine.filter((a) => String(a.paper) === String(p._id)); }
  return papers;
}
async function seriesCards(filter, limit = 100) {
  const list = await Series.find({ ...filter, published: true }).sort({ popular: -1, createdAt: -1 }).limit(limit).populate('examRef', 'name slug category').lean();
  const papers = await Paper.find({ series: { $in: list.map((s) => s._id) }, published: true }).select('series free sections.questions kind').lean();
  const plans = await Plan.find({ series: { $in: list.map((s) => s._id) }, active: true }).select('series price').lean();
  for (const s of list) {
    const own = papers.filter((p) => String(p.series) === String(s._id)), prices = plans.filter((p) => String(p.series) === String(s._id)).map((p) => p.price);
    s.n = own.length; s.freeN = own.filter((p) => p.free).length; s.questionsN = own.reduce((n, p) => n + count(p), 0); s.from = prices.length ? Math.min(...prices) : null;
  }
  return list;
}
r.dress = dress;
r.seriesCards = seriesCards;

// ---------- public pages ----------
r.get('/', async (req, res) => {
  const now = new Date(), single = { series: null, published: true };
  const [series, live, quizzes, passes, articles, faqs, people] = await Promise.all([
    seriesCards({}, 6),
    Paper.find({ published: true, kind: 'live', $or: [{ endsAt: null }, { endsAt: { $gt: now } }] }).sort({ startsAt: 1 }).limit(3).populate('exam', 'name slug').lean(),
    Paper.find({ ...single, kind: 'quiz', $and: [{ $or: [{ startsAt: null }, { startsAt: { $lte: now } }] }, { $or: [{ endsAt: null }, { endsAt: { $gt: now } }] }] }).sort({ createdAt: -1 }).limit(4).populate('exam', 'name slug').lean(),
    Pass.find({ active: true }).sort({ order: 1, price: 1 }).lean(), Article.find({ active: true, date: { $lte: now } }).select('-body').sort({ date: -1 }).limit(5).populate('exam', 'name').lean(),
    Faq.find({ active: true }).sort({ order: 1 }).limit(12).lean(), Testimonial.find({ active: true }).sort({ order: 1 }).limit(6).lean(),
  ]);
  const free = await Paper.find({ published: true, free: true, kind: { $in: ['mock', 'sectional'] } }).sort({ createdAt: 1 }).limit(20).populate('series', 'published').lean();
  await dress(req, [...live, ...quizzes]);
  res.render('home', { title: res.locals.site.siteName, series, live, quizzes, passes, articles, faqs, people, free: free.find((p) => windowState(p) === 'open' && (!p.series || p.series.published)), count, total });
});

r.get('/login', (req, res) => (req.user ? res.redirect('/dashboard') : res.render('login', { title: 'Log in', next: auth.safeNext(req.query.next), error: '', email: '' })));
r.post('/login', async (req, res) => {
  const email = str(req.body?.email, 200).toLowerCase();
  const next = auth.safeNext(req.body?.next);
  const again = (status, error) => res.status(status).render('login', { title: 'Log in', next, error, email });
  const key = `login:${req.ip}:${email}`;
  if (auth.limited(key)) return again(429, 'Too many tries. Wait 15 minutes, then log in again.');
  const user = await User.findOne({ email }).lean();
  const good = await auth.checkPassword(typeof req.body?.password === 'string' ? req.body.password : '', user?.passHash);
  if (!good) return again(401, 'The email or password is wrong.');
  if (user.blocked) return again(403, 'This account is blocked. Contact support.');
  auth.clearLimit(key);
  await auth.signIn(res, user);
  res.redirect(next || (auth.isStaff(user) ? '/admin' : '/dashboard'));
});

r.get('/register', (req, res) => (req.user ? res.redirect('/dashboard') : res.render('register', { title: 'Create account', next: auth.safeNext(req.query.next), error: '', v: {} })));
r.post('/register', async (req, res) => {
  const b = req.body || {};
  const v = { name: str(b.name, 80), email: str(b.email, 200).toLowerCase(), phone: str(b.phone, 20), exam: str(b.exam, 24) };
  const next = auth.safeNext(b.next);
  const again = (status, error) => res.status(status).render('register', { title: 'Create account', next, error, v });
  if (auth.limited(`register:${req.ip}`, 100, 3600_000)) return again(429, 'Too many sign ups from this network. Try again in an hour.');
  if (v.name.length < 2) return again(400, 'Enter your full name.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email)) return again(400, 'Enter a valid email address.');
  if (!/^[6-9]\d{9}$/.test(v.phone)) return again(400, 'Enter a 10-digit mobile number.');
  if (typeof b.password !== 'string' || b.password.length < 8) return again(400, 'Use a password of at least 8 characters.');
  const exam = res.locals.exams.find((e) => String(e._id) === v.exam);
  let user;
  try { user = await User.create({ ...v, exam: exam?._id, passHash: await auth.hashPassword(b.password) }); } catch (e) {
    if (e.code === 11000) return again(409, 'An account with this email exists. Log in instead.');
    throw e;
  }
  await auth.signIn(res, user);
  res.redirect(next || '/dashboard');
});
r.post('/logout', async (req, res) => { await auth.signOut(req, res); res.redirect('/'); });

r.get('/series/:slug', async (req, res) => {
  const series = await Series.findOne({ slug: str(req.params.slug, 80), published: true }).populate('examRef', 'name slug').lean();
  if (!series) fail(404, 'This test series is not available.');
  const [plans, papers, me, pending, passes] = await Promise.all([
    Plan.find({ series: series._id, active: true }).sort({ price: 1 }).lean(),
    Paper.find({ series: series._id, published: true }).sort({ phase: 1, order: 1, createdAt: 1 }).lean(),
    rights(req.user), req.user ? Enrolment.find({ user: req.user._id, series: series._id, status: 'pending' }).lean() : [], Pass.find({ active: true }).sort({ price: 1 }).limit(1).lean(),
  ]);
  await dress(req, papers);
  res.render('series', { title: series.title, series, plans, papers, pass: me.pass, passFrom: passes[0], phases: me.phases.get(String(series._id)) || new Set(), pending, count, total });
});

// ---------- buying a pass or a plan ----------
async function product(req) {
  const kind = req.params.kind === 'pass' ? 'pass' : req.params.kind === 'plan' ? 'plan' : fail(404, 'That page does not exist.');
  const x = kind === 'pass' ? await Pass.findOne({ _id: id(req.params.id), active: true }).lean() : await Plan.findOne({ _id: id(req.params.id), active: true }).populate('series').lean();
  if (!x || (kind === 'plan' && !x.series?.published)) fail(404, 'This is no longer on sale.');
  return { kind, x };
}
r.get('/plans/:id/enrol', (req, res) => res.redirect(`/buy/plan/${str(req.params.id, 24)}`));
r.get('/buy/:kind/:id', needUser, async (req, res) => {
  const { kind, x } = await product(req);
  let deal = { price: x.price, discount: 0, coupon: '' }, error = '';
  const typed = str(req.query.coupon, 30);
  if (typed) try { deal = await priceWith(typed, kind, x.price, req.user._id); } catch (e) { if (e.status !== 400) throw e; error = e.message; }
  res.render('buy', { title: `Buy ${x.name}`, kind, x, deal, typed, error });
});
r.post('/buy/:kind/:id', needUser, async (req, res) => {
  const { kind, x } = await product(req);
  const deal = await priceWith(req.body?.coupon, kind, x.price, req.user._id), free = !(deal.price > 0), reference = str(req.body?.reference, 100);
  if (!free && reference.length < 4) fail(400, 'Enter the transaction reference of your payment.');
  const open = await Enrolment.findOne({ user: req.user._id, [kind]: x._id, $or: [{ status: 'pending' }, valid()] }).lean();
  if (open) fail(409, open.status === 'pending' ? 'We already have your order and are checking the payment.' : 'You already have this.');
  await Enrolment.create({
    kind, user: req.user._id, [kind]: x._id, series: x.series?._id, planName: x.name, phases: x.phases || [], price: deal.price, listPrice: x.price, coupon: deal.coupon, reference,
    status: free ? 'active' : 'pending', expiresAt: free ? new Date(Date.now() + (kind === 'pass' ? x.days : x.validityDays) * 864e5) : undefined,
  });
  res.redirect(`/orders?ok=${encodeURIComponent(free ? 'Done. Your papers are open.' : 'Order sent. Your papers open once we confirm the payment.')}`);
});
r.get('/orders', needUser, async (req, res) => res.render('orders', { title: 'My orders', list: await Enrolment.find({ user: req.user._id }).populate('series', 'title slug').sort({ _id: -1 }).lean() }));

// ---------- student ----------
r.get('/dashboard', needUser, async (req, res) => {
  const now = new Date(), exam = req.user.exam;
  const [me, running, done, live, series, quizzes, orders] = await Promise.all([
    rights(req.user), Attempt.find({ user: req.user._id, status: 'running', expiresAt: { $gt: now } }).populate('paper', 'title').lean(),
    Attempt.find({ user: req.user._id, status: 'done', score: { $ne: null } }).select('-answers -results').sort({ submittedAt: -1 }).limit(5).populate('paper', 'title').lean(),
    Paper.find({ published: true, kind: 'live', endsAt: { $gt: now } }).sort({ startsAt: 1 }).limit(3).populate('exam', 'name slug').lean(),
    seriesCards(exam ? { examRef: exam } : {}, 4), Paper.find({ published: true, series: null, kind: 'quiz', ...(exam ? { exam: { $in: [exam, null] } } : {}) }).sort({ createdAt: -1 }).limit(3).populate('exam', 'name slug').lean(),
    Enrolment.find({ user: req.user._id, series: { $ne: null }, ...valid() }).populate('series', 'title slug published').lean(),
  ]);
  await dress(req, [...live, ...quizzes]);
  const [sum] = await Attempt.aggregate([{ $match: { user: req.user._id, status: 'done', score: { $ne: null } } }, { $group: { _id: null, n: { $sum: 1 }, c: { $sum: '$correct' }, w: { $sum: '$wrong' }, t: { $sum: '$timeTaken' } } }]);
  res.render('dashboard', { title: 'Home', side: true, me, running: running.filter((a) => a.paper), done: done.filter((a) => a.paper), live, series, quizzes, plans: orders.filter((o) => o.series?.published), sum, count, total, goal: res.locals.exams.find((e) => String(e._id) === String(exam)) });
});
r.get('/my-tests', needUser, async (req, res) => {
  const attempts = await Attempt.find({ user: req.user._id }).select('-answers -results').populate('paper', 'title kind').sort({ startedAt: -1 }).limit(300).lean();
  res.render('my-tests', { title: 'My tests', side: true, attempts: attempts.filter((a) => a.paper) });
});
r.get('/progress', needUser, async (req, res) => {
  const done = await Attempt.find({ user: req.user._id, status: 'done', score: { $ne: null }, maxScore: { $gt: 0 } }).select('paper score maxScore submittedAt correct wrong timeTaken').sort({ submittedAt: -1 }).limit(15).populate('paper', 'title').lean();
  const topics = await Attempt.aggregate([
    { $match: { user: req.user._id, status: 'done' } }, { $sort: { submittedAt: -1 } }, { $limit: 100 }, { $unwind: '$results' },
    { $group: { _id: '$results.q', right: { $sum: { $cond: [{ $eq: ['$results.r', 1] }, 1, 0] } }, wrong: { $sum: { $cond: [{ $eq: ['$results.r', -1] }, 1, 0] } }, n: { $sum: 1 }, t: { $sum: '$results.t' } } },
    { $lookup: { from: 'questions', localField: '_id', foreignField: '_id', as: 'q' } }, { $unwind: '$q' },
    { $group: { _id: { s: '$q.subject', t: '$q.topic' }, right: { $sum: '$right' }, wrong: { $sum: '$wrong' }, n: { $sum: '$n' }, t: { $sum: '$t' } } }, { $sort: { n: -1 } }, { $limit: 60 },
  ]);
  res.render('progress', { title: 'My progress', side: true, done: done.filter((a) => a.paper).reverse(), topics: topics.map((t) => ({ name: t._id.t || t._id.s, subject: t._id.s, ...t, acc: t.right + t.wrong ? Math.round((t.right / (t.right + t.wrong)) * 100) : null })) });
});
r.post('/account', needUser, async (req, res) => {
  const b = req.body || {}, name = str(b.name, 80), phone = str(b.phone, 20), exam = res.locals.exams.find((e) => String(e._id) === str(b.exam, 24));
  if (name.length < 2) fail(400, 'Enter your full name.');
  if (phone && !/^[6-9]\d{9}$/.test(phone)) fail(400, 'Enter a 10-digit mobile number.');
  await User.updateOne({ _id: req.user._id }, exam ? { $set: { name, phone, exam: exam._id } } : { $set: { name, phone }, $unset: { exam: 1 } });
  res.redirect(`/account?ok=${encodeURIComponent('Details saved.')}`);
});
r.get('/account', needUser, (req, res) => res.render('account', { title: 'Account', side: true }));
r.post('/account/password', needUser, async (req, res) => {
  const b = req.body || {};
  if (auth.limited(`pw:${req.user._id}`)) fail(429, 'Too many tries. Wait 15 minutes, then try again.');
  if (typeof b.password !== 'string' || b.password.length < 8) fail(400, 'Use a password of at least 8 characters.');
  if (!(await auth.checkPassword(typeof b.current === 'string' ? b.current : '', req.user.passHash))) fail(400, 'Your current password is wrong.');
  await User.updateOne({ _id: req.user._id }, { $set: { passHash: await auth.hashPassword(b.password) } });
  await Session.deleteMany({ user: req.user._id });
  await auth.signIn(res, req.user);
  res.redirect(`/account?ok=${encodeURIComponent('Password changed. Other devices have been logged out.')}`);
});

// ---------- taking a paper ----------
r.get('/papers/:id', needUser, async (req, res) => {
  const { paper, series, allowed } = await openPaper(req);
  const attempts = await Attempt.find({ user: req.user._id, paper: paper._id }).select('-answers -results').sort({ no: 1 }).lean();
  res.render('paper', { title: paper.title, paper, series, allowed, attempts, window: windowState(paper), count, total });
});
r.post('/papers/:id/start', needUser, async (req, res) => {
  const { paper, allowed } = await openPaper(req);
  if (!allowed) fail(403, 'This paper needs a pass or a plan. Buy one to open it.');
  const last = await Attempt.findOne({ user: req.user._id, paper: paper._id }).sort({ no: -1 }).lean();
  if (last?.status === 'running') return res.redirect(`/attempts/${last._id}`);
  const state = windowState(paper);
  if (state === 'soon') fail(403, 'This paper has not opened yet.');
  if (state === 'closed') fail(403, 'This paper has closed.');
  if (last && last.no >= paper.attemptsAllowed) fail(403, 'You have used all your attempts for this paper.');
  const now = Date.now();
  try {
    const a = await Attempt.create({ user: req.user._id, paper: paper._id, series: paper.series, no: (last?.no || 0) + 1, startedAt: now, expiresAt: now + paper.durationMin * 60000 });
    res.redirect(`/attempts/${a._id}`);
  } catch (e) {
    if (e.code !== 11000) throw e; // a double click started it already
    const a = await Attempt.findOne({ user: req.user._id, paper: paper._id }).sort({ no: -1 }).lean();
    res.redirect(`/attempts/${a._id}`);
  }
});

async function myAttempt(req) {
  const a = await Attempt.findById(id(req.params.id)).lean();
  if (!a || (String(a.user) !== String(req.user._id) && !auth.can(req.user, 'attempts'))) fail(404, 'That page does not exist.');
  return a;
}
const mine = (req, a) => { if (String(a.user) !== String(req.user._id)) fail(403, 'Only the student can change this attempt.'); };
const late = (a) => Date.now() > a.expiresAt.getTime() + S.GRACE_MS;

r.get('/attempts/:id', needUser, async (req, res) => {
  let a = await myAttempt(req);
  if (a.status === 'running' && Date.now() >= a.expiresAt.getTime()) a = await S.finish(a._id, true);
  if (a.status === 'done') return res.redirect(`/attempts/${a._id}/result`);
  mine(req, a);
  const paper = await Paper.findById(a.paper).lean();
  const qs = await S.paperQuestions(paper);
  let n = 0;
  const data = {
    id: String(a._id), remaining: a.expiresAt - Date.now(), answers: a.answers || {},
    sections: paper.sections.filter((s) => s.questions.length).map((s) => ({ name: s.name, marks: s.marks, negative: round2(s.marks * s.negative) })),
    questions: paper.sections.filter((s) => s.questions.length).flatMap((s, si) => s.questions.map((q) => qs.get(String(q))).filter(Boolean).map((q) => ({
      // The answer key is never sent while the paper is running.
      id: String(q._id), n: ++n, s: si, type: q.type, passage: q.passage, text: q.text, image: q.image, options: q.options,
    }))),
  };
  res.render('exam', { title: paper.title, paper, data });
});

// Turn what the browser sent into safe $set fields.
function cleanAnswers(paper, a, list) {
  const known = new Set(paper.sections.flatMap((s) => s.questions.map(String)));
  const maxT = Math.ceil((Date.now() - a.startedAt.getTime()) / 1000) + 5;
  const set = {};
  for (const e of arr(list).slice(0, 500)) {
    const q = str(e?.q, 24);
    if (!known.has(q)) continue;
    let v = null;
    if (Array.isArray(e.v)) v = [...new Set(e.v.filter((x) => Number.isInteger(x) && x >= 0 && x < 8))];
    else if (typeof e.v === 'string') v = e.v.trim().slice(0, 30);
    set[`answers.${q}`] = { v: v && v.length ? v : null, m: !!e.m, t: Math.min(maxT, Math.max(0, Math.round(Number(e.t) || 0))) };
  }
  return set;
}
r.put('/attempts/:id/answers', needUser, async (req, res) => {
  const a = await myAttempt(req);
  mine(req, a);
  if (a.status !== 'running' || late(a)) return res.status(409).json({ error: 'This paper has already been submitted.', done: true });
  const set = cleanAnswers(await Paper.findById(a.paper).lean(), a, req.body?.answers);
  if (Object.keys(set).length) {
    const u = await Attempt.updateOne({ _id: a._id, status: 'running' }, { $set: set });
    if (!u.matchedCount) return res.status(409).json({ error: 'This paper has already been submitted.', done: true });
  }
  res.json({ ok: true, remaining: a.expiresAt - Date.now() });
});
r.post('/attempts/:id/submit', needUser, async (req, res) => {
  const a = await myAttempt(req);
  mine(req, a);
  if (a.status === 'running') {
    if (!late(a)) {
      const set = cleanAnswers(await Paper.findById(a.paper).lean(), a, req.body?.answers);
      if (Object.keys(set).length) await Attempt.updateOne({ _id: a._id, status: 'running' }, { $set: set });
    }
    await S.finish(a._id, Date.now() >= a.expiresAt.getTime());
  }
  res.json({ ok: true, url: `/attempts/${a._id}/result` });
});

// ---------- after the paper ----------
async function finished(req) {
  let a = await myAttempt(req);
  if (a.status === 'running' && Date.now() < a.expiresAt.getTime()) return { a, running: true };
  if (a.status === 'running' || a.score == null) a = await S.finish(a._id, true);
  const paper = await Paper.findById(a.paper).lean();
  const [series, qs, stats] = await Promise.all([Series.findById(a.series).lean(), S.paperQuestions(paper), S.paperStats(a.paper)]);
  return { a, paper, series, qs, stats, open: solutionsOpen(paper) || auth.can(req.user, 'attempts') };
}
function breakdown(items) {
  const m = new Map();
  for (const it of items) {
    const g = m.get(it.key) || { name: it.key, total: 0, correct: 0, wrong: 0, blank: 0, score: 0, max: 0, time: 0 };
    g.total++; g[it.r === 1 ? 'correct' : it.r === -1 ? 'wrong' : 'blank']++;
    g.score += it.r === 1 ? it.marks : it.r === -1 ? -it.marks * it.negative : 0;
    g.max += it.marks; g.time += it.t;
    m.set(it.key, g);
  }
  return [...m.values()].map((g) => ({ ...g, score: round2(g.score), max: round2(g.max), accuracy: g.correct + g.wrong ? Math.round((g.correct / (g.correct + g.wrong)) * 100) : null }));
}
r.get('/attempts/:id/result', needUser, async (req, res) => {
  const f = await finished(req);
  if (f.running) return res.redirect(`/attempts/${req.params.id}`);
  const { a, paper, qs, stats } = f;
  const res1 = new Map(a.results.map((x) => [String(x.q), x]));
  const items = paper.sections.flatMap((s) => s.questions.map((q) => {
    const x = res1.get(String(q)), k = qs.get(String(q));
    return x && k && { section: s.name, topic: k.topic || k.subject, difficulty: k.difficulty, r: x.r, t: x.t, marks: s.marks, negative: s.negative };
  }).filter(Boolean));
  const by = (k) => breakdown(items.map((i) => ({ ...i, key: i[k] })));
  const topics = by('topic');
  res.render('result', {
    title: `Result: ${paper.title}`, ...f, rank: a.no === 1 ? await S.rankOf(a) : null,
    sections: by('section'), topics, levels: by('difficulty'),
    lost: round2(items.filter((i) => i.r === -1).reduce((n, i) => n + i.marks * i.negative, 0)),
    weak: topics.filter((t) => t.total >= 2 && t.correct / t.total < 0.5).sort((x, y) => x.correct / x.total - y.correct / y.total).slice(0, 3),
    bins: S.histogram(stats.scores, a.maxScore, a.no === 1 ? a.score : null),
    canRetry: String(a.user) === String(req.user._id) && a.no < paper.attemptsAllowed && windowState(paper) === 'open',
  });
});
r.get('/attempts/:id/solutions', needUser, async (req, res) => {
  const f = await finished(req);
  if (f.running) return res.redirect(`/attempts/${req.params.id}`);
  if (!f.open) fail(403, 'Answers for this paper open after it closes for everyone.');
  const res1 = new Map(f.a.results.map((x) => [String(x.q), x]));
  let n = 0;
  const items = f.paper.sections.flatMap((s) => s.questions.map((qid) => {
    const q = f.qs.get(String(qid));
    if (!q) return null;
    const x = res1.get(String(qid)) || { r: 0, t: 0 }, st = f.stats.questions.get(String(qid));
    return { q, n: ++n, section: s.name, r: x.r, t: x.t, v: (f.a.answers || {})[String(qid)]?.v, marks: x.r === 1 ? s.marks : x.r === -1 ? -round2(s.marks * s.negative) : 0,
      rightPct: st && f.stats.n ? Math.round((st.right / f.stats.n) * 100) : null, avgTime: st?.time };
  }).filter(Boolean));
  const saved = new Set((await Bookmark.find({ user: req.user._id, question: { $in: items.map((i) => i.q._id) } }).lean()).map((b) => String(b.question)));
  res.render('solutions', { saved, title: `Answers: ${f.paper.title}`, ...f, items });
});

r.get('/papers/:id/ranking', needUser, async (req, res) => {
  const { paper, series } = await openPaper(req);
  const mineA = await Attempt.findOne({ user: req.user._id, paper: paper._id, no: 1, status: 'done', score: { $ne: null } }).lean();
  res.render('ranking', { title: `Ranking: ${paper.title}`, heading: paper.title, series, paper, rows: await S.leaderboard(paper._id), mine: mineA && { ...mineA, ...(await S.rankOf(mineA)) } });
});
r.get('/series/:slug/ranking', needUser, async (req, res) => {
  const series = await Series.findOne({ slug: str(req.params.slug, 80), published: true }).lean();
  if (!series) fail(404, 'This test series is not available.');
  res.render('ranking', { title: `Ranking: ${series.title}`, heading: series.title, series, paper: null, rows: await S.seriesLeaderboard(series._id), mine: null });
});

module.exports = r;
