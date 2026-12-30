const mongoose = require('mongoose');
const { Schema } = mongoose;
const Id = Schema.Types.ObjectId;
const ts = { timestamps: true };
const bi = () => ({ en: { type: String, default: '' }, hi: { type: String, default: '' } });

const User = mongoose.model('User', new Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true },
  phone: String,
  passHash: { type: String, required: true },
  role: { type: String, enum: ['student', 'admin', 'editor', 'support'], default: 'student' },
  exam: { type: Id, ref: 'Exam' }, // the exam a student is preparing for
  seenAt: Date, // when the student last opened the notifications
  blocked: { type: Boolean, default: false },
}, ts));

const Session = mongoose.model('Session', new Schema({
  _id: String, // sha256 of the cookie token
  user: { type: Id, ref: 'User', index: true },
  expiresAt: { type: Date, index: { expires: 0 } },
}));

const Setting = mongoose.model('Setting', new Schema({
  _id: String,
  siteName: { type: String, default: 'Pratiyogita Darpan Test Series' },
  heroTitle: { type: String, default: 'असली परीक्षा जैसा अभ्यास, हर टेस्ट के बाद पूरा विश्लेषण' },
  heroText: { type: String, default: 'Mock tests, live tests, previous papers and topic practice. Finish a paper and see your answers, analysis and rank at once.' },
  phone: { type: String, default: '' },
  email: { type: String, default: '' },
  payNote: { type: String, default: 'Pay by UPI or bank transfer, then enter the transaction reference here. Your papers open once we confirm the payment.' },
  logo: { type: String, default: '' },
  address: { type: String, default: '' },
  whatsapp: { type: String, default: '' },
  facebook: { type: String, default: '' }, instagram: { type: String, default: '' }, youtube: { type: String, default: '' }, telegram: { type: String, default: '' },
  hidden: { type: [String], default: [] }, // modules switched off for students
}));

// ---------- catalogue and content ----------
const base = () => ({ order: { type: Number, default: 0 }, active: { type: Boolean, default: true }, sample: Boolean });
const need = { type: String, required: true };
const text = { type: String, default: '' };
const Category = mongoose.model('Category', new Schema({ name: need, slug: { type: String, unique: true, required: true }, icon: { type: String, default: 'briefcase' }, ...base() }, ts));
const Exam = mongoose.model('Exam', new Schema({
  category: { type: Id, ref: 'Category', required: true, index: true }, name: need, fullName: text, slug: { type: String, unique: true, required: true },
  image: text, summary: text, about: text, pattern: text, syllabus: text, eligibility: text, dates: text, popular: { type: Boolean, default: false }, ...base(),
}, ts));
const Note = mongoose.model('Note', new Schema({ title: need, exam: { type: Id, ref: 'Exam' }, subject: text, body: text, file: text, free: { type: Boolean, default: true }, ...base() }, ts));
const Article = mongoose.model('Article', new Schema({
  title: need, slug: { type: String, unique: true, required: true }, type: { type: String, enum: ['current-affairs', 'exam-update', 'blog'], default: 'current-affairs' },
  exam: { type: Id, ref: 'Exam' }, summary: text, image: text, body: text, date: { type: Date, default: Date.now }, ...base(),
}, ts));
Article.schema.index({ type: 1, date: -1 });
const LiveClass = mongoose.model('LiveClass', new Schema({ title: need, exam: { type: Id, ref: 'Exam' }, teacher: text, startsAt: { type: Date, required: true }, minutes: { type: Number, default: 60 }, link: text, recording: text, free: { type: Boolean, default: true }, ...base() }, ts));
const Book = mongoose.model('Book', new Schema({ title: need, exam: { type: Id, ref: 'Exam' }, author: text, image: text, mrp: { type: Number, default: 0 }, price: { type: Number, default: 0 }, link: text, ...base() }, ts));
const Pass = mongoose.model('Pass', new Schema({ name: need, days: { type: Number, default: 365, min: 1 }, mrp: { type: Number, default: 0 }, price: { type: Number, required: true, min: 0 }, features: { type: [String], default: [] }, best: { type: Boolean, default: false }, ...base() }, ts));
const Coupon = mongoose.model('Coupon', new Schema({
  code: { type: String, unique: true, required: true, uppercase: true }, kind: { type: String, enum: ['percent', 'flat'], default: 'percent' }, value: { type: Number, required: true, min: 0 },
  maxDiscount: { type: Number, default: 0 }, maxUses: { type: Number, default: 0 }, perUser: { type: Number, default: 1 }, startsAt: Date, endsAt: Date, appliesTo: { type: String, enum: ['all', 'pass', 'plan'], default: 'all' }, ...base(),
}, ts));
const Announcement = mongoose.model('Announcement', new Schema({ title: need, body: text, link: text, linkText: text, place: { type: String, enum: ['bar', 'inbox', 'both'], default: 'both' }, startsAt: Date, endsAt: Date, ...base() }, ts));
const Faq = mongoose.model('Faq', new Schema({ question: need, answer: need, ...base() }, ts));
const Testimonial = mongoose.model('Testimonial', new Schema({ name: need, exam: text, result: text, quote: text, image: text, ...base() }, ts));
const Page = mongoose.model('Page', new Schema({ title: need, slug: { type: String, unique: true, required: true }, body: text, ...base() }, ts));

