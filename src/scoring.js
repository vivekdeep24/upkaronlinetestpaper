const { Attempt, Paper, Question } = require('./db');
const { round2 } = require('./util');

const GRACE_MS = 20_000; // lets the last save of a paper arrive on a slow connection

// 1 right, -1 wrong, 0 not answered
function judge(q, v) {
  if (q.type === 'numeric') {
    const s = v == null ? '' : String(v).trim();
    if (s === '') return 0;
    const n = Number(s);
    if (!Number.isFinite(n)) return -1;
    return Math.abs(n - q.value) <= (q.tolerance || 0) + 1e-9 ? 1 : -1;
  }
  const picked = Array.isArray(v) ? [...new Set(v)].sort() : [];
  if (!picked.length) return 0;
  const right = [...q.answer].sort();
  // A single-choice question may have more than one accepted option when a key is corrected.
  if (q.type === 'single') return picked.length === 1 && right.includes(picked[0]) ? 1 : -1;
  return picked.length === right.length && picked.every((p, i) => p === right[i]) ? 1 : -1;
}

function scoreAnswers(paper, questions, answers) {
  const out = { results: [], score: 0, maxScore: 0, correct: 0, wrong: 0, blank: 0 };
  for (const s of paper.sections) {
    for (const qid of s.questions) {
      const q = questions.get(String(qid));
      if (!q) continue;
      const a = (answers || {})[String(qid)] || {};
      const r = judge(q, a.v);
      out.results.push({ q: qid, r, t: a.t || 0 });
      out.maxScore += s.marks;
      if (r === 1) { out.score += s.marks; out.correct++; } else if (r === -1) { out.score -= s.marks * s.negative; out.wrong++; } else out.blank++;
    }
  }
  out.score = round2(out.score);
  out.maxScore = round2(out.maxScore);
  return out;
}

async function paperQuestions(paper) {
  const ids = paper.sections.flatMap((s) => s.questions);
  const list = await Question.find({ _id: { $in: ids } }).lean();
  return new Map(list.map((q) => [String(q._id), q]));
}

async function finish(attemptId, auto = false) {
  // Close first so that no later save can change the answers, then score what was saved.
  const now = new Date();
  await Attempt.updateOne({ _id: attemptId, status: 'running' }, { $set: { status: 'done', submittedAt: now, auto } });
  const a = await Attempt.findById(attemptId).lean();
  if (!a || a.score != null) return a;
  const paper = await Paper.findById(a.paper).lean();
  const res = scoreAnswers(paper, await paperQuestions(paper), a.answers);
  const end = Math.min(a.submittedAt.getTime(), a.expiresAt.getTime());
  res.timeTaken = Math.max(0, Math.round((end - a.startedAt.getTime()) / 1000));
  await Attempt.updateOne({ _id: attemptId }, { $set: res });
  statsCache.delete(String(a.paper));
  return { ...a, ...res };
}

async function sweep() {
  const late = await Attempt.find({ $or: [
    { status: 'running', expiresAt: { $lt: new Date(Date.now() - GRACE_MS) } },
    { status: 'done', score: null, submittedAt: { $lt: new Date(Date.now() - GRACE_MS) } }, // interrupted while scoring
  ] }).select('_id').limit(500).lean();
  for (const a of late) await finish(a._id, true);
}

// Used after an answer key or the marks change.
async function rescore(paperId) {
  const paper = await Paper.findById(paperId).lean();
  const qs = await paperQuestions(paper);
  let ops = [], n = 0;
  const flush = async () => { if (ops.length) await Attempt.bulkWrite(ops); ops = []; };
  for await (const a of Attempt.find({ paper: paperId, status: 'done' }).select('answers').lean().cursor()) {
    ops.push({ updateOne: { filter: { _id: a._id }, update: { $set: scoreAnswers(paper, qs, a.answers) } } });
    n++;
    if (ops.length >= 200) await flush();
  }
  await flush();
  statsCache.delete(String(paperId));
  return n;
}

