// Things every page needs: settings, the exam menu and running announcements. Kept for 20 seconds.
const { Setting, Category, Exam, Announcement, Page } = require('./db');

// Parts of the student site that an administrator can switch off.
const MODULES = [
  { key: 'series', href: '/test-series', label: 'Test series', icon: 'layers' },
  { key: 'live', href: '/live-tests', label: 'Live tests', icon: 'radio' },
  { key: 'pyq', href: '/previous-papers', label: 'Previous papers', icon: 'history' },
  { key: 'practice', href: '/practice', label: 'Practice', icon: 'target' },
  { key: 'pass', href: '/pass', label: 'Pass', icon: 'badge-check' },
  { key: 'quiz', href: '/quizzes', label: 'Quizzes', icon: 'zap' },
  { key: 'notes', href: '/notes', label: 'Study notes', icon: 'book-open' },
  { key: 'articles', href: '/current-affairs', label: 'Current affairs', icon: 'newspaper' },
  { key: 'classes', href: '/classes', label: 'Live classes', icon: 'video' },
  { key: 'books', href: '/books', label: 'Books', icon: 'library' },
  { key: 'doubts', href: '/doubts', label: 'Ask a doubt', icon: 'message-circle-question' },
];
let cache = null;
async function load() {
  if (cache && cache.until > Date.now()) return cache.data;
  const now = new Date();
  const [setting, categories, exams, news, pages_] = await Promise.all([
    Setting.findById('site').lean(), Category.find({ active: true }).sort({ order: 1, name: 1 }).lean(), Exam.find({ active: true }).select('name fullName slug category popular image order summary').sort({ order: 1, name: 1 }).lean(),
    Announcement.find({ active: true, $and: [{ $or: [{ startsAt: null }, { startsAt: { $lte: now } }] }, { $or: [{ endsAt: null }, { endsAt: { $gt: now } }] }] }).sort({ order: 1, createdAt: -1 }).limit(30).lean(),
    Page.find({ active: true }).select('title slug').sort({ order: 1, title: 1 }).lean(),
  ]);
  const site = { ...new Setting({ _id: 'site' }).toObject(), ...setting };
  for (const c of categories) c.exams = exams.filter((e) => String(e.category) === String(c._id));
  const shown = new Set(categories.map((c) => String(c._id)));
  const data = { pages_, site, menu: categories.filter((c) => c.exams.length), exams: exams.filter((e) => shown.has(String(e.category))), bar: news.find((n) => n.place !== 'inbox') || null, inbox: news.filter((n) => n.place !== 'bar'), on: MODULES.filter((m) => !site.hidden.includes(m.key)) };
  cache = { data, until: Date.now() + 20_000 };
  return data;
}
const refresh = () => { cache = null; };
module.exports = { MODULES, load, refresh };
