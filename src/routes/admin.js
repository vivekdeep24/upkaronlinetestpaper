const crypto = require('crypto');
const express = require('express');
const M = require('../db');
const { User, Session, Setting, Series, Plan, Question, Paper, Enrolment, Attempt, Exam, Pass, Doubt, Log } = M;
const S = require('../scoring');
const { hashPassword, can } = require('../auth');
const imp = require('../import');
const U = require('../util');
const site = require('../site');
const { upload, saveImage } = require('../files');
const { fail, str, arr, num, int, id, ratio } = U;

const r = express.Router();
const go = (res, url, ok) => {
  if (ok) Log.create({ user: res.locals.user._id, text: ok, url }).catch((e) => console.error('log failed', e.message));
  return res.redirect(ok ? `${url}${url.includes('?') ? '&' : '?'}ok=${encodeURIComponent(ok)}` : url);
};
// Each part of the admin belongs to an area, and each staff role opens some areas. Unknown paths stay closed to all but administrators.
const AREA = { '': 'overview', series: 'series', papers: 'papers', questions: 'questions', orders: 'orders', enrolments: 'orders', students: 'students', doubts: 'doubts', attempts: 'attempts' };
r.use((req, res, next) => {
  const parts = req.path.split('/').filter(Boolean);
  if (parts[0] === 'content') return next(); // checked per module
  const area = parts[0] === 'papers' && /^results/.test(parts[2] || '') ? 'results' : AREA[parts[0] || ''] || 'admin';
  if (!can(req.user, area) && !(area === 'results' && can(req.user, 'papers'))) fail(403, 'Your account does not have access to this part of the admin.');
  next();
});
const page = (req) => int(req.query.page, 1, 1, 100000);
const PER = 50;
const qs = (req, extra) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries({ ...req.query, ok: '', ...extra })) if (typeof v !== 'object' && v !== '' && v != null) p.set(k, v); return p.toString(); };
const count = (p) => p.sections.reduce((n, s) => n + s.questions.length, 0);

r.use('/content', require('./content')(go, qs));

// ---------- overview ----------
const IST = 'Asia/Kolkata';
async function perDay(model, field, match, days, sum = 1) {
  const today = U.toInput(new Date()).slice(0, 10), from = new Date(U.parseIst(`${today}T00:00`).getTime() - (days - 1) * 864e5);
  const rows = await model.aggregate([{ $match: { ...match, [field]: { $gte: from } } }, { $group: { _id: { $dateToString: { date: `$${field}`, format: '%Y-%m-%d', timezone: IST } }, n: { $sum: sum } } }]);
  return [...Array(days).keys()].map((i) => { const d = U.toInput(new Date(from.getTime() + i * 864e5)).slice(0, 10); return { d, n: rows.find((x) => x._id === d)?.n || 0 }; });
}
const money = async (match) => (await Enrolment.aggregate([{ $match: { status: 'active', ...match } }, { $group: { _id: null, n: { $sum: '$price' } } }]))[0]?.n || 0;
r.get('/', async (req, res) => {
  const month = U.parseIst(`${U.toInput(new Date()).slice(0, 7)}-01T00:00`), sales = can(req.user, 'orders');
  const [students, newStudents, questions, papers, drafts, done, orders, doubts, revenue, recent, trend] = await Promise.all([
    User.countDocuments({ role: 'student' }), User.countDocuments({ role: 'student', createdAt: { $gte: month } }), Question.countDocuments(), Paper.countDocuments({ published: true }), Paper.countDocuments({ published: false }), Attempt.countDocuments({ status: 'done' }),
    Enrolment.countDocuments({ status: 'pending' }), Doubt.countDocuments({ status: 'open' }), sales ? money({ createdAt: { $gte: month } }) : 0,
    Attempt.find({ status: 'done' }).select('-answers -results').sort({ submittedAt: -1 }).limit(8).populate('user', 'name').populate('paper', 'title').lean(),
    perDay(Attempt, 'submittedAt', { status: 'done' }, 14),
  ]);
  res.render('admin/overview', { title: 'Dashboard', students, newStudents, questions, papers, drafts, done, orders, doubts, revenue, sales, trend, recent: recent.filter((a) => a.user && a.paper) });
});

// ---------- series (sets of papers) ----------
const examList = () => Exam.find().select('name').sort({ name: 1 }).lean();
async function examId(v) {
  if (!str(v)) return undefined;
  const e = id(v);
  if (!(await Exam.exists({ _id: e }))) fail(400, 'Choose an exam from the list.');
  return e;
}
r.get('/series', async (req, res) => {
  const list = await Series.find().sort({ createdAt: -1 }).populate('examRef', 'name').lean();
  const papers = await Paper.aggregate([{ $group: { _id: '$series', n: { $sum: 1 }, live: { $sum: { $cond: ['$published', 1, 0] } } } }]);
  for (const s of list) s.papers = papers.find((p) => String(p._id) === String(s._id)) || { n: 0, live: 0 };
  res.render('admin/series-list', { title: 'Test series', list, exams: await examList() });
});
r.post('/series', async (req, res) => {
  const title = str(req.body?.title, 150);
  if (!title) fail(400, 'Give the set a name.');
  let slug = U.slugify(title);
  if (await Series.exists({ slug })) slug += `-${crypto.randomBytes(3).toString('hex')}`;
  const s = await Series.create({ title, slug, examRef: await examId(req.body.examRef) });
  go(res, `/admin/series/${s._id}`, 'Test series created. Now add papers to it.');
});
const getSeries = async (v) => (await Series.findById(id(v))) || fail(404, 'That set of papers does not exist.');
r.get('/series/:id', async (req, res) => {
  const series = (await getSeries(req.params.id)).toObject();
  const [papers, plans] = await Promise.all([Paper.find({ series: series._id }).sort({ phase: 1, order: 1, createdAt: 1 }).lean(), Plan.find({ series: series._id }).sort({ price: 1 }).lean()]);
  const attempts = await Attempt.aggregate([{ $match: { series: series._id } }, { $group: { _id: '$paper', n: { $sum: 1 } } }]);
  for (const p of papers) p.attempts = attempts.find((a) => String(a._id) === String(p._id))?.n || 0;
  res.render('admin/series', { title: series.title, series, papers, plans, count, exams: await examList() });
});
r.post('/series/:id', async (req, res) => {
  const s = await getSeries(req.params.id), b = req.body || {};
  const phases = str(b.phases).split('\n').map((x) => x.trim()).filter(Boolean).slice(0, 20);
  if (!str(b.title)) fail(400, 'Give the set a name.');
  if (!phases.length) fail(400, 'Keep at least one phase.');
  const top = await Paper.findOne({ series: s._id }).sort({ phase: -1 }).lean();
  if (top && top.phase >= phases.length) fail(400, 'A phase that still has papers cannot be removed. Move or delete its papers first.');
  if (await Plan.exists({ series: s._id, phases: { $gte: phases.length } })) fail(400, 'A plan still includes the phase you removed. Change the plan first.');
  Object.assign(s, { title: str(b.title, 150), examRef: await examId(b.examRef), popular: b.popular === '1', description: str(b.description, 2000), phases, published: b.published === '1' });
  await s.save();
  go(res, `/admin/series/${s._id}`, 'Test series saved.');
});
r.post('/series/:id/publish-papers', async (req, res) => {
  const s = await getSeries(req.params.id);
  const papers = await Paper.find({ series: s._id, published: false });
  let n = 0, skipped = 0;
  for (const p of papers) { if (await publishProblem(p)) skipped++; else { p.published = true; await p.save(); n++; } }
  go(res, `/admin/series/${s._id}`, `${n} papers published.${skipped ? ` ${skipped} could not be published: open them to see why.` : ''}`);
});
r.post('/series/:id/delete', async (req, res) => {
  const s = await getSeries(req.params.id);
  if (await Paper.exists({ series: s._id })) fail(400, 'Delete the papers in this set first, or hide the set by unpublishing it.');
  if (await Enrolment.exists({ series: s._id })) fail(400, 'Students are enrolled in this set. Unpublish it instead.');
  await Plan.deleteMany({ series: s._id });
  await s.deleteOne();
  go(res, '/admin/series', 'Test series deleted.');
});

