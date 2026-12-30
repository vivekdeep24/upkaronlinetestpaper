// Who may open which paper.
const { Enrolment, Paper, Series } = require('./db');
const { fail, id, round2 } = require('./util');

const valid = () => ({ status: 'active', $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] });
async function rights(user) {
  if (!user) return { pass: null, phases: new Map() };
  const list = await Enrolment.find({ user: user._id, ...valid() }).lean();
  const phases = new Map();
  for (const e of list.filter((x) => x.series)) { const k = String(e.series), set = phases.get(k) || new Set(); e.phases.forEach((p) => set.add(p)); phases.set(k, set); }
  return { pass: list.filter((x) => x.kind === 'pass').sort((a, b) => (b.expiresAt || 0) - (a.expiresAt || 0))[0] || null, phases };
}
const mayOpen = (r, p) => p.free || !!r.pass || !!(p.series && r.phases.get(String(p.series._id || p.series))?.has(p.phase));
function windowState(p, now = new Date()) {
  if (p.startsAt && now < p.startsAt) return 'soon';
  if (p.endsAt && now > p.endsAt) return 'closed';
  return 'open';
}
const solutionsOpen = (p) => p.showSolutions === 'submit' || (p.endsAt && new Date() > p.endsAt);
const count = (p) => p.sections.reduce((n, s) => n + s.questions.length, 0);
const total = (p) => round2(p.sections.reduce((n, s) => n + s.questions.length * s.marks, 0));
async function openPaper(req) {
  const paper = await Paper.findOne({ _id: id(req.params.id), published: true }).populate('exam', 'name slug').lean();
  const series = paper?.series && (await Series.findOne({ _id: paper.series, published: true }).lean());
  if (!paper || (paper.series && !series)) fail(404, 'This paper is not available.');
  return { paper, series: series || null, allowed: mayOpen(await rights(req.user), paper) };
}
module.exports = { rights, mayOpen, windowState, solutionsOpen, count, total, openPaper, valid };
