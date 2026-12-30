// The starting exam list and the labelled sample content. Used by seed.js and upgrade.js.
const crypto = require('crypto');
const M = require('../src/db');
const { slugify } = require('../src/util');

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
  return { sample: true, type: 'single', subject: 'CSAT', topic, difficulty, text: { en, hi }, options: opts.map((o) => ({ en: uE + o, hi: '' })), answer: [opts.indexOf(fmt(a))], explanation: { en: why, hi: '' } };
}


function questions(n, extra = {}) { const seen = new Map(); while (seen.size < n) { const q = make(); seen.set(q.text.en, { ...q, ...extra }); } return [...seen.values()]; }

// Category, icon, then exams as "short name|full name". A star marks the ones shown on the home page.
const CATALOGUE = [
  ['Civil Services', 'landmark', ['*UPSC CSE|Union Public Service Commission Civil Services Examination', 'UPSC CAPF AC|UPSC Central Armed Police Forces (Assistant Commandants)', '*UPPSC PCS|Uttar Pradesh Combined State / Upper Subordinate Services', 'BPSC|Bihar Public Service Commission Combined Competitive Examination', 'MPPSC|Madhya Pradesh State Service Examination', 'RPSC RAS|Rajasthan State and Subordinate Services']],
  ['SSC', 'briefcase', ['*SSC CGL|SSC Combined Graduate Level', '*SSC CHSL|SSC Combined Higher Secondary Level', 'SSC MTS|SSC Multi Tasking Staff', 'SSC GD Constable|SSC General Duty Constable', 'SSC CPO|SSC Sub-Inspector in Delhi Police and CAPFs']],
  ['Banking', 'building-2', ['*IBPS PO|IBPS Probationary Officer', 'IBPS Clerk|IBPS Clerical Cadre', '*SBI PO|State Bank of India Probationary Officer', 'SBI Clerk|State Bank of India Junior Associate', 'IBPS RRB|IBPS Regional Rural Banks']],
  ['Railways', 'train-front', ['*RRB NTPC|RRB Non-Technical Popular Categories', 'RRB Group D|RRB Level 1 posts', 'RRB ALP|RRB Assistant Loco Pilot', 'RRB JE|RRB Junior Engineer']],
  ['Teaching', 'graduation-cap', ['*CTET|Central Teacher Eligibility Test', 'UPTET|Uttar Pradesh Teacher Eligibility Test', 'UGC NET|UGC National Eligibility Test', 'KVS|Kendriya Vidyalaya Sangathan recruitment', 'SUPER TET|Uttar Pradesh Assistant Teacher Recruitment']],
  ['Defence', 'shield', ['NDA|National Defence Academy and Naval Academy Examination', 'CDS|Combined Defence Services Examination', 'AFCAT|Air Force Common Admission Test', 'Agniveer|Agnipath scheme recruitment']],
  ['Police', 'shield', ['UP Police Constable|Uttar Pradesh Police Constable', 'UP Police SI|Uttar Pradesh Police Sub-Inspector', 'Delhi Police Constable|Delhi Police Constable (Executive)', 'Bihar Police|Bihar Police Constable']],
  ['Engineering Recruitment', 'cog', ['SSC JE|SSC Junior Engineer', 'GATE|Graduate Aptitude Test in Engineering', 'UPSC ESE|UPSC Engineering Services Examination']],
  ['State Govt. Exams', 'map', ['UPSSSC PET|Uttar Pradesh Preliminary Eligibility Test', 'UPSSSC Lekhpal|Uttar Pradesh Revenue Lekhpal', 'BSSC CGL|Bihar Combined Graduate Level', 'MPESB Patwari|Madhya Pradesh Patwari']],
  ['Insurance', 'umbrella', ['LIC AAO|LIC Assistant Administrative Officer', 'LIC ADO|LIC Apprentice Development Officer', 'NIACL AO|New India Assurance Administrative Officer']],
  ['Other Govt. Exams', 'users', ['EPFO SSA|EPFO Social Security Assistant', 'FCI|Food Corporation of India recruitment', 'India Post GDS|Gramin Dak Sevak']],
];
const FAQS = [
  ['When do I see my answers and rank?', 'As soon as you finish a paper. Some live tests show the answers only after the test closes for everyone.'],
  ['What happens if my internet stops during a test?', 'Your answers are saved as you go. Open the site again and the test continues with the time that is left.'],
  ['Can I take a test in Hindi and English?', 'Yes, when a question has both languages you can switch between them at any time.'],
  ['How do I report a wrong question?', 'Open the solutions of your paper and choose **Report an error** under the question.'],
];
const PAGES = [['About us', 'Write about your organisation here.'], ['Contact us', 'Write your office address, phone and timings here.'], ['Terms of use', 'Paste your terms here before you publish this page.'], ['Privacy policy', 'Paste your privacy policy here before you publish this page.'], ['Refund policy', 'Paste your refund policy here before you publish this page.']];

// Safe to run again: each group is filled only while it is empty.
async function addBase(say = () => {}) {
  if (!(await M.Category.countDocuments()) && !(await M.Exam.countDocuments())) {
    let n = 0;
    for (const [i, [name, icon, exams]] of CATALOGUE.entries()) {
      const c = await M.Category.create({ name, icon, slug: slugify(name), order: i + 1 });
      await M.Exam.insertMany(exams.map((x, j) => { const [short, fullName] = x.replace('*', '').split('|'); n++; return { category: c._id, name: short, fullName, slug: slugify(short), popular: x[0] === '*', order: j + 1 }; }));
    }
    say(`Added ${CATALOGUE.length} exam categories and ${n} exams.`);
  }
  if (!(await M.Faq.countDocuments())) { await M.Faq.insertMany(FAQS.map(([question, answer], i) => ({ question, answer, order: i + 1 }))); say('Added 4 help questions.'); }
  if (!(await M.Page.countDocuments())) { await M.Page.insertMany(PAGES.map(([title, body], i) => ({ title, slug: slugify(title), body, order: i + 1, active: false }))); say('Added 5 draft pages. They are hidden until you write them.'); }
}