// ---------- plans ----------
r.post('/series/:id/plans', async (req, res) => {
  const s = await getSeries(req.params.id), b = req.body || {};
  const v = {
    series: s._id, name: str(b.name, 100), mrp: Math.max(0, num(b.mrp)), price: Math.max(0, num(b.price)), validityDays: int(b.validityDays, 365, 1, 3650),
    phases: [...new Set(arr(b.phases).map((x) => int(x, 0, 0, s.phases.length - 1)))].sort((x, y) => x - y),
    features: str(b.features, 3000).split('\n').map((x) => x.trim()).filter(Boolean), best: b.best === '1', active: b.active === '1',
  };
  if (!v.name) fail(400, 'Give the plan a name.');
  if (!v.phases.length) fail(400, 'Choose at least one phase for the plan.');
  if (b.plan) await Plan.updateOne({ _id: id(b.plan), series: s._id }, { $set: v }, { runValidators: true });
  else await Plan.create(v);
  go(res, `/admin/series/${s._id}`, 'Plan saved.');
});

// ---------- set builder ----------
async function sectionRows(b) {
  return arr(b.sections).slice(0, 10).map((x) => ({
    name: str(x?.name, 80), subject: str(x?.subject, 100), topic: str(x?.topic, 100), difficulty: str(x?.difficulty, 10),
    count: int(x?.count, 0, 0, 300), marks: Math.max(0, num(x?.marks, 1)), negative: ratio(x?.negative),
  })).filter((x) => x.name);
}
const bankFilter = (x) => ({ ...(x.subject && { subject: x.subject }), ...(x.topic && { topic: x.topic }), ...(['easy', 'medium', 'hard'].includes(x.difficulty) && { difficulty: x.difficulty }) });
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const facets = async () => ({ subjects: (await Question.distinct('subject')).filter(Boolean).sort(), topics: (await Question.distinct('topic')).filter(Boolean).sort() });

r.get('/series/:id/build', async (req, res) => {
  const series = await getSeries(req.params.id);
  res.render('admin/build', { title: 'Create papers in bulk', series, ...(await facets()), bank: await Question.countDocuments() });
});
r.post('/series/:id/build', async (req, res) => {
  const s = await getSeries(req.params.id), b = req.body || {};
  const phases = [...new Set(arr(b.phases).map((x) => int(x, 0, 0, s.phases.length - 1)))].sort((x, y) => x - y);
  const perPhase = int(b.perPhase, 5, 1, 50), sections = await sectionRows(b), fill = b.fill === '1';
  const pattern = str(b.pattern, 120) || 'Test {n}';
  if (!phases.length) fail(400, 'Choose at least one phase.');
  if (!sections.length) fail(400, 'Add at least one section with a name.');
  const startsAt = U.parseIst(b.startsAt), gap = int(b.gapDays, 7, 0, 365), open = int(b.openDays, 0, 0, 365);
  const totalPapers = phases.length * perPhase;
  const existing = await Paper.find({ series: s._id }).lean();
  const used = new Set(existing.flatMap((p) => p.sections.flatMap((x) => x.questions.map(String))));
  // Pick every question before saving anything, so a shortage never leaves half a set behind.
  const picks = [];
  for (const sec of sections) {
    if (!fill || !sec.count) { picks.push(null); continue; }
    const pool = shuffle((await Question.find({ ...bankFilter(sec), practice: { $ne: true } }).select('_id').lean()).map((q) => q._id).filter((q) => !used.has(String(q))));
    const need = sec.count * totalPapers;
    if (pool.length < need) fail(400, `"${sec.name}" needs ${need} unused questions (${sec.count} for each of ${totalPapers} papers) but the bank has ${pool.length} that match. Add questions, use fewer per paper, or create empty papers.`);
    const take = pool.slice(0, need);
    take.forEach((q) => used.add(String(q)));
    picks.push(take);
  }
  const numbered = existing.length, docs = [];
  for (const ph of phases) {
    for (let k = 0; k < perPhase; k++) {
      const i = docs.length;
      const from = startsAt && new Date(startsAt.getTime() + i * gap * 864e5);
      docs.push({
        series: s._id, exam: s.examRef, phase: ph, order: numbered + i + 1, title: pattern.includes('{n}') ? pattern.replaceAll('{n}', numbered + i + 1).replaceAll('{phase}', s.phases[ph]) : `${pattern} ${numbered + i + 1}`,
        instructions: str(b.instructions, 5000), durationMin: int(b.durationMin, 120, 1, 600), attemptsAllowed: int(b.attemptsAllowed, 1, 1, 20),
        startsAt: from, endsAt: from && open ? new Date(from.getTime() + open * 864e5) : undefined,
        sections: sections.map((x, j) => ({ name: x.name, marks: x.marks, negative: x.negative, questions: picks[j] ? picks[j].slice(i * x.count, (i + 1) * x.count) : [] })),
      });
    }
  }
  await Paper.insertMany(docs);
  go(res, `/admin/series/${s._id}`, `${docs.length} papers created as drafts. Check them, then publish.`);
});

