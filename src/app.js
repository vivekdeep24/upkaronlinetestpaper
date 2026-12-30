const path = require('path');
const express = require('express');
const util = require('./util');
const { Setting } = require('./db');
const siteData = require('./site');
const { Doubt } = require('./db');
const { loadUser, sameOrigin, needAdmin, can, isStaff } = require('./auth');

const root = path.join(__dirname, '..');
const mod = (p) => path.join(root, 'node_modules', p);

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', Number(process.env.TRUST_PROXY) || 0);
  app.set('view engine', 'ejs');
  app.set('views', path.join(root, 'views'));
  Object.assign(app.locals, util, { path: '', can, isStaff, adminModules: require('./modules') });

  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
    });
    next();
  });
  const cache = { maxAge: '7d' };
  app.use('/static', express.static(path.join(root, 'public'), { maxAge: '1h' }));
  app.use('/uploads', express.static(path.join(root, 'uploads'), { ...cache, index: false }));
  app.use('/vendor/katex', express.static(mod('katex/dist'), cache));
  app.use('/vendor/mukta', express.static(mod('@fontsource/mukta'), cache));

  app.use(sameOrigin);
  app.use(express.urlencoded({ extended: true, limit: '2mb', parameterLimit: 5000 }));
  app.use(express.json({ limit: '1mb' }));
  app.use(loadUser);
  app.use(async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    Object.assign(res.locals, await siteData.load());
    if (req.user && req.method === 'GET') {
      const seen = req.user.seenAt || new Date(0);
      res.locals.unread = res.locals.inbox.some((n) => n.createdAt > seen) || !!(await Doubt.exists({ user: req.user._id, status: 'answered', repliedAt: { $gt: seen } }));
    }
    res.locals.path = req.path;
    res.locals.notice = util.str(req.query.ok, 300);
    next();
  });
  app.use('/', require('./routes/student'));
  app.use('/', require('./routes/learn'));
  app.use('/admin', needAdmin, require('./routes/admin'));
  app.use((req, res, next) => next(new util.HttpError(404, 'That page does not exist.')));

  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    let status = err.status || err.statusCode || 500;
    let message = err.message;
    if (err.name === 'ValidationError') { status = 400; message = Object.values(err.errors).map((e) => e.message).join(' '); }
    if (err.name === 'CastError') { status = 404; message = 'That page does not exist.'; }
    if (err.name === 'MulterError') { status = 400; message = err.code === 'LIMIT_FILE_SIZE' ? 'That file is too large.' : 'The upload did not work. Try again.'; }
    if (status >= 500) { console.error(err); message = 'Something went wrong on the server. Try again in a minute.'; }
    res.status(status);
    if (req.is('json') || (req.get('accept') || '').startsWith('application/json')) return res.json({ error: message });
    res.locals.site ||= new Setting({ _id: 'site' }).toObject();
    for (const k of ['menu', 'exams', 'inbox', 'on', 'pages_']) res.locals[k] ||= [];
    res.locals.bar ||= null;
    res.locals.user ||= null;
    res.locals.notice ||= '';
    res.render('error', { title: status === 404 ? 'Page not found' : 'This did not work', status, message });
  });
  return app;
}
module.exports = { createApp };
