// Fills an EMPTY database with a sample CSAT series: 3 phases, 15 papers, 300 generated practice questions 3 plans and one or two samples for each module.
// npm run seed                      sample series only
// npm run seed -- --demo-students   also adds 12 sample students with results for Test 1, to show the ranking
const fs = require('fs');
if (fs.existsSync('.env')) process.loadEnvFile('.env');
const { connect, mongoose, User, Exam, Series, Plan, Question, Paper, Attempt } = require('../src/db');
const { R, questions, addBase, addSamples } = require('./samples');
const { finish } = require('../src/scoring');

(async () => {
  await connect();
  if ((await Series.countDocuments()) || (await Question.countDocuments())) throw new Error('This database already has papers or questions, so nothing was added. The seed only fills an empty database.');
  await addBase(console.log);
  const examRef = (await Exam.findOne({ slug: 'upsc-cse' }))?._id;
  const qs = await Question.insertMany(questions(300));
  const series = await Series.create({ title: 'CSAT Test Series (sample)', slug: 'csat-sample', exam: 'UPSC Prelims', examRef, popular: true, sample: true, description: 'Sample series with generated practice questions. Replace it with your own papers.', phases: ['Phase 1', 'Phase 2', 'Phase 3'], published: true });
  const papers = await Paper.insertMany([...Array(15).keys()].map((i) => ({
    series: series._id, phase: Math.floor(i / 5), exam: examRef, sample: true, order: i + 1, title: `CSAT Test ${i + 1}`, durationMin: 30, free: i === 0, published: true,
    sections: [{ name: 'CSAT', marks: 2.5, negative: 1 / 3, questions: qs.slice(i * 20, i * 20 + 20).map((q) => q._id) }],
  })));
  const plan = (name, mrp, price, phases, best) => ({ series: series._id, name, mrp, price, phases, best, features: [`${phases.length * 5} full CSAT tests`, 'Answers with explanations', 'Analysis by topic', 'Rank among all students'] });
  await Plan.insertMany([plan('CSAT Practice Plan', 5000, 1999, [0]), plan('CSAT Scorer Plan', 11000, 3999, [1, 2]), plan('CSAT Success Mastery Plan', 16000, 4999, [0, 1, 2], true)]);
  if (process.argv.includes('--demo-students')) {
    const paper = papers[0], first = qs.slice(0, 20);
    for (let n = 1; n <= 12; n++) {
      const u = await User.create({ name: `Sample student ${n}`, email: `sample${n}@example.invalid`, passHash: 'disabled:00', blocked: true });
      const skill = R(30, 92), startedAt = new Date(Date.now() - R(2, 72) * 36e5), answers = {};
      for (const q of first) { const roll = R(1, 100); answers[q._id] = { v: roll > 90 ? null : R(1, 100) <= skill ? q.answer : [(q.answer[0] + 1) % 4], m: false, t: R(20, 85) }; }
      const a = await Attempt.create({ user: u._id, paper: paper._id, series: series._id, no: 1, startedAt, expiresAt: new Date(startedAt.getTime() + R(15, 30) * 60000), answers });
      await finish(a._id);
    }
  }
  await addSamples(console.log);
  console.log('Sample series added: 15 papers, 300 questions, 3 plans.');
  await mongoose.disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
