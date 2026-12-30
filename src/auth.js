const crypto = require('crypto');
const { promisify } = require('util');
const scrypt = promisify(crypto.scrypt);
const { User, Session } = require('./db');
const { fail } = require('./util');

const DAYS = 14;
const COOKIE = 'ts_session';
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${(await scrypt(pw, salt, 64)).toString('hex')}`;
}
async function checkPassword(pw, stored) {
  const [salt, hash] = (stored || `${'0'.repeat(32)}:${'0'.repeat(128)}`).split(':');
  const got = await scrypt(pw, Buffer.from(salt, 'hex'), 64);
  return crypto.timingSafeEqual(got, Buffer.from(hash, 'hex')) && !!stored;
}

const cookieOptions = () => ({ httpOnly: true, sameSite: 'lax', secure: process.env.SECURE_COOKIES === '1', path: '/' });
async function signIn(res, user) {
  const token = crypto.randomBytes(32).toString('base64url');
  const maxAge = DAYS * 864e5;
  await Session.create({ _id: sha(token), user: user._id, expiresAt: new Date(Date.now() + maxAge) });
  res.cookie(COOKIE, token, { ...cookieOptions(), maxAge });
}
function readToken(req) {
  const m = (req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([\\w-]+)`));
  return m && m[1];
}
async function signOut(req, res) {
  const t = readToken(req);
  if (t) await Session.deleteOne({ _id: sha(t) });
  res.clearCookie(COOKIE, cookieOptions());
}

async function loadUser(req, res, next) {
  const t = readToken(req);
  if (t) {
    const s = await Session.findOne({ _id: sha(t), expiresAt: { $gt: new Date() } }).lean();
    const u = s && (await User.findById(s.user).lean());
    if (u && !u.blocked) req.user = u;
  }
  res.locals.user = req.user || null;
  next();
}
// What each kind of staff account may open. Administrators may open everything.
const AREAS = {
  editor: ['overview', 'series', 'papers', 'questions', 'content', 'files', 'attempts'],
  support: ['overview', 'orders', 'students', 'doubts', 'results', 'attempts'],
};
const isStaff = (u) => !!u && u.role !== 'student';
const can = (u, area) => !!u && (u.role === 'admin' || !!AREAS[u.role]?.includes(area));
const allow = (area) => (req, res, next) => { if (!can(req.user, area)) fail(403, 'Your account does not have access to this part of the admin.'); next(); };
const safeNext = (v) => (typeof v === 'string' && /^\/(?![/\\])/.test(v) ? v : '');
function needUser(req, res, next) {
  if (req.user) return next();
  if (req.method !== 'GET') fail(401, 'Your session has ended. Log in again.');
  res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
}
function needAdmin(req, res, next) {
  if (!req.user) return needUser(req, res, next);
  if (!isStaff(req.user)) fail(403, 'This page is for administrators.');
  next();
}

// Reject form posts that come from another website.
function sameOrigin(req, res, next) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.headers['sec-fetch-site'] === 'same-origin') return next();
  let host = null;
  try { host = new URL(req.headers.origin).host; } catch { /* no usable origin */ }
  if (!req.headers['sec-fetch-site'] && host && host === req.headers.host) return next();
  fail(403, 'This request did not come from this website. Reload the page and try again.');
}

// Small in-memory limiter for log in and sign up.
const hits = new Map();
function limited(key, max = 10, windowMs = 15 * 60000) {
  const now = Date.now();
  if (hits.size > 5000) for (const [k, h] of hits) if (h.until < now) hits.delete(k);
  let h = hits.get(key);
  if (!h || h.until < now) hits.set(key, (h = { n: 0, until: now + windowMs }));
  return ++h.n > max;
}
const clearLimit = (key) => hits.delete(key);

module.exports = { isStaff, can, allow, hashPassword, checkPassword, signIn, signOut, loadUser, needUser, needAdmin, sameOrigin, safeNext, limited, clearLimit };
