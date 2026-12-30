// Fills an EMPTY database with a sample CSAT series: 3 phases, 15 papers, 300 generated practice questions and 3 plans.
// npm run seed                      sample series only
// npm run seed -- --demo-students   also adds 12 sample students with results for Test 1, to show the ranking
const fs = require('fs');
if (fs.existsSync('.env')) process.loadEnvFile('.env');
const crypto = require('crypto');
const { connect, mongoose, User, Series, Plan, Question, Paper, Attempt } = require('../src/db');
const { finish } = require('../src/scoring');

const R = (a, b) => crypto.randomInt(a, b + 1);
const pick = (l) => l[R(0, l.length - 1)];
const fmt = (n) => String(Math.round(n * 100) / 100);
// Each maker returns [topic, difficulty, English, Hindi, answer, unit English, unit Hindi, working, near misses]
const makers = [
  () => { const p = pick([5, 10, 15, 20, 25, 30, 40, 60]), n = R(4, 45) * 20, a = (p * n) / 100; return ['Percentage', 'easy', `What is ${p}% of ${n}?`, `${n} का ${p}% कितना है?`, a, '', '', `${n} × ${p}/100 = ${fmt(a)}`, [a + p, a / 2, a + 10, a * 2]]; },
  () => { const a = R(8, 60) * 5, p = pick([10, 20, 25, 40, 50]), f = (a * (100 + p)) / 100; return ['Percentage', 'medium', `A number increased by ${p}% becomes ${fmt(f)}. What is the number?`, `किसी संख्या में ${p}% की वृद्धि करने पर वह ${fmt(f)} हो जाती है। वह संख्या क्या है?`, a, '', '', `x × ${100 + p}/100 = ${fmt(f)}, so x = ${a}`, [(f * (100 - p)) / 100, a + 10, a - 5, a + 25]]; },
  () => { const c = R(4, 60) * 50, p = pick([5, 10, 12, 20, 25, 30]), s = (c * (100 + p)) / 100; return ['Profit and loss', 'easy', `An article bought for ₹${c} is sold at a profit of ${p}%. What is the selling price?`, `₹${c} में खरीदी गई वस्तु ${p}% लाभ पर बेची जाती है। विक्रय मूल्य क्या है?`, s, '₹', '₹', `${c} × ${100 + p}/100 = ${fmt(s)}`, [c + p, s + 50, s - 20, (c * (100 - p)) / 100]]; },
  () => { const s = R(6, 30) * 6, d = R(2, 9), t = s * d; return ['Speed, time and distance', 'easy', `A bus covers ${t} km in ${d} hours at a steady speed. What is its speed in km/h?`, `एक बस समान चाल से ${d} घंटे में ${t} किमी चलती है। उसकी चाल किमी/घंटा में क्या है?`, s, '', '', `${t} ÷ ${d} = ${s}`, [s + 6, s - 6, s + 12, s * 2]]; },
  () => { const k = R(2, 6), v = k * 18, l = R(6, 20) * k * 5, t = l / (k * 5); return ['Speed, time and distance', 'hard', `A train ${l} m long runs at ${v} km/h. How many seconds does it take to pass a pole?`, `${l} मीटर लंबी रेलगाड़ी ${v} किमी/घंटा की चाल से चल रही है। एक खंभे को पार करने में उसे कितने सेकंड लगेंगे?`, t, '', '', `${v} km/h = ${k * 5} m/s, and ${l} ÷ ${k * 5} = ${t}`, [t + 2, t - 2, t + 5, t * 2]]; },
  () => { const [a, b] = pick([[10, 15], [12, 6], [20, 30], [12, 24], [30, 15], [20, 5], [18, 9], [28, 21], [36, 18], [60, 30], [40, 10], [24, 48], [45, 90], [60, 40], [6, 3], [30, 20], [42, 21], [35, 14]]), t = (a * b) / (a + b); return ['Time and work', 'medium', `A finishes a job in ${a} days and B in ${b} days. In how many days will they finish it together?`, `A किसी काम को ${a} दिन में और B ${b} दिन में पूरा करता है। दोनों मिलकर उसे कितने दिन में पूरा करेंगे?`, t, '', '', `(${a} × ${b}) ÷ (${a} + ${b}) = ${fmt(t)}`, [t + 2, (a + b) / 2, t + 4, t + 1]]; },
  () => { const s = R(1, 25), d = R(2, 12), l = [0, 1, 2, 3, 4].map((i) => s + i * d); return ['Number series', 'easy', `Find the next number: ${l.join(', ')}, ?`, `अगली संख्या ज्ञात कीजिए: ${l.join(', ')}, ?`, s + 5 * d, '', '', `Each number is ${d} more than the one before it.`, [s + 5 * d + 1, s + 6 * d, s + 5 * d - 2, s + 5 * d + 3]]; },
  () => { const s = R(1, 20), l = [s]; for (let i = 1; i < 6; i++) l.push(l[i - 1] + i * 2 + (s % 3)); const a = l.pop(); return ['Number series', 'medium', `Find the next number: ${l.join(', ')}, ?`, `अगली संख्या ज्ञात कीजिए: ${l.join(', ')}, ?`, a, '', '', `The gaps grow by 2 each time, so the next gap is ${a - l.at(-1)}.`, [a - 2, a + 2, a + 4, a - 1]]; },
  () => { const x = R(2, 7), y = x + R(1, 5), k = R(5, 40), big = y * k; return ['Ratio', 'easy', `₹${(x + y) * k} is divided between two people in the ratio ${x} : ${y}. What is the larger share?`, `₹${(x + y) * k} को दो व्यक्तियों में ${x} : ${y} के अनुपात में बाँटा जाता है। बड़ा हिस्सा कितना है?`, big, '₹', '₹', `${(x + y) * k} × ${y}/${x + y} = ${big}`, [x * k, big + k, big - k, big + 10]]; },
  () => { const n = R(4, 9), m = R(15, 60), x = m + n + 1; return ['Average', 'hard', `The average of ${n} numbers is ${m}. When the number ${x} is added, what is the new average?`, `${n} संख्याओं का औसत ${m} है। संख्या ${x} जोड़ने पर नया औसत क्या होगा?`, m + 1, '', '', `(${n} × ${m} + ${x}) ÷ ${n + 1} = ${m + 1}`, [m, m + 2, m + 3, m - 1]]; },
  () => { const p = R(2, 40) * 500, r = R(3, 12), t = R(2, 5), a = (p * r * t) / 100; return ['Simple interest', 'medium', `Find the simple interest on ₹${p} at ${r}% a year for ${t} years.`, `₹${p} पर ${r}% वार्षिक दर से ${t} वर्ष का साधारण ब्याज ज्ञात कीजिए।`, a, '₹', '₹', `${p} × ${r} × ${t} ÷ 100 = ${a}`, [a / t, a + 100, a + p / 10, a * 2]]; },
];
function make() {
  const [topic, difficulty, en, hi, a, uE, , why, near] = pick(makers)();
  const wrong = [...new Set(near.map(fmt))].filter((x) => x !== fmt(a) && Number(x) > 0);
  for (let i = 3; wrong.length < 3; i += 4) if (!wrong.includes(fmt(a + i))) wrong.push(fmt(a + i));
  const opts = [fmt(a), ...wrong.slice(0, 3)];
  for (let i = 3; i > 0; i--) { const j = R(0, i); [opts[i], opts[j]] = [opts[j], opts[i]]; }
  return { type: 'single', subject: 'CSAT', topic, difficulty, text: { en, hi }, options: opts.map((o) => ({ en: uE + o, hi: '' })), answer: [opts.indexOf(fmt(a))], explanation: { en: why, hi: '' } };
}

(async () => {
  await connect();
  if ((await Series.countDocuments()) || (await Question.countDocuments())) throw new Error('This database already has papers or questions, so nothing was added. The seed only fills an empty database.');
  const seen = new Map();
  while (seen.size < 300) { const q = make(); seen.set(q.text.en, q); }
  const qs = await Question.insertMany([...seen.values()]);
  const series = await Series.create({ title: 'CSAT Test Series (sample)', slug: 'csat-sample', exam: 'UPSC Prelims', description: 'Sample series with generated practice questions. Replace it with your own papers.', phases: ['Phase 1', 'Phase 2', 'Phase 3'], published: true });
  const papers = await Paper.insertMany([...Array(15).keys()].map((i) => ({
    series: series._id, phase: Math.floor(i / 5), order: i + 1, title: `CSAT Test ${i + 1}`, durationMin: 30, free: i === 0, published: true,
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
  console.log('Sample series added: 15 papers, 300 questions, 3 plans.');
  await mongoose.disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
