const path = require('path');
const readXlsx = require('read-excel-file/node');
const writeXlsx = require('write-excel-file/node');
const { parse } = require('csv-parse/sync');
const { fail, str } = require('./util');

const COLUMNS = ['type', 'subject', 'topic', 'difficulty', 'passage_en', 'passage_hi', 'question_en', 'question_hi',
  ...['a', 'b', 'c', 'd', 'e'].flatMap((l) => [`option_${l}_en`, `option_${l}_hi`]), 'answer', 'tolerance', 'explanation_en', 'explanation_hi'];
const SAMPLES = [
  { type: 'single', subject: 'CSAT', topic: 'Percentage', difficulty: 'easy', question_en: 'What is 20% of 150?', question_hi: '150 का 20% कितना है?', option_a_en: '20', option_b_en: '25', option_c_en: '30', option_d_en: '35', answer: 'C', explanation_en: '150 × 20/100 = 30', explanation_hi: '150 × 20/100 = 30' },
  { type: 'multi', subject: 'CSAT', topic: 'Numbers', difficulty: 'medium', question_en: 'Which of these are prime?', question_hi: 'इनमें से कौन-सी संख्याएँ अभाज्य हैं?', option_a_en: '2', option_b_en: '9', option_c_en: '11', option_d_en: '15', answer: 'A,C', explanation_en: '9 = 3 × 3 and 15 = 3 × 5.' },
  { type: 'numeric', subject: 'CSAT', topic: 'Speed', difficulty: 'medium', question_en: 'A train covers 180 km in 2.5 hours. Find its speed in km/h.', question_hi: 'एक रेलगाड़ी 2.5 घंटे में 180 किमी चलती है। चाल (किमी/घंटा) ज्ञात कीजिए।', answer: '72', tolerance: '0', explanation_en: '180 ÷ 2.5 = 72' },
];
const xlsx = (m) => m.default || m;
const cell = (v) => ({ value: v == null || v === '' ? undefined : String(v), type: String });

async function sheet(headers, rows, widths) {
  const data = [headers.map((h) => ({ value: h, type: String, fontWeight: 'bold' })), ...rows.map((row) => row.map((v) => (typeof v === 'number' ? { value: v, type: Number } : cell(v))))];
  return xlsx(writeXlsx)(data, { columns: headers.map((h, i) => ({ width: widths?.[i] || 18 })) }).toBuffer();
}
const template = () => sheet(COLUMNS, SAMPLES.map((s) => COLUMNS.map((c) => s[c] || '')), COLUMNS.map((c) => (/question|passage|explanation/.test(c) ? 40 : 14)));

async function readRows(file) {
  const ext = path.extname(file.originalname || '').toLowerCase();
  let rows;
  try {
    if (ext === '.csv') rows = parse(file.buffer, { bom: true, relax_column_count: true, skip_empty_lines: true });
    else if (ext === '.xlsx') {
      rows = await xlsx(readXlsx)(file.buffer);
      if (rows[0] && !Array.isArray(rows[0]) && rows[0].data) rows = rows[0].data; // list of sheets: use the first
    }
  } catch { fail(400, 'This file could not be read. Save it again as .xlsx or .csv and retry.'); }
  if (!rows) fail(400, 'Upload an .xlsx or .csv file.');
  return rows;
}

async function parseQuestions(file) {
  const rows = await readRows(file);
  const head = (rows[0] || []).map((h) => str(h == null ? '' : String(h)).toLowerCase());
  if (!head.includes('answer') || !(head.includes('question_en') || head.includes('question_hi'))) fail(400, 'The first row must hold the column names from the template.');
  const out = [], errors = [];
  rows.slice(1).forEach((row, i) => {
    const get = (c) => { const k = head.indexOf(c); const v = k < 0 ? null : row[k]; return v == null ? '' : String(v instanceof Date ? v.toISOString().slice(0, 10) : v).trim().slice(0, 20000); };
    if (!row.some((v) => v != null && String(v).trim())) return;
    try { out.push(fromRow(get)); } catch (e) { errors.push(`Row ${i + 2}: ${e.message}`); }
  });
  if (!out.length && !errors.length) errors.push('The file has no questions under the column names.');
  return { questions: out, errors };
}

function fromRow(get) {
  const type = (get('type') || 'single').toLowerCase();
  if (!['single', 'multi', 'numeric'].includes(type)) throw new Error('type must be single, multi or numeric.');
  const difficulty = (get('difficulty') || 'medium').toLowerCase();
  if (!['easy', 'medium', 'hard'].includes(difficulty)) throw new Error('difficulty must be easy, medium or hard.');
  const q = {
    type, difficulty, subject: get('subject') || 'General', topic: get('topic'),
    passage: { en: get('passage_en'), hi: get('passage_hi') }, text: { en: get('question_en'), hi: get('question_hi') },
    explanation: { en: get('explanation_en'), hi: get('explanation_hi') }, options: [], answer: [],
  };
  const ans = get('answer');
  if (type === 'numeric') { q.value = ans === '' ? NaN : Number(ans); q.tolerance = Number(get('tolerance') || 0); } else {
    const opts = ['a', 'b', 'c', 'd', 'e'].map((l) => ({ en: get(`option_${l}_en`), hi: get(`option_${l}_hi`) }));
    while (opts.length && !opts.at(-1).en && !opts.at(-1).hi) opts.pop();
    q.options = opts;
    q.answer = ans.toUpperCase().split(/[\s,;/]+/).filter(Boolean).map((l) => 'ABCDE'.indexOf(l.length === 1 ? l : '?'));
  }
  const problem = checkQuestion(q);
  if (problem) throw new Error(problem);
  return q;
}

const L = 'ABCDEF';
const exportQuestions = (qs) => sheet([...COLUMNS], qs.map((q) => COLUMNS.map((c) => {
  const [, l, lang] = c.match(/^option_([a-e])_(en|hi)$/) || [];
  if (l) return q.options['abcde'.indexOf(l)]?.[lang] || '';
  if (c === 'answer') return q.type === 'numeric' ? String(q.value) : q.answer.map((a) => L[a]).join(',');
  if (c === 'tolerance') return q.type === 'numeric' ? String(q.tolerance || 0) : '';
  const m = c.match(/^(passage|question|explanation)_(en|hi)$/);
  return m ? q[m[1] === 'question' ? 'text' : m[1]]?.[m[2]] || '' : q[c] || '';
})), COLUMNS.map((c) => (/question|passage|explanation/.test(c) ? 40 : 14)));

// Shared by the form and the import.
function checkQuestion(q) {
  if (!q.text.en && !q.text.hi && !q.image) return 'Write the question in English or Hindi.';
  if (q.type === 'numeric') {
    if (!Number.isFinite(q.value)) return 'A numeric question needs a number as its answer.';
    if (!(q.tolerance >= 0)) return 'The allowed difference must be 0 or more.';
    return '';
  }
  if (q.options.length < 2) return 'Add at least two options.';
  if (q.options.some((o) => !o.en && !o.hi)) return 'Fill the options in order, without gaps.';
  if (!q.answer.length) return 'Mark the correct answer.';
  if (q.answer.some((a) => !(a >= 0 && a < q.options.length))) return 'The answer must match one of the options, such as C.';
  return '';
}

module.exports = { exportQuestions, template, parseQuestions, checkQuestion, sheet, COLUMNS };
