const { mongoose } = require('./db');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const fail = (status, message) => { throw new HttpError(status, message); };

// Form values can arrive as arrays or objects. These keep them plain, which also blocks query injection.
const str = (v, max = 20000) => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '').trim().slice(0, max);
const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : typeof v === 'object' ? Object.values(v) : [v]);
const num = (v, def = 0) => { const s = str(v); const n = Number(s); return s !== '' && Number.isFinite(n) ? n : def; };
const int = (v, def, min, max) => Math.min(max, Math.max(min, Math.round(num(v, def))));
const id = (v) => { const s = str(v); if (!/^[0-9a-f]{24}$/i.test(s)) fail(404, 'That page does not exist.'); return new mongoose.Types.ObjectId(s); };

// "1/3" or "0.25"
function ratio(v) {
  const s = str(v);
  if (!s) return 0;
  const m = s.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  const n = m ? Number(m[1]) / Number(m[2]) : Number(s);
  if (!Number.isFinite(n) || n < 0 || n > 1) fail(400, 'Negative marking must be a share between 0 and 1, such as 1/3 or 0.25.');
  return n;
}
function ratioText(n) {
  if (!n) return '0';
  for (const d of [2, 3, 4, 5]) if (Math.abs(n - 1 / d) < 1e-6) return `1/${d}`;
  return String(Number(n.toFixed(4)));
}

const slugify = (s) => str(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'series';
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// All dates are entered and shown in Indian time.
const TZ = 'Asia/Kolkata';
function parseIst(v) {
  const s = str(v);
  if (!s) return undefined;
  const d = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s) ? new Date(`${s.slice(0, 16)}:00+05:30`) : new Date(NaN);
  if (Number.isNaN(d.getTime())) fail(400, 'Enter the date and time in full.');
  return d;
}
const toInput = (d) => (d ? new Date(d.getTime() + 330 * 60000).toISOString().slice(0, 16) : '');
const date = (d) => (d ? new Intl.DateTimeFormat('en-IN', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(d) : '');
const day = (d) => (d ? new Intl.DateTimeFormat('en-IN', { timeZone: TZ, day: 'numeric', month: 'short', year: 'numeric' }).format(d) : '');
const dur = (sec) => { const s = Math.max(0, Math.round(sec || 0)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h}h ${m}m` : m ? `${m}m ${s % 60}s` : `${s}s`; };
const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
const n2 = (n) => (n == null ? '–' : Number(round2(n)).toString());
const jsonScript = (o) => JSON.stringify(o).replace(/</g, '\\u003c').replace(/\u2028|\u2029/g, ' ');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
// Text in both languages; the reader's language button shows one of them. Output is already escaped.
const bi = (o) => (o?.en && o?.hi ? `<span class="en">${esc(o.en)}</span><span class="hi" lang="hi">${esc(o.hi)}</span>` : `<span>${esc(o?.en || o?.hi)}</span>`);
// Notes, articles and pages are written in Markdown. Raw HTML in them is shown as text, never run.
const md = require('markdown-it')({ html: false, linkify: true, breaks: true });
const markdown = (s) => md.render(String(s || ''));
const iconCache = new Map();
function icon(name, size = 20) {
  if (!iconCache.has(name)) {
    let svg = '';
    try { svg = require('fs').readFileSync(require('path').join(__dirname, '../node_modules/lucide-static/icons', `${String(name).replace(/[^a-z0-9-]/g, '')}.svg`), 'utf8').replace(/<!--[\s\S]*?-->\s*/, '').replace(/\s*class="[^"]*"/, '').replace(/\s+/g, ' '); } catch { /* unknown icon */ }
    iconCache.set(name, svg);
  }
  return iconCache.get(name).replace(/width="24"/, `width="${size}"`).replace(/height="24"/, `height="${size}"`).replace('<svg', '<svg class="ic" aria-hidden="true"');
}
const KINDS = { mock: 'Full mock test', sectional: 'Sectional test', live: 'Live test', quiz: 'Quiz', pyq: 'Previous year paper' };
const ARTICLES = { 'current-affairs': 'Current affairs', 'exam-update': 'Exam update', blog: 'Blog' };
const safeUrl = (v) => { const s = str(v, 1000); if (s && !/^(https?:\/\/|\/(?!\/))/i.test(s)) fail(400, 'Links must start with https:// or /.'); return s; };
const letter = (i) => 'ABCDEFGH'[i] || '?';

module.exports = { HttpError, fail, str, arr, num, int, id, ratio, ratioText, slugify, escapeRe, round2, parseIst, toInput, date, day, dur, rupees, n2, jsonScript, esc, bi, letter, markdown, icon, KINDS, ARTICLES, safeUrl };