// ---------- student tools ----------
const Bookmark = mongoose.model('Bookmark', new Schema({ user: { type: Id, required: true }, question: { type: Id, ref: 'Question', required: true } }, ts));
Bookmark.schema.index({ user: 1, question: 1 }, { unique: true });
const PracticeAnswer = mongoose.model('PracticeAnswer', new Schema({ user: { type: Id, required: true }, question: { type: Id, ref: 'Question', required: true }, r: Number }, ts));
PracticeAnswer.schema.index({ user: 1, question: 1 }, { unique: true });
const Doubt = mongoose.model('Doubt', new Schema({
  user: { type: Id, ref: 'User', required: true, index: true }, kind: { type: String, enum: ['doubt', 'error'], default: 'doubt' }, question: { type: Id, ref: 'Question' }, exam: { type: Id, ref: 'Exam' },
  text: need, reply: text, repliedBy: { type: Id, ref: 'User' }, repliedAt: Date, status: { type: String, enum: ['open', 'answered'], default: 'open', index: true },
}, ts));
const Log = mongoose.model('Log', new Schema({ user: { type: Id, ref: 'User' }, text: String, url: String }, ts));
Log.schema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 86400 });

// A series is one "set of papers". Papers sit in phases, and plans sell phases.
const Series = mongoose.model('Series', new Schema({
  title: { type: String, required: true },
  slug: { type: String, required: true, unique: true },
  exam: { type: String, default: '' }, // free text shown when no exam is linked
  examRef: { type: Id, ref: 'Exam', index: true },
  popular: { type: Boolean, default: false },
  sample: Boolean,
  description: { type: String, default: '' },
  phases: { type: [String], default: ['Phase 1'] },
  published: { type: Boolean, default: false },
}, ts));

const Plan = mongoose.model('Plan', new Schema({
  series: { type: Id, ref: 'Series', required: true, index: true },
  name: { type: String, required: true },
  mrp: { type: Number, default: 0 },
  price: { type: Number, default: 0 },
  phases: { type: [Number], default: [] },
  features: { type: [String], default: [] },
  best: { type: Boolean, default: false },
  active: { type: Boolean, default: true },
  validityDays: { type: Number, default: 365 },
}, ts));