// ---------- papers ----------
const getPaper = async (v) => (await Paper.findById(id(v))) || fail(404, 'That paper does not exist.');
const attempted = (p) => Attempt.exists({ paper: p._id });
async function publishProblem(p) {
  if (!count(p)) return 'Add at least one question before publishing.';
  if (p.kind === 'live' && !(p.startsAt && p.endsAt)) return 'Set the opening and closing time of this live test.';
  if (p.showSolutions === 'end' && !p.endsAt) return 'Set a closing time, or show answers right after submitting.';
  const all = p.sections.flatMap((s) => s.questions.map(String));
  if ((await Question.countDocuments({ _id: { $in: all } })) !== new Set(all).size) return 'A question in this paper no longer exists. Remove it first.';
  return '';
}
r.post('/series/:id/papers', async (req, res) => {
  const s = await getSeries(req.params.id);
  const n = await Paper.countDocuments({ series: s._id });
  const p = await Paper.create({ series: s._id, exam: s.examRef, phase: int(req.body?.phase, 0, 0, s.phases.length - 1), order: n + 1, title: str(req.body?.title, 150) || `Test ${n + 1}`, sections: [{ name: 'General', marks: 1, negative: 0 }] });
  go(res, `/admin/papers/${p._id}`, 'Paper created. Add its questions below.');
});
const KIND_DEFAULTS = {
  mock: { durationMin: 60, sections: [{ name: 'General', marks: 1, negative: 0.25 }] }, sectional: { durationMin: 20, sections: [{ name: 'General', marks: 1, negative: 0.25 }] },
  live: { durationMin: 60, showSolutions: 'end', free: true, sections: [{ name: 'General', marks: 1, negative: 0.25 }] }, quiz: { durationMin: 10, free: true, attemptsAllowed: 3, sections: [{ name: 'Quiz', marks: 1, negative: 0 }] },
  pyq: { durationMin: 120, free: true, attemptsAllowed: 5, sections: [{ name: 'General', marks: 1, negative: 0.25 }] },
};
const kindOf = (v) => (Object.hasOwn(U.KINDS, v) ? v : '');
r.get('/papers', async (req, res) => {
  const f = {}, kind = kindOf(req.query.kind), exam = str(req.query.exam), q = str(req.query.q, 100);
  if (kind) f.kind = kind;
  if (exam) f.exam = id(exam);
  if (q) f.title = new RegExp(U.escapeRe(q), 'i');
  if (req.query.status) f.published = req.query.status === 'published';
  const n = await Paper.countDocuments(f);
  const list = await Paper.find(f).sort({ _id: -1 }).skip((page(req) - 1) * PER).limit(PER).populate('series', 'title').populate('exam', 'name').lean();
  const taken = await Attempt.aggregate([{ $match: { paper: { $in: list.map((p) => p._id) } } }, { $group: { _id: '$paper', n: { $sum: 1 } } }]);
  for (const p of list) p.attempts = taken.find((a) => String(a._id) === String(p._id))?.n || 0;
  res.render('admin/papers', { title: kind ? { mock: 'Mock tests', sectional: 'Sectional tests', live: 'Live tests', quiz: 'Quizzes', pyq: 'Previous year papers' }[kind] : 'All papers', list, n, kind, exam, q, status: str(req.query.status), exams: await examList(), count, page: page(req), pages: Math.ceil(n / PER), qs: (x) => qs(req, x) });
});
r.post('/papers', async (req, res) => {
  const kind = kindOf(req.body?.kind) || 'quiz', title = str(req.body?.title, 150);
  if (!title) fail(400, 'Give the paper a name.');
  const p = await Paper.create({ ...KIND_DEFAULTS[kind], kind, title, exam: await examId(req.body.exam), year: int(req.body.year, 0, 0, 2100) || undefined });
  go(res, `/admin/papers/${p._id}`, `${U.KINDS[kind]} created. Add its questions below.`);
});
r.post('/papers/:id/copy', async (req, res) => {
  const { _id, createdAt, updatedAt, __v, sample, ...p } = (await getPaper(req.params.id)).toObject();
  const n = await Paper.create({ ...p, title: `${p.title} (copy)`.slice(0, 150), published: false, sections: p.sections.map(({ _id: x, ...s }) => s) });
  go(res, `/admin/papers/${n._id}`, 'Copy made as a draft.');
});
r.get('/papers/:id', async (req, res) => {
  const paper = (await getPaper(req.params.id)).toObject();
  const [series, questions, attempts, f] = await Promise.all([Series.findById(paper.series).lean(), S.paperQuestions(paper), Attempt.countDocuments({ paper: paper._id }), facets()]);
  res.render('admin/paper', { title: paper.title, paper, series, exams: await examList(), questions, attempts, problem: await publishProblem(paper), count, ...f });
});
r.post('/papers/:id', async (req, res) => {
  const p = await getPaper(req.params.id), b = req.body || {}, s = await Series.findById(p.series).lean();
  const locked = await attempted(p);
  const startsAt = U.parseIst(b.startsAt), endsAt = U.parseIst(b.endsAt);
  if (startsAt && endsAt && endsAt <= startsAt) fail(400, 'The closing time must be after the opening time.');
  if (!str(b.title)) fail(400, 'Give the paper a name.');
  Object.assign(p, {
    title: str(b.title, 150), kind: kindOf(b.kind) || p.kind, exam: await examId(b.exam), year: int(b.year, 0, 0, 2100) || undefined, phase: s ? int(b.phase, 0, 0, s.phases.length - 1) : 0, order: int(b.order, p.order, 0, 9999), instructions: str(b.instructions, 5000),
    durationMin: int(b.durationMin, 120, 1, 600), attemptsAllowed: int(b.attemptsAllowed, 1, 1, 20), startsAt, endsAt, free: b.free === '1', showSolutions: b.showSolutions === 'end' ? 'end' : 'submit',
  });
  let remark = false;
  for (const x of arr(b.sections)) {
    const sec = p.sections.id(str(x?.id, 24));
    if (!sec) continue;
    const marks = Math.max(0, num(x.marks, sec.marks)), negative = ratio(x.negative);
    if (marks !== sec.marks || Math.abs(negative - sec.negative) > 1e-9) remark = true;
    Object.assign(sec, { name: str(x.name, 80) || sec.name, marks, negative });
  }
  if (p.published) { const why = await publishProblem(p); if (why) fail(400, why); }
  await p.save();
  const n = locked && remark ? await S.rescore(p._id) : 0;
  go(res, `/admin/papers/${p._id}`, `Paper saved.${n ? ` ${n} results were marked again.` : ''}`);
});
r.post('/papers/:id/publish', async (req, res) => {
  const p = await getPaper(req.params.id);
  if (!p.published) { const why = await publishProblem(p); if (why) fail(400, why); }
  p.published = !p.published;
  await p.save();
  go(res, `/admin/papers/${p._id}`, p.published ? 'Paper published.' : 'Paper hidden from students.');
});
r.post('/papers/:id/delete', async (req, res) => {
  const p = await getPaper(req.params.id);
  if (await attempted(p)) fail(400, 'Students have taken this paper, so it cannot be deleted. Hide it instead.');
  await p.deleteOne();
  go(res, p.series ? `/admin/series/${p.series}` : `/admin/papers?kind=${p.kind}`, 'Paper deleted.');
});
async function unlocked(req) {
  const p = await getPaper(req.params.id);
  if (await attempted(p)) fail(400, 'Students have started this paper, so its question list is locked. You can still correct a question or its answer.');
  return p;
}
const getSection = (p, v) => p.sections.id(str(v, 24)) || fail(404, 'That section does not exist.');
async function saveList(p) {
  if (p.published && !count(p)) fail(400, 'A published paper needs at least one question. Hide the paper first.');
  await p.save();
}
r.post('/papers/:id/sections', async (req, res) => {
  const p = await unlocked(req);
  const last = p.sections.at(-1);
  p.sections.push({ name: str(req.body?.name, 80) || `Section ${p.sections.length + 1}`, marks: last?.marks ?? 1, negative: last?.negative ?? 0 });
  await p.save();
  go(res, `/admin/papers/${p._id}`, 'Section added.');
});
r.post('/papers/:id/sections/delete', async (req, res) => {
  const p = await unlocked(req);
  if (p.sections.length < 2) fail(400, 'A paper needs at least one section.');
  getSection(p, req.body?.section).deleteOne();
  await saveList(p);
  go(res, `/admin/papers/${p._id}`, 'Section removed. Its questions are still in the question bank.');
});
r.post('/papers/:id/remove', async (req, res) => {
  const p = await unlocked(req), q = String(id(req.body?.question));
  for (const s of p.sections) s.questions = s.questions.filter((x) => String(x) !== q);
  await saveList(p);
  go(res, `/admin/papers/${p._id}`, 'Question removed from this paper.');
});
r.post('/papers/:id/move', async (req, res) => {
  const p = await unlocked(req), sec = getSection(p, req.body?.section), q = String(id(req.body?.question));
  const list = sec.questions.map(String), i = list.indexOf(q), j = i + (req.body.dir === 'up' ? -1 : 1);
  if (i >= 0 && j >= 0 && j < list.length) { [list[i], list[j]] = [list[j], list[i]]; sec.questions = list; await p.save(); }
  res.redirect(`/admin/papers/${p._id}#q${q}`);
});
r.post('/papers/:id/random', async (req, res) => {
  const p = await unlocked(req), b = req.body || {}, sec = getSection(p, b.section), n = int(b.count, 10, 1, 300);
  const others = await Paper.find(p.series ? { series: p.series } : { kind: p.kind, exam: p.exam || null }).select('sections.questions').lean();
  const used = new Set([p.toObject(), ...others].flatMap((x) => x.sections.flatMap((s) => s.questions.map(String))));
  const pool = shuffle((await Question.find({ ...bankFilter({ subject: str(b.subject), topic: str(b.topic), difficulty: str(b.difficulty) }), practice: { $ne: true } }).select('_id').lean()).map((q) => q._id).filter((q) => !used.has(String(q))));
  if (pool.length < n) fail(400, `Only ${pool.length} unused questions match. Lower the number or widen the filter.`);
  sec.questions.push(...pool.slice(0, n));
  await p.save();
  go(res, `/admin/papers/${p._id}`, `${n} questions added to ${sec.name}.`);
});
r.get('/papers/:id/preview', async (req, res) => {
  const paper = (await getPaper(req.params.id)).toObject();
  res.render('admin/preview', { title: `Preview: ${paper.title}`, paper, questions: await S.paperQuestions(paper) });
});

