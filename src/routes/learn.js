// Exams, lists of tests, practice, study material and the student's own tools.
const express = require('express');
const path = require('path');
const fs = require('fs');
const { Series, Paper, Exam, Pass, Note, Article, LiveClass, Book, Page, Question, PracticeAnswer, Bookmark, Doubt, Attempt, User } = require('../db');
const { needUser, limited } = require('../auth');
const { rights, count, total } = require('../access');
const { judge } = require('../scoring');
const { FILES } = require('../files');
const { dress, seriesCards } = require('./student');
const { fail, str, id, int, escapeRe, ARTICLES } = require('../util');

const r = express.Router();
const PER = 24;
const on = (key) => (req, res, next) => (res.locals.on.some((m) => m.key === key) ? next() : fail(404, 'This page is switched off.'));
const examBy = (res, slug) => res.locals.exams.find((e) => e.slug === str(slug, 80));
const paging = (req, n) => ({ page: int(req.query.page, 1, 1, 10000), pages: Math.ceil(n / PER), qs: (x) => { const p = new URLSearchParams(); for (const [k, v] of Object.entries({ ...req.query, ok: '', ...x })) if (typeof v !== 'object' && v !== '') p.set(k, v); return p.toString(); } });
const skip = (req) => (int(req.query.page, 1, 1, 10000) - 1) * PER;

// ---------- exams ----------
r.get('/exams', (req, res) => res.render('exams', { title: 'All exams' }));
r.get('/exams/:slug', async (req, res) => {
  const exam = await Exam.findOne({ slug: str(req.params.slug, 80), active: true }).populate('category').lean();
  if (!exam) fail(404, 'This exam is not on the site.');
  const now = new Date(), f = { exam: exam._id, published: true, series: null };
  const [series, papers, notes, articles, classes, books] = await Promise.all([
    seriesCards({ examRef: exam._id }), Paper.find(f).sort({ kind: 1, year: -1, startsAt: -1, createdAt: -1 }).limit(60).lean(), Note.find({ exam: exam._id, active: true }).select('-body').sort({ order: 1 }).limit(12).lean(),
    Article.find({ exam: exam._id, active: true, date: { $lte: now } }).select('-body').sort({ date: -1 }).limit(8).lean(), LiveClass.find({ exam: exam._id, active: true, startsAt: { $gt: new Date(now - 864e5) } }).sort({ startsAt: 1 }).limit(6).lean(), Book.find({ exam: exam._id, active: true }).sort({ order: 1 }).limit(6).lean(),
  ]);
  await dress(req, papers);
  res.render('exam-page', { title: exam.fullName || exam.name, exam, series, papers, notes, articles, classes, books, count, total });
});

// ---------- lists of tests ----------
r.get('/test-series', on('series'), async (req, res) => {
  const cat = res.locals.menu.find((c) => c.slug === str(req.query.category, 80)), q = str(req.query.q, 80), f = {};
  if (cat) f.examRef = { $in: cat.exams.map((e) => e._id) };
  if (q) f.title = new RegExp(escapeRe(q), 'i');
  res.render('test-series', { title: 'Test series', list: await seriesCards(f), cat, q });
});
const LISTS = {
  live: { path: '/live-tests', title: 'Live tests', lead: 'Everyone takes the paper in the same window, then the ranking opens.', empty: 'No live test is planned right now.' },
  quiz: { path: '/quizzes', title: 'Quizzes', lead: 'Short tests you can finish in a few minutes.', empty: 'No quiz is open right now.' },
  pyq: { path: '/previous-papers', title: 'Previous year papers', lead: 'Papers from past exams, taken with the real time limit and marking.', empty: 'Previous year papers will appear here once they are added.' },
};
for (const [kind, d] of Object.entries(LISTS)) {
  r.get(d.path, on(kind), async (req, res) => {
    const exam = examBy(res, req.query.exam), base = { kind, published: true, ...(exam && { exam: exam._id }) }, now = new Date();
    const used = new Set((await Paper.distinct('exam', { kind, published: true })).map(String));
    const n = await Paper.countDocuments(base);
    const papers = await dress(req, await Paper.find(base).sort(kind === 'live' ? { endsAt: -1 } : kind === 'pyq' ? { year: -1, _id: -1 } : { _id: -1 }).skip(skip(req)).limit(PER).populate('exam', 'name slug').populate('series', 'published').lean());
    const list = papers.filter((p) => !p.series || p.series.published);
    const groups = kind !== 'live' ? [['', list]] : [['Open now', list.filter((p) => p.window === 'open')], ['Coming up', list.filter((p) => p.window === 'soon').sort((a, b) => a.startsAt - b.startsAt)], ['Finished', list.filter((p) => p.window === 'closed')]];
    res.render('papers', { title: d.title, d, kind, exam, choices: res.locals.exams.filter((e) => used.has(String(e._id))), groups: groups.filter((g) => g[1].length), now, count, total, ...paging(req, n) });
  });
}
r.get('/pass', on('pass'), async (req, res) => {
  const [passes, papers, notes, me] = await Promise.all([Pass.find({ active: true }).sort({ order: 1, price: 1 }).lean(), Paper.countDocuments({ published: true }), Note.countDocuments({ active: true }), rights(req.user)]);
  res.render('pass', { title: 'Pass', passes, papers, notes, mine: me.pass });
});