const Question = mongoose.model('Question', new Schema({
  type: { type: String, enum: ['single', 'multi', 'numeric'], default: 'single' },
  subject: { type: String, default: 'General', index: true },
  topic: { type: String, default: '' },
  difficulty: { type: String, enum: ['easy', 'medium', 'hard'], default: 'medium' },
  passage: bi(),
  text: bi(),
  image: { type: String, default: '' },
  options: [new Schema(bi(), { _id: false })],
  answer: { type: [Number], default: [] }, // indexes of the correct options
  value: Number, // numeric answers
  tolerance: { type: Number, default: 0 },
  explanation: bi(),
  explanationImage: { type: String, default: '' },
  practice: { type: Boolean, default: false, index: true }, // shown in topic practice, with its answer
  sample: Boolean,
}, ts));

const Paper = mongoose.model('Paper', new Schema({
  series: { type: Id, ref: 'Series', index: true }, // empty for quizzes, live tests and other single papers
  exam: { type: Id, ref: 'Exam', index: true },
  kind: { type: String, enum: ['mock', 'sectional', 'live', 'quiz', 'pyq'], default: 'mock', index: true },
  year: Number, // previous year papers
  sample: Boolean,
  phase: { type: Number, default: 0 },
  order: { type: Number, default: 0 },
  title: { type: String, required: true },
  instructions: { type: String, default: '' },
  durationMin: { type: Number, default: 120, min: 1, max: 600 },
  attemptsAllowed: { type: Number, default: 1, min: 1, max: 20 },
  startsAt: Date,
  endsAt: Date,
  free: { type: Boolean, default: false },
  showSolutions: { type: String, enum: ['submit', 'end'], default: 'submit' },
  published: { type: Boolean, default: false },
  sections: [new Schema({
    name: { type: String, default: 'Section' },
    marks: { type: Number, default: 1 },
    negative: { type: Number, default: 0 }, // share of the question's marks
    questions: [{ type: Id, ref: 'Question' }],
  })],
}, ts));
Paper.schema.index({ 'sections.questions': 1 });

const Enrolment = mongoose.model('Enrolment', new Schema({
  user: { type: Id, ref: 'User', required: true, index: true },
  kind: { type: String, enum: ['plan', 'pass'], default: 'plan' },
  series: { type: Id, ref: 'Series', index: true },
  plan: { type: Id, ref: 'Plan' },
  pass: { type: Id, ref: 'Pass' },
  listPrice: Number, // before the coupon
  coupon: { type: String, default: '' },
  planName: String,
  phases: [Number],
  price: { type: Number, default: 0 },
  reference: { type: String, default: '' },
  status: { type: String, enum: ['pending', 'active', 'rejected'], default: 'pending', index: true },
  expiresAt: Date,
}, ts));

const attemptSchema = new Schema({
  user: { type: Id, ref: 'User', required: true },
  paper: { type: Id, ref: 'Paper', required: true },
  series: { type: Id, ref: 'Series' },
  no: { type: Number, required: true }, // attempt 1 is the one that is ranked
  status: { type: String, enum: ['running', 'done'], default: 'running' },
  startedAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
  submittedAt: Date,
  auto: { type: Boolean, default: false },
  answers: { type: Schema.Types.Mixed, default: {} }, // questionId -> { v, m, t }
  results: [new Schema({ q: Id, r: Number, t: Number }, { _id: false })], // r: 1 right, -1 wrong, 0 blank
  score: { type: Number, default: null },
  maxScore: Number,
  correct: Number,
  wrong: Number,
  blank: Number,
  timeTaken: Number,
}, { timestamps: true, minimize: false });
attemptSchema.index({ user: 1, paper: 1, no: 1 }, { unique: true });
attemptSchema.index({ paper: 1, no: 1, status: 1, score: -1, timeTaken: 1 });
attemptSchema.index({ status: 1, expiresAt: 1 });
attemptSchema.index({ series: 1, no: 1, status: 1 });
const Attempt = mongoose.model('Attempt', attemptSchema);

async function connect(url = process.env.MONGO_URL || 'mongodb://127.0.0.1:27017/testseries') {
  await mongoose.connect(url, { serverSelectionTimeoutMS: 8000 });
  await Promise.all(Object.values(mongoose.models).map((m) => m.init()));
}

module.exports = { mongoose, connect, ...mongoose.models };