// ---------- results ----------
r.get('/papers/:id/results', async (req, res) => {
  const paper = (await getPaper(req.params.id)).toObject();
  const f = { paper: paper._id }, n = await Attempt.countDocuments(f);
  const rows = await Attempt.find(f).select('-answers -results').sort({ no: 1, status: 1, score: -1, timeTaken: 1 }).skip((page(req) - 1) * PER).limit(PER).populate('user', 'name email phone').lean();
  const stats = await S.paperStats(paper._id), questions = await S.paperQuestions(paper);
  let k = 0;
  const hard = paper.sections.flatMap((s) => s.questions.map((q) => { k++; const st = stats.questions.get(String(q)), item = questions.get(String(q)); return item && st && { n: k, q: item, pct: Math.round((st.right / stats.n) * 100), time: st.time }; })).filter(Boolean).sort((a, b) => a.pct - b.pct).slice(0, 10);
  res.render('admin/results', { title: `Results: ${paper.title}`, paper, rows, n, stats, hard, page: page(req), pages: Math.ceil(n / PER), qs: (x) => qs(req, x) });
});
r.get('/papers/:id/results.xlsx', async (req, res) => {
  const paper = (await getPaper(req.params.id)).toObject();
  const rows = await Attempt.find({ paper: paper._id, status: 'done', score: { $ne: null } }).select('-answers -results').sort({ no: 1, score: -1, timeTaken: 1 }).populate('user', 'name email phone').lean();
  let rank = 0;
  const out = rows.map((a, i) => {
    const p = rows[i - 1];
    if (!p || p.score !== a.score || p.timeTaken !== a.timeTaken) rank = i + 1;
    return [a.no === 1 ? rank : '', a.user?.name, a.user?.email, a.user?.phone, a.no, a.score, a.maxScore, a.correct, a.wrong, a.blank, Math.round(a.timeTaken / 60), U.date(a.submittedAt)];
  });
  const buf = await imp.sheet(['Rank', 'Name', 'Email', 'Mobile', 'Attempt', 'Score', 'Out of', 'Correct', 'Wrong', 'Blank', 'Minutes', 'Submitted'], out);
  res.attachment(`results-${U.slugify(paper.title)}.xlsx`).send(buf);
});
r.post('/attempts/:id/delete', async (req, res) => {
  const a = await Attempt.findById(id(req.params.id)).lean();
  if (!a) fail(404, 'That attempt does not exist.');
  await Attempt.deleteOne({ _id: a._id });
  // Keep the numbering free of gaps, so the oldest attempt left is the ranked one.
  const rest = await Attempt.find({ user: a.user, paper: a.paper, no: { $gt: a.no } }).sort({ no: 1 }).select('no').lean();
  for (const x of rest) await Attempt.updateOne({ _id: x._id }, { $set: { no: x.no - 1 } });
  S.clearStats(a.paper);
  go(res, `/admin/papers/${a.paper}/results`, 'Attempt deleted. The student can take the paper again.');
});