// ---------- practice: only questions an editor has opened for practice ----------
r.get('/practice', on('practice'), async (req, res) => {
  const topics = await Question.aggregate([{ $match: { practice: true } }, { $group: { _id: { s: '$subject', t: '$topic' }, n: { $sum: 1 }, ids: { $push: '$_id' } } }, { $sort: { '_id.s': 1, '_id.t': 1 } }]);
  const mine = new Map(req.user ? (await PracticeAnswer.find({ user: req.user._id }).lean()).map((a) => [String(a.question), a.r]) : []);
  const subjects = new Map();
  for (const t of topics) { const got = t.ids.map((x) => mine.get(String(x))).filter((x) => x != null); const s = subjects.get(t._id.s) || []; s.push({ topic: t._id.t, n: t.n, done: got.length, right: got.filter((x) => x === 1).length }); subjects.set(t._id.s, s); }
  res.render('practice', { title: 'Practice', subjects: [...subjects] });
});
r.get('/practice/start', on('practice'), needUser, async (req, res) => {
  const f = { practice: true, subject: str(req.query.subject, 100), topic: str(req.query.topic, 100) };
  const ids = (await Question.find(f).select('_id').lean()).map((q) => q._id);
  if (!ids.length) fail(404, 'This topic has no practice questions.');
  // Not tried first, then the ones that went wrong, then the rest.
  const mine = new Map((await PracticeAnswer.find({ user: req.user._id, question: { $in: ids } }).lean()).map((a) => [String(a.question), a.r]));
  const rank = (x) => (!mine.has(String(x)) ? 0 : mine.get(String(x)) === -1 ? 1 : 2);
  const pick = ids.map((x) => [rank(x), Math.random(), x]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 10).map((x) => x[2]);
  const qs = await Question.find({ _id: { $in: pick } }).lean();
  const data = pick.map((x) => qs.find((q) => String(q._id) === String(x))).filter(Boolean).map((q) => ({ id: String(q._id), type: q.type, passage: q.passage, text: q.text, image: q.image, options: q.options }));
  res.render('practice-play', { title: `Practice: ${f.topic || f.subject}`, f, data });
});
r.post('/practice/answer', on('practice'), needUser, async (req, res) => {
  const q = await Question.findOne({ _id: id(req.body?.q), practice: true }).lean();
  if (!q) fail(404, 'This question is no longer open for practice.');
  const v = Array.isArray(req.body.v) ? req.body.v.filter((x) => Number.isInteger(x) && x >= 0 && x < 8) : str(req.body.v, 30), result = judge(q, v);
  if (result) await PracticeAnswer.updateOne({ user: req.user._id, question: q._id }, { $set: { r: result } }, { upsert: true });
  res.json({ r: result, answer: q.answer, value: q.value, explanation: q.explanation, explanationImage: q.explanationImage });
});