const ranked = (paper) => ({ paper, no: 1, status: 'done', score: { $ne: null } });
async function rankOf(a) {
  const [ahead, total, below] = await Promise.all([
    Attempt.countDocuments({ ...ranked(a.paper), $or: [{ score: { $gt: a.score } }, { score: a.score, timeTaken: { $lt: a.timeTaken } }] }),
    Attempt.countDocuments(ranked(a.paper)),
    Attempt.countDocuments({ ...ranked(a.paper), score: { $lte: a.score } }),
  ]);
  return { rank: ahead + 1, total, percentile: total ? round2((below / total) * 100) : 100 };
}

async function leaderboard(paperId, limit = 100) {
  const rows = await Attempt.find(ranked(paperId)).sort({ score: -1, timeTaken: 1, submittedAt: 1 }).limit(limit)
    .select('user score maxScore correct wrong timeTaken submittedAt').populate('user', 'name').lean();
  let rank = 0;
  rows.forEach((r, i) => {
    const p = rows[i - 1];
    if (!p || p.score !== r.score || p.timeTaken !== r.timeTaken) rank = i + 1;
    r.rank = rank;
  });
  return rows;
}

async function seriesLeaderboard(seriesId, limit = 100) {
  const papers = await Paper.distinct('_id', { series: seriesId });
  const rows = await Attempt.aggregate([
    { $match: { paper: { $in: papers }, no: 1, status: 'done', score: { $ne: null } } },
    { $group: { _id: '$user', score: { $sum: '$score' }, maxScore: { $sum: '$maxScore' }, papers: { $sum: 1 }, timeTaken: { $sum: '$timeTaken' } } },
    { $sort: { score: -1, timeTaken: 1 } }, { $limit: limit },
    { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } }, { $unwind: '$user' },
    { $project: { score: { $round: ['$score', 2] }, maxScore: 1, papers: 1, timeTaken: 1, 'user._id': 1, 'user.name': 1 } },
  ]);
  let rank = 0;
  rows.forEach((r, i) => {
    const p = rows[i - 1];
    if (!p || p.score !== r.score || p.timeTaken !== r.timeTaken) rank = i + 1;
    r.rank = rank;
  });
  return rows;
}

// Class averages, kept for a minute because every result page needs them.
const statsCache = new Map();
async function paperStats(paperId) {
  const key = String(paperId);
  const hit = statsCache.get(key);
  if (hit && hit.until > Date.now()) return hit.data;
  const [summary] = await Attempt.aggregate([
    { $match: ranked(paperId) },
    { $group: { _id: null, n: { $sum: 1 }, avg: { $avg: '$score' }, top: { $max: '$score' }, avgTime: { $avg: '$timeTaken' }, avgCorrect: { $avg: '$correct' }, scores: { $push: '$score' } } },
  ]);
  const perQ = await Attempt.aggregate([
    { $match: ranked(paperId) }, { $unwind: '$results' },
    { $group: { _id: '$results.q', right: { $sum: { $cond: [{ $eq: ['$results.r', 1] }, 1, 0] } }, time: { $avg: '$results.t' } } },
  ]);
  const data = { ...(summary || { n: 0, avg: 0, top: 0, avgTime: 0, avgCorrect: 0, scores: [] }), questions: new Map(perQ.map((q) => [String(q._id), q])) };
  statsCache.set(key, { data, until: Date.now() + 60_000 });
  return data;
}

function histogram(scores, max, mine) {
  if (scores.length < 5 || !(max > 0)) return null;
  const lo = Math.min(0, ...[scores.reduce((a, b) => Math.min(a, b), 0)]);
  const step = Math.max(1, Math.ceil((max - Math.floor(lo)) / 10));
  const start = Math.floor(lo / step) * step;
  const bins = [];
  for (let a = start; a < max; a += step) bins.push({ from: a, to: a + step, n: 0, mine: false });
  const at = (s) => Math.min(bins.length - 1, Math.max(0, Math.floor((s - start) / step)));
  for (const s of scores) bins[at(s)].n++;
  if (mine != null) bins[at(mine)].mine = true;
  return bins;
}

const clearStats = (paperId) => statsCache.delete(String(paperId));

module.exports = { clearStats, GRACE_MS, judge, scoreAnswers, paperQuestions, finish, sweep, rescore, rankOf, leaderboard, seriesLeaderboard, paperStats, histogram };