// ---------- question bank ----------
r.get('/questions', async (req, res) => {
  const f = bankFilter({ subject: str(req.query.subject), topic: str(req.query.topic), difficulty: str(req.query.difficulty) }), q = str(req.query.q, 100);
  if (q) { const re = new RegExp(U.escapeRe(q), 'i'); f.$or = [{ 'text.en': re }, { 'text.hi': re }, { 'passage.en': re }, { 'passage.hi': re }]; }
  if (req.query.practice) f.practice = req.query.practice === 'yes' ? true : { $ne: true };
  let paper = null;
  if (req.query.paper) {
    paper = (await getPaper(req.query.paper)).toObject();
    f._id = { $nin: paper.sections.flatMap((s) => s.questions) };
    f.practice = { $ne: true };
  }
  const n = await Question.countDocuments(f);
  const list = await Question.find(f).sort({ _id: -1 }).skip((page(req) - 1) * PER).limit(PER).lean();
  res.render('admin/questions', { title: paper ? `Add questions to ${paper.title}` : 'Question bank', list, n, paper, section: str(req.query.section, 24), page: page(req), pages: Math.ceil(n / PER), query: req.query, qs: (x) => qs(req, x), ...(await facets()) });
});
r.post('/papers/:id/add', async (req, res) => {
  const p = await unlocked(req), sec = getSection(p, req.body?.section);
  const have = new Set(p.sections.flatMap((s) => s.questions.map(String)));
  const ids = [...new Set(arr(req.body.questions).map((x) => String(id(x))))].filter((x) => !have.has(x));
  if (!ids.length) fail(400, 'Tick at least one question.');
  if ((await Question.countDocuments({ _id: { $in: ids } })) !== ids.length) fail(400, 'One of these questions no longer exists. Reload the list.');
  if (await Question.exists({ _id: { $in: ids }, practice: true })) fail(400, 'Practice shows the answer, so a practice question cannot be in a paper. Take it out of practice first.');
  sec.questions.push(...ids);
  await p.save();
  go(res, `/admin/papers/${p._id}`, `${ids.length} questions added to ${sec.name}.`);
});
r.post('/questions/bulk', async (req, res) => {
  const b = req.body || {}, ids = [...new Set(arr(b.questions).map((x) => String(id(x))))], f = { _id: { $in: ids } };
  if (!ids.length) fail(400, 'Tick at least one question.');
  let ok;
  if (b.action === 'practice-on' || b.action === 'practice-off') {
    const on = b.action === 'practice-on';
    const skip = on ? new Set((await Paper.find({ 'sections.questions': { $in: ids } }).select('sections.questions').lean()).flatMap((p) => p.sections.flatMap((s) => s.questions.map(String)))) : new Set();
    const use = ids.filter((x) => !skip.has(x));
    await Question.updateMany({ _id: { $in: use } }, { $set: { practice: on } });
    ok = `${use.length} questions ${on ? 'opened for' : 'removed from'} practice.${use.length < ids.length ? ` ${ids.length - use.length} were skipped because a paper uses them, and practice would show their answers.` : ''}`;
  } else if (b.action === 'move') {
    const set = {};
    if (str(b.subject)) set.subject = str(b.subject, 100);
    if (str(b.topic)) set.topic = str(b.topic, 100);
    if (['easy', 'medium', 'hard'].includes(b.difficulty)) set.difficulty = b.difficulty;
    if (!Object.keys(set).length) fail(400, 'Enter a subject, topic or difficulty to set.');
    await Question.updateMany(f, { $set: set });
    ok = `${ids.length} questions updated.`;
  } else if (b.action === 'delete') {
    const used = new Set((await Paper.find({ 'sections.questions': { $in: ids } }).select('sections.questions').lean()).flatMap((p) => p.sections.flatMap((s) => s.questions.map(String))));
    const free = ids.filter((x) => !used.has(x));
    await Question.deleteMany({ _id: { $in: free } });
    ok = `${free.length} questions deleted.${free.length < ids.length ? ` ${ids.length - free.length} were kept because a paper uses them.` : ''}`;
  } else fail(400, 'Choose what to do with the ticked questions.');
  go(res, '/admin/questions', ok);
});
r.get('/questions/export.xlsx', async (req, res) => res.attachment('question-bank.xlsx').send(await imp.exportQuestions(await Question.find().sort({ _id: 1 }).lean())));
async function questionForm(req, res, q) {
  const usedIn = q._id ? await Paper.find({ 'sections.questions': q._id }).select('title').lean() : [];
  res.render('admin/question', { title: q._id ? 'Edit question' : 'New question', q, usedIn, back: { paper: str(req.query.paper, 24), section: str(req.query.section, 24) }, ...(await facets()) });
}
r.get('/questions/new', async (req, res) => {
  const last = await Question.findOne().sort({ _id: -1 }).lean();
  await questionForm(req, res, { type: 'single', subject: last?.subject || '', topic: last?.topic || '', difficulty: 'medium', passage: {}, text: {}, explanation: {}, options: [{}, {}, {}, {}], answer: [], tolerance: 0 });
});
r.get('/questions/import', async (req, res) => {
  const paper = req.query.paper ? (await getPaper(req.query.paper)).toObject() : null;
  res.render('admin/import', { title: 'Import questions', errors: [], paper, section: str(req.query.section, 24) });
});
r.get('/questions/template.xlsx', async (req, res) => res.attachment('question-template.xlsx').send(await imp.template()));
r.post('/questions/import', upload(10).single('file'), async (req, res) => {
  const b = req.body || {};
  let paper = null, sec = null;
  if (b.paper) { req.params.id = b.paper; paper = await unlocked(req); sec = getSection(paper, b.section); }
  if (!req.file) fail(400, 'Choose a file first.');
  const { questions, errors } = await imp.parseQuestions(req.file);
  if (errors.length) return res.status(400).render('admin/import', { title: 'Import questions', errors, paper: paper && paper.toObject(), section: str(b.section, 24) });
  if (!paper && b.practice === '1') questions.forEach((q) => { q.practice = true; });
  const made = await Question.insertMany(questions);
  if (paper) { sec.questions.push(...made.map((q) => q._id)); await paper.save(); }
  go(res, paper ? `/admin/papers/${paper._id}` : '/admin/questions', `${made.length} questions imported.`);
});
r.get('/questions/:id', async (req, res) => questionForm(req, res, (await Question.findById(id(req.params.id)).lean()) || fail(404, 'That question does not exist.')));