// ---------- study material ----------
r.get('/notes', on('notes'), async (req, res) => {
  const exam = examBy(res, req.query.exam), q = str(req.query.q, 80), f = { active: true };
  if (exam) f.exam = { $in: [exam._id, null] };
  if (q) f.$or = ['title', 'subject'].map((k) => ({ [k]: new RegExp(escapeRe(q), 'i') }));
  const n = await Note.countDocuments(f);
  res.render('notes', { title: 'Study notes', list: await Note.find(f).select('-body').sort({ order: 1, _id: -1 }).skip(skip(req)).limit(PER).populate('exam', 'name slug').lean(), exam, q, ...paging(req, n) });
});
async function openNote(req) {
  const note = await Note.findOne({ _id: id(req.params.id), active: true }).populate('exam', 'name slug').lean();
  if (!note) fail(404, 'This note is not available.');
  return { note, allowed: note.free || !!(await rights(req.user)).pass || (req.user && req.user.role !== 'student') };
}
r.get('/notes/:id', on('notes'), async (req, res) => { const n = await openNote(req); res.render('note', { title: n.note.title, ...n }); });
r.get('/notes/:id/file', on('notes'), needUser, async (req, res) => {
  const { note, allowed } = await openNote(req);
  if (!allowed) fail(403, 'This note is for Pass holders.');
  if (!note.file || !fs.existsSync(path.join(FILES, path.basename(note.file)))) fail(404, 'This file is missing.');
  res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline; filename="notes.pdf"' });
  res.sendFile(path.basename(note.file), { root: FILES });
});
r.get('/current-affairs', on('articles'), async (req, res) => {
  const type = Object.hasOwn(ARTICLES, req.query.type) ? req.query.type : '', f = { active: true, date: { $lte: new Date() }, ...(type && { type }) }, n = await Article.countDocuments(f);
  res.render('articles', { title: 'Current affairs and updates', type, list: await Article.find(f).select('-body').sort({ date: -1 }).skip(skip(req)).limit(PER).populate('exam', 'name slug').lean(), ...paging(req, n) });
});
r.get('/articles/:slug', on('articles'), async (req, res) => {
  const a = await Article.findOne({ slug: str(req.params.slug, 80), active: true, date: { $lte: new Date() } }).populate('exam', 'name slug').lean();
  if (!a) fail(404, 'This article is not available.');
  res.render('article', { title: a.title, a, more: await Article.find({ active: true, type: a.type, _id: { $ne: a._id }, date: { $lte: new Date() } }).select('title slug date').sort({ date: -1 }).limit(6).lean() });
});
r.get('/classes', on('classes'), async (req, res) => {
  const now = Date.now(), all = await LiveClass.find({ active: true }).sort({ startsAt: -1 }).limit(120).populate('exam', 'name slug').lean(), me = await rights(req.user);
  for (const c of all) { c.ends = c.startsAt.getTime() + c.minutes * 60000; c.state = now < c.startsAt.getTime() ? 'soon' : now < c.ends ? 'live' : 'over'; c.has = !!c.recording; c.allowed = !!req.user && (c.free || !!me.pass || req.user.role !== 'student'); if (!c.allowed) { c.link = ''; c.recording = ''; } }
  res.render('classes', { title: 'Live classes', groups: [['On now', all.filter((c) => c.state === 'live')], ['Coming up', all.filter((c) => c.state === 'soon').reverse()], ['Recordings', all.filter((c) => c.state === 'over' && c.has)]].filter((g) => g[1].length) });
});
r.get('/books', on('books'), async (req, res) => {
  const exam = examBy(res, req.query.exam);
  res.render('books', { title: 'Books', exam, list: await Book.find({ active: true, ...(exam && { exam: exam._id }) }).sort({ order: 1, _id: -1 }).limit(200).populate('exam', 'name slug').lean() });
});
r.get('/pages/:slug', async (req, res) => {
  const p = await Page.findOne({ slug: str(req.params.slug, 80), active: true }).lean();
  if (!p) fail(404, 'That page does not exist.');
  res.render('page', { title: p.title, p });
});
r.get('/search', async (req, res) => {
  const q = str(req.query.q, 80);
  let out = { exams: [], series: [], papers: [], notes: [], articles: [] };
  if (q.length >= 2) {
    const re = new RegExp(escapeRe(q), 'i'), exams = res.locals.exams.filter((e) => re.test(e.name) || re.test(e.fullName || ''));
    const [series, papers, notes, articles] = await Promise.all([
      seriesCards({ $or: [{ title: re }, { examRef: { $in: exams.map((e) => e._id) } }] }, 12), Paper.find({ published: true, series: null, $or: [{ title: re }, { exam: { $in: exams.map((e) => e._id) } }] }).sort({ _id: -1 }).limit(12).populate('exam', 'name slug').lean(),
      Note.find({ active: true, $or: [{ title: re }, { subject: re }] }).select('title subject').limit(12).lean(), Article.find({ active: true, title: re, date: { $lte: new Date() } }).select('title slug date').sort({ date: -1 }).limit(12).lean(),
    ]);
    out = { exams, series, papers: await dress(req, papers), notes, articles };
  }
  res.render('search', { title: 'Search', q, ...out, count, total });
});