async function addSamples(say = () => {}) {
  if (await M.Question.exists({ sample: true, practice: true })) { say('The sample content is already there.'); return; }
  const upsc = await M.Exam.findOne({ slug: 'upsc-cse' }), exam = upsc?._id, D = 864e5, now = Date.now();
  await M.Question.insertMany(questions(90, { practice: true, subject: 'Quantitative Aptitude' }));
  const qs = await M.Question.insertMany(questions(45));
  const part = (a, b, marks, negative) => [{ name: 'Quantitative Aptitude', marks, negative, questions: qs.slice(a, b).map((q) => q._id) }];
  await M.Paper.insertMany([
    { title: 'Daily aptitude quiz (sample)', kind: 'quiz', exam, durationMin: 10, attemptsAllowed: 5, free: true, published: true, sample: true, sections: part(0, 10, 1, 0) },
    { title: 'Weekly quiz (sample)', kind: 'quiz', exam, durationMin: 10, attemptsAllowed: 5, free: true, published: true, sample: true, sections: part(10, 20, 1, 0) },
    { title: 'All India live test (sample)', kind: 'live', exam, durationMin: 20, free: true, published: true, sample: true, startsAt: now - 36e5, endsAt: now + 7 * D, sections: part(20, 35, 2, 0.25) },
    { title: 'Aptitude sectional test (sample)', kind: 'sectional', exam, durationMin: 10, attemptsAllowed: 3, free: false, published: true, sample: true, sections: part(35, 45, 2, 0.25) },
  ]);
  if (!(await M.Pass.countDocuments())) {
    const f = ['Every test series and paper', 'All notes and classes', 'Answers, analysis and rank'];
    await M.Pass.insertMany([['Monthly Pass (sample)', 30, 499, 299], ['Yearly Pass (sample)', 365, 2499, 999, true], ['6-month Pass (sample)', 180, 1499, 699]].map(([name, days, mrp, price, best]) => ({ name, days, mrp, price, best: !!best, features: f, sample: true, order: days })));
  }
  if (!(await M.Coupon.countDocuments())) await M.Coupon.create({ code: 'SAMPLE10', kind: 'percent', value: 10, maxDiscount: 200, sample: true });
  if (!(await M.Note.countDocuments())) await M.Note.insertMany([
    { title: 'Percentage: the short methods (sample)', subject: 'Quantitative Aptitude', exam, free: true, sample: true, body: '## Fractions to remember\n\n| Percent | Fraction |\n|---|---|\n| 12.5% | 1/8 |\n| 16.67% | 1/6 |\n| 20% | 1/5 |\n| 25% | 1/4 |\n| 33.33% | 1/3 |\n\n## Two changes one after another\n\nWhen a value changes by a% and then by b%, the total change is $a + b + \\frac{ab}{100}$ percent.\n\n**Example.** A price goes up by 20% and then down by 10%. The total change is 20 − 10 − 2 = 8% up.' },
    { title: 'Time and work: the one-day method (sample)', subject: 'Quantitative Aptitude', exam, free: false, sample: true, body: '## Work done in one day\n\nIf A finishes a job in $a$ days, A does $\\frac{1}{a}$ of it in one day.\n\nA and B together take $\\frac{ab}{a+b}$ days.\n\n**Example.** A takes 10 days and B takes 15 days. Together they take 150 ÷ 25 = 6 days.' },
  ]);
  if (!(await M.Article.countDocuments())) await M.Article.insertMany([
    { title: 'How to use this site to prepare (sample)', slug: 'how-to-use-this-site', type: 'blog', sample: true, summary: 'A simple weekly plan with practice, a quiz and one full paper.', body: '1. Practise ten questions a day on one topic.\n2. Take a quiz twice a week.\n3. Take one full paper every weekend, at the same time of day as your exam.\n4. Read the solutions of every question you got wrong, and save the ones you want to see again.' },
    { title: 'Sample current affairs post', slug: 'sample-current-affairs', type: 'current-affairs', sample: true, summary: 'Replace this with your daily current affairs.', body: 'Write the news of the day here. You can use headings, lists, tables and links.' },
    { title: 'Sample exam update', slug: 'sample-exam-update', type: 'exam-update', exam, sample: true, summary: 'Use exam updates for notices, admit cards and results.', body: 'Write the update here and link to the official notice.' },
  ]);
  if (!(await M.LiveClass.countDocuments())) await M.LiveClass.create({ title: 'Ratio and percentage doubt class (sample)', exam, startsAt: new Date(Math.ceil((now + 2 * D) / 36e5) * 36e5), minutes: 60, sample: true });
  if (!(await M.Book.countDocuments())) await M.Book.create({ title: 'Your book title (sample)', author: 'Author name', price: 0, exam, sample: true });
  if (!(await M.Announcement.countDocuments())) await M.Announcement.create({ title: 'The sample live test is open for 7 days', link: '/live-tests', linkText: 'See live tests', place: 'both', endsAt: new Date(now + 7 * D), sample: true });
  say('Added sample content for every module. Each item has "sample" in its name.');
}
module.exports = { R, questions, addBase, addSamples };