const pics = upload(4).fields([{ name: 'image', maxCount: 1 }, { name: 'explanationImage', maxCount: 1 }]);
async function readQuestion(req) {
  const b = req.body || {}, two = (k, max) => ({ en: str(b[`${k}_en`], max), hi: str(b[`${k}_hi`], max) });
  const q = {
    type: ['single', 'multi', 'numeric'].includes(b.type) ? b.type : 'single', subject: str(b.subject, 100) || 'General', topic: str(b.topic, 100),
    practice: b.practice === '1', difficulty: ['easy', 'medium', 'hard'].includes(b.difficulty) ? b.difficulty : 'medium', passage: two('passage'), text: two('text'), explanation: two('explanation'), options: [], answer: [],
  };
  if (q.type === 'numeric') { q.value = num(b.value, NaN); q.tolerance = num(b.tolerance, 0); } else {
    q.options = [0, 1, 2, 3, 4, 5].map((i) => two(`option${i}`, 5000));
    while (q.options.length && !q.options.at(-1).en && !q.options.at(-1).hi) q.options.pop();
    q.answer = [...new Set(arr(b.answer).map((x) => int(x, -1, -1, 9)))].sort();
    if (q.type === 'single' && q.answer.length > 1 && b.acceptAny !== '1') fail(400, 'A single-answer question can have one correct option. Tick "Accept any of the ticked options" if the key allows more.');
  }
  q.image = (await saveImage(req.files?.image?.[0])) ?? (b.dropImage === '1' ? '' : undefined);
  q.explanationImage = (await saveImage(req.files?.explanationImage?.[0])) ?? (b.dropExplanationImage === '1' ? '' : undefined);
  for (const k of ['image', 'explanationImage']) if (q[k] === undefined) delete q[k];
  return q;
}
r.post('/questions', pics, async (req, res) => {
  const b = req.body || {}, q = await readQuestion(req), why = imp.checkQuestion(q);
  if (why) fail(400, why);
  let p = null, sec = null;
  if (b.paper) { req.params.id = b.paper; p = await unlocked(req); sec = getSection(p, b.section); }
  if (p) q.practice = false;
  const made = await Question.create(q);
  if (p) { sec.questions.push(made._id); await p.save(); }
  const back = p ? `paper=${p._id}&section=${sec._id}` : '';
  if (b.again === '1') return go(res, `/admin/questions/new${back ? `?${back}` : ''}`, 'Question saved. Add the next one.');
  go(res, p ? `/admin/papers/${p._id}` : '/admin/questions', 'Question saved.');
});
r.post('/questions/:id', pics, async (req, res) => {
  const old = (await Question.findById(id(req.params.id))) || fail(404, 'That question does not exist.');
  const q = await readQuestion(req), why = imp.checkQuestion({ image: old.image, ...q });
  if (why) fail(400, why);
  const papers = await Paper.find({ 'sections.questions': old._id }).select('_id').lean();
  if (q.practice && papers.length) fail(400, 'A paper uses this question, so it cannot also be a practice question: practice shows the answer.');
  const taken = [];
  for (const p of papers) if (await attempted(p)) taken.push(p);
  if (taken.length && (q.type !== old.type || q.options.length !== old.options.length)) fail(400, 'Students have answered this question, so its type and number of options are locked. You can still correct the text and the answer.');
  const before = JSON.stringify([[...old.answer], old.value, old.tolerance]);
  old.set(q);
  if (q.type !== 'numeric') old.value = undefined;
  await old.save();
  let n = 0;
  if (before !== JSON.stringify([[...old.answer], old.value, old.tolerance])) for (const p of taken) n += await S.rescore(p._id);
  const paper = /^[0-9a-f]{24}$/i.test(req.body.paper || '') && req.body.paper;
  go(res, paper ? `/admin/papers/${paper}` : `/admin/questions/${old._id}`, `Question saved.${n ? ` ${n} results were marked again with the new answer.` : ''}`);
});
r.post('/questions/:id/delete', async (req, res) => {
  const q = id(req.params.id);
  if (await Paper.exists({ 'sections.questions': q })) fail(400, 'This question is used in a paper. Remove it from the paper first.');
  await Question.deleteOne({ _id: q });
  go(res, '/admin/questions', 'Question deleted.');
});