// ---------- student tools ----------
// A student may save or ask about a question only once its answers are open to them.
async function sawQuestion(user, qid) {
  if (await Question.exists({ _id: qid, practice: true })) return true;
  const { solutionsOpen } = require('../access');
  const done = await Attempt.find({ user: user._id, status: 'done', 'results.q': qid }).select('paper').populate('paper', 'showSolutions endsAt').lean();
  return done.some((a) => a.paper && solutionsOpen(a.paper));
}
r.post('/bookmarks/:id', needUser, async (req, res) => {
  const f = { user: req.user._id, question: id(req.params.id) };
  if ((await Bookmark.deleteOne(f)).deletedCount) return res.json({ saved: false });
  if (!(await sawQuestion(req.user, f.question))) fail(403, 'You can save a question after its answers open.');
  await Bookmark.updateOne(f, { $setOnInsert: f }, { upsert: true });
  res.json({ saved: true });
});
r.get('/saved', needUser, async (req, res) => {
  const list = (await Bookmark.find({ user: req.user._id }).sort({ _id: -1 }).limit(200).populate('question').lean()).filter((b) => b.question);
  res.render('saved', { title: 'Saved questions', side: true, list });
});
r.get('/doubts', on('doubts'), needUser, async (req, res) => {
  let q = null;
  if (req.query.question) { const x = id(req.query.question); if (await sawQuestion(req.user, x)) q = await Question.findById(x).lean(); }
  res.render('doubts', { title: 'My doubts', side: true, q, kind: req.query.kind === 'error' ? 'error' : 'doubt', list: await Doubt.find({ user: req.user._id }).sort({ _id: -1 }).limit(100).populate('question', 'text').lean() });
});
r.post('/doubts', on('doubts'), needUser, async (req, res) => {
  const b = req.body || {}, text = str(b.text, 3000);
  if (text.length < 5) fail(400, 'Write your doubt in a few words.');
  if (limited(`doubt:${req.user._id}`, 20, 3600_000)) fail(429, 'You have sent many doubts. Try again in an hour.');
  let question;
  if (str(b.question)) { question = id(b.question); if (!(await sawQuestion(req.user, question))) fail(403, 'You can ask about a question after its answers open.'); }
  await Doubt.create({ user: req.user._id, kind: b.kind === 'error' ? 'error' : 'doubt', question, exam: req.user.exam, text });
  res.redirect(`/doubts?ok=${encodeURIComponent('Sent. The reply will appear on this page.')}`);
});
r.get('/inbox', needUser, async (req, res) => {
  await User.updateOne({ _id: req.user._id }, { $set: { seenAt: new Date() } });
  const replies = await Doubt.find({ user: req.user._id, status: 'answered' }).sort({ repliedAt: -1 }).limit(20).lean();
  res.locals.unread = false;
  res.render('inbox', { title: 'Notifications', side: true, replies, seen: req.user.seenAt });
});
module.exports = r;
