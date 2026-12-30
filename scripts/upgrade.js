// Moves a version 1 database to version 2. It only adds: nothing you entered is changed or removed. Safe to run again.
// npm run upgrade                 exam categories, exams, help questions and draft pages
// npm run upgrade -- --samples    also one or two labelled samples for each new module
const fs = require('fs');
if (fs.existsSync('.env')) process.loadEnvFile('.env');
const { connect, mongoose, Exam, Series, Paper, Enrolment } = require('../src/db');
const { addBase, addSamples } = require('./samples');

(async () => {
  await connect();
  await addBase(console.log);
  await Enrolment.updateMany({ kind: { $exists: false } }, { $set: { kind: 'plan' } }, { timestamps: false });
  await Paper.updateMany({ kind: { $exists: false } }, { $set: { kind: 'mock' } }, { timestamps: false });
  const upsc = await Exam.findOne({ slug: 'upsc-cse' });
  if (upsc) await Series.updateMany({ examRef: { $exists: false }, exam: /UPSC/i }, { $set: { examRef: upsc._id, popular: true } }, { timestamps: false });
  for (const s of await Series.find({ examRef: { $ne: null } }).lean()) await Paper.updateMany({ series: s._id, exam: { $exists: false } }, { $set: { exam: s.examRef } }, { timestamps: false });
  if (process.argv.includes('--samples')) await addSamples(console.log);
  const left = await Series.countDocuments({ examRef: null });
  console.log(`The database is ready for version 2.${left ? ` ${left} test series have no exam yet. Choose one for each in the admin.` : ''}`);
  await mongoose.disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