// ---------- orders (passes and plans) ----------
r.get('/enrolments', (req, res) => res.redirect('/admin/orders'));
const orderFilter = (req) => { const f = {}, st = str(req.query.status); if (['pending', 'active', 'rejected'].includes(st)) f.status = st; if (['pass', 'plan'].includes(req.query.kind)) f.kind = req.query.kind; return f; };
const products = async () => {
  const [passes, plans] = await Promise.all([Pass.find({ active: true }).sort({ order: 1 }).lean(), Plan.find({ active: true }).populate('series', 'title').lean()]);
  return [...passes.map((p) => ({ v: `pass:${p._id}`, label: `Pass: ${p.name}` })), ...plans.filter((p) => p.series).map((p) => ({ v: `plan:${p._id}`, label: `${p.series.title}: ${p.name}` }))];
};
r.get('/orders', async (req, res) => {
  if (req.query.status === undefined) req.query.status = 'pending';
  const f = orderFilter(req), n = await Enrolment.countDocuments(f);
  const list = await Enrolment.find(f).sort({ _id: -1 }).skip((page(req) - 1) * PER).limit(PER).populate('user', 'name email phone').populate('series', 'title').lean();
  // Papers finished out of papers in the plan, which the cashback team needs.
  for (const e of list) {
    if (!e.user || !e.series) continue;
    const papers = await Paper.distinct('_id', { series: e.series._id, phase: { $in: e.phases }, published: true });
    e.total = papers.length; e.done = await Attempt.countDocuments({ user: e.user._id, paper: { $in: papers }, no: 1, status: 'done' });
  }
  const totals = await Enrolment.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]);
  res.render('admin/orders', { title: 'Orders', list: list.filter((e) => e.user), n, status: str(req.query.status), kind: str(req.query.kind), totals: Object.fromEntries(totals.map((t) => [t._id, t.n])), products: await products(), page: page(req), pages: Math.ceil(n / PER), qs: (x) => qs(req, x) });
});
r.get('/orders.xlsx', (req, res) => res.redirect('/admin/orders/export.xlsx'));
r.get('/orders/export.xlsx', async (req, res) => {
  const list = await Enrolment.find(orderFilter(req)).sort({ _id: -1 }).populate('user', 'name email phone').populate('series', 'title').lean();
  const buf = await imp.sheet(['Date', 'Student', 'Email', 'Mobile', 'Type', 'Product', 'Test series', 'List price', 'Coupon', 'Paid', 'Reference', 'Status', 'Valid until'], list.map((e) => [U.date(e.createdAt), e.user?.name, e.user?.email, e.user?.phone, e.kind, e.planName, e.series?.title, e.listPrice ?? e.price, e.coupon, e.price, e.reference, e.status, U.day(e.expiresAt)]));
  res.attachment('orders.xlsx').send(buf);
});
async function grant(user, product, reference) {
  const [kind, pid] = str(product).split(':');
  const x = kind === 'pass' ? await Pass.findById(id(pid)).lean() : kind === 'plan' ? await Plan.findById(id(pid)).lean() : null;
  if (!x) fail(400, 'Choose a pass or plan.');
  const days = kind === 'pass' ? x.days : x.validityDays;
  await Enrolment.create({ kind, user: user._id, [kind]: x._id, series: x.series, phases: x.phases || [], planName: x.name, price: reference ? x.price : 0, listPrice: x.price, reference: reference || 'Given free by staff', status: 'active', expiresAt: new Date(Date.now() + days * 864e5) });
  return x.name;
}
r.post('/orders', async (req, res) => {
  const user = await User.findOne({ email: str(req.body?.email, 200).toLowerCase() }).lean();
  if (!user) fail(404, 'No student has that email. Ask them to create an account first.');
  const name = await grant(user, req.body.product, str(req.body.reference, 100));
  go(res, '/admin/orders?status=active', `${user.name} now has ${name}.`);
});
r.post('/orders/:id', async (req, res) => {
  const e = (await Enrolment.findById(id(req.params.id)).populate('plan').populate('pass')) || fail(404, 'That order does not exist.');
  const to = req.body?.status === 'active' ? 'active' : 'rejected', was = e.status;
  if (to === 'active' && was !== 'active') e.expiresAt = new Date(Date.now() + (e.plan?.validityDays || e.pass?.days || 365) * 864e5);
  e.status = to;
  await e.save();
  go(res, `/admin/orders?status=${was}`, to === 'active' ? 'Order approved. The student can start now.' : was === 'active' ? 'Order cancelled.' : 'Order rejected.');
});

// ---------- students ----------
r.get('/students', async (req, res) => {
  const q = str(req.query.q, 100), f = { role: 'student' };
  if (q) { const re = new RegExp(U.escapeRe(q), 'i'); f.$or = [{ name: re }, { email: re }, { phone: re }]; }
  if (req.query.status === 'blocked') f.blocked = true;
  const n = await User.countDocuments(f);
  const list = await User.find(f).sort({ _id: -1 }).skip((page(req) - 1) * PER).limit(PER).populate('exam', 'name').lean();
  const done = await Attempt.aggregate([{ $match: { user: { $in: list.map((u) => u._id) }, status: 'done' } }, { $group: { _id: '$user', n: { $sum: 1 } } }]);
  for (const u of list) u.done = done.find((d) => String(d._id) === String(u._id))?.n || 0;
  res.render('admin/students', { title: 'Students', list, n, q, status: str(req.query.status), page: page(req), pages: Math.ceil(n / PER), qs: (x) => qs(req, x) });
});
r.get('/students/export.xlsx', async (req, res) => {
  const list = await User.find({ role: 'student' }).sort({ _id: -1 }).populate('exam', 'name').lean();
  res.attachment('students.xlsx').send(await imp.sheet(['Name', 'Email', 'Mobile', 'Preparing for', 'Joined', 'Status'], list.map((u) => [u.name, u.email, u.phone, u.exam?.name, U.day(u.createdAt), u.blocked ? 'Blocked' : 'Active'])));
});
const getStudent = async (v) => (await User.findOne({ _id: id(v), role: 'student' })) || fail(404, 'That student does not exist.');
r.get('/students/:id', async (req, res) => {
  const u = (await (await getStudent(req.params.id)).populate('exam', 'name')).toObject();
  const [orders, attempts, doubts] = await Promise.all([Enrolment.find({ user: u._id }).sort({ _id: -1 }).lean(), Attempt.find({ user: u._id }).select('-answers -results').sort({ startedAt: -1 }).limit(100).populate('paper', 'title kind').lean(), Doubt.find({ user: u._id }).sort({ _id: -1 }).limit(20).lean()]);
  res.render('admin/student', { title: u.name, u, orders, attempts: attempts.filter((a) => a.paper), doubts, products: can(req.user, 'orders') ? await products() : [] });
});
r.post('/students/:id', async (req, res) => {
  const u = await getStudent(req.params.id), b = req.body || {}, at = `/admin/students/${u._id}`;
  if (b.action === 'give') return go(res, at, `${u.name} now has ${await grant(u, b.product, '')}.`);
  let ok;
  if (b.action === 'password') {
    const pw = typeof b.password === 'string' ? b.password : '';
    if (pw.length < 8) fail(400, 'Use a password of at least 8 characters.');
    u.passHash = await hashPassword(pw);
    ok = `New password set for ${u.name}.`;
  } else if (b.action === 'block') { u.blocked = !u.blocked; ok = `${u.name} is ${u.blocked ? 'blocked' : 'active again'}.`; } else fail(400, 'Choose an action.');
  await u.save();
  await Session.deleteMany({ user: u._id });
  go(res, at, ok);
});

