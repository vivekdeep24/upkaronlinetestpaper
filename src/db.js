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
  role: { type: String, enum: ['student', 'admin'], default: 'student' },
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
  heroText: { type: String, default: 'Timed papers with negative marking. Submit, then see your answers, explanations and rank.' },
  phone: { type: String, default: '' },
  email: { type: String, default: '' },
  payNote: { type: String, default: 'Pay by UPI or bank transfer, then enter the transaction reference here. Your papers open once we confirm the payment.' },
  logo: { type: String, default: '' },
}));

// A series is one "set of papers". Papers sit in phases, and plans sell phases.
const Series = mongoose.model('Series', new Schema({
  title: { type: String, required: true },
  slug: { type: String, required: true, unique: true },
  exam: { type: String, default: '' },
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
}, ts));

const Paper = mongoose.model('Paper', new Schema({
  series: { type: Id, ref: 'Series', required: true, index: true },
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
  series: { type: Id, ref: 'Series', required: true, index: true },
  plan: { type: Id, ref: 'Plan' },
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
  series: { type: Id, ref: 'Series', required: true },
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

module.exports = { mongoose, connect, User, Session, Setting, Series, Plan, Question, Paper, Enrolment, Attempt };