// ---------- doubts and reported errors ----------
r.get('/doubts', async (req, res) => {
  const status = req.query.status === 'answered' ? 'answered' : 'open', f = { status };
  if (['doubt', 'error'].includes(req.query.kind)) f.kind = req.query.kind;
  const n = await Doubt.countDocuments(f);
  const list = await Doubt.find(f).sort({ _id: status === 'open' ? 1 : -1 }).skip((page(req) - 1) * PER).limit(PER).populate('user', 'name').populate('question').populate('exam', 'name').lean();
  res.render('admin/doubts', { title: 'Doubts and reports', list, n, status, kind: str(req.query.kind), page: page(req), pages: Math.ceil(n / PER), qs: (x) => qs(req, x) });
});
r.post('/doubts/:id', async (req, res) => {
  const d = (await Doubt.findById(id(req.params.id))) || fail(404, 'That doubt does not exist.'), reply = str(req.body?.reply, 5000);
  if (!reply) fail(400, 'Write a reply first.');
  const was = d.status;
  Object.assign(d, { reply, repliedBy: req.user._id, repliedAt: new Date(), status: 'answered' });
  await d.save();
  go(res, `/admin/doubts?status=${was}`, 'Reply sent to the student.');
});

// ---------- reports ----------
r.get('/reports', async (req, res) => {
  const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30, from = new Date(Date.now() - days * 864e5);
  const [signups, tests, revenue, papers, sales, subjects] = await Promise.all([
    perDay(User, 'createdAt', { role: 'student' }, days), perDay(Attempt, 'submittedAt', { status: 'done' }, days), perDay(Enrolment, 'createdAt', { status: 'active' }, days, '$price'),
    Attempt.aggregate([{ $match: { status: 'done', submittedAt: { $gte: from } } }, { $group: { _id: '$paper', n: { $sum: 1 }, score: { $sum: '$score' }, max: { $sum: '$maxScore' } } }, { $sort: { n: -1 } }, { $limit: 10 }, { $lookup: { from: Paper.collection.name, localField: '_id', foreignField: '_id', as: 'paper' } }, { $unwind: '$paper' }, { $project: { n: 1, score: 1, max: 1, 'paper.title': 1 } }]),
    Enrolment.aggregate([{ $match: { status: 'active', createdAt: { $gte: from } } }, { $group: { _id: { name: '$planName', kind: '$kind' }, n: { $sum: 1 }, sum: { $sum: '$price' } } }, { $sort: { sum: -1 } }, { $limit: 20 }]),
    Question.aggregate([{ $group: { _id: '$subject', n: { $sum: 1 }, practice: { $sum: { $cond: ['$practice', 1, 0] } } } }, { $sort: { n: -1 } }, { $limit: 30 }]),
  ]);
  res.render('admin/reports', { title: 'Reports', days, signups, tests, revenue, papers, sales, subjects });
});

// ---------- staff and activity ----------
const ROLES = { admin: 'Administrator: everything', editor: 'Content editor: exams, papers, questions and study material', support: 'Support: orders, students, doubts and results' };
r.get('/staff', async (req, res) => res.render('admin/staff', { title: 'Staff accounts', list: await User.find({ role: { $ne: 'student' } }).sort({ _id: 1 }).lean(), ROLES }));
r.post('/staff', async (req, res) => {
  const b = req.body || {}, email = str(b.email, 200).toLowerCase(), name = str(b.name, 80), role = Object.hasOwn(ROLES, b.role) ? b.role : 'editor', pw = typeof b.password === 'string' ? b.password : '';
  if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail(400, 'Enter a name and a valid email address.');
  if (pw.length < 10) fail(400, 'Use a password of at least 10 characters.');
  if (await User.exists({ email })) fail(409, 'An account with this email already exists.');
  await User.create({ name, email, role, passHash: await hashPassword(pw) });
  go(res, '/admin/staff', `${name} can now log in.`);
});
r.post('/staff/:id', async (req, res) => {
  const u = (await User.findOne({ _id: id(req.params.id), role: { $ne: 'student' } })) || fail(404, 'That account does not exist.'), b = req.body || {};
  if (String(u._id) === String(req.user._id)) fail(400, 'You cannot change your own access. Ask another administrator.');
  if (b.action === 'block') u.blocked = !u.blocked; else if (Object.hasOwn(ROLES, b.role)) u.role = b.role; else fail(400, 'Choose a role.');
  await u.save();
  if (u.blocked) await Session.deleteMany({ user: u._id });
  go(res, '/admin/staff', b.action === 'block' ? `${u.name} is ${u.blocked ? 'blocked' : 'active again'}.` : `${u.name} is now ${ROLES[u.role].split(':')[0].toLowerCase()}.`);
});
r.get('/activity', async (req, res) => {
  const n = await Log.countDocuments();
  res.render('admin/activity', { title: 'Activity', list: await Log.find().sort({ _id: -1 }).skip((page(req) - 1) * PER).limit(PER).populate('user', 'name').lean(), page: page(req), pages: Math.ceil(n / PER), qs: (x) => qs(req, x) });
});

// ---------- settings ----------
r.get('/settings', (req, res) => res.render('admin/settings', { title: 'Settings', MODULES: site.MODULES }));
r.post('/settings', upload(2).single('logo'), async (req, res) => {
  const b = req.body || {}, v = {};
  for (const k of ['siteName', 'heroTitle', 'heroText', 'phone', 'email', 'payNote', 'address']) v[k] = str(b[k], 1000);
  for (const k of ['facebook', 'instagram', 'youtube', 'telegram']) v[k] = U.safeUrl(b[k]);
  v.whatsapp = str(b.whatsapp, 20).replace(/\D/g, '');
  if (!v.siteName) fail(400, 'Enter the site name.');
  const shown = new Set(arr(b.modules));
  v.hidden = site.MODULES.map((m) => m.key).filter((k) => !shown.has(k));
  const logo = await saveImage(req.file);
  if (logo) v.logo = logo; else if (b.dropLogo === '1') v.logo = '';
  await Setting.updateOne({ _id: 'site' }, { $set: v }, { upsert: true });
  site.refresh();
  go(res, '/admin/settings', 'Settings saved.');
});

module.exports = r;
