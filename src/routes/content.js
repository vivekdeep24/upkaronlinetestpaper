// List, form, save and delete for every module described in src/modules.js.
const express = require('express');
const crypto = require('crypto');
const M = require('../db');
const modules = require('../modules');
const { allow } = require('../auth');
const { upload, saveImage, savePdf } = require('../files');
const { refresh } = require('../site');
const U = require('../util');
const { fail, str, num, id } = U;
const PER = 50;

module.exports = function contentRoutes(go, qs) {
  const r = express.Router({ mergeParams: true });
  for (const m of modules) {
    const at = `/${m.key}`, area = allow(m.area || 'content');
    const refs = async () => {
      const out = {};
      for (const model of new Set([...m.fields.filter((f) => f.type === 'ref').map((f) => f.model), m.filter?.model].filter(Boolean))) out[model] = await M[model].find().select('name').sort({ name: 1 }).lean();
      return out;
    };
    r.get(at, area, async (req, res) => {
      const f = {}, q = str(req.query.q, 100), page = U.int(req.query.page, 1, 1, 100000), pick = str(req.query.pick, 60);
      if (q) f.$or = m.search.map((k) => ({ [k]: new RegExp(U.escapeRe(q), 'i') }));
      if (m.filter && pick) f[m.filter.k] = m.filter.model ? id(pick) : pick;
      const n = await m.model.countDocuments(f);
      const list = await m.model.find(f).sort(m.sort).skip((page - 1) * PER).limit(PER).populate(m.populate || []).lean();
      res.render('admin/content-list', { title: m.title, m, list, n, q, pick, refs: await refs(), page, pages: Math.ceil(n / PER), qs: (x) => qs(req, x) });
    });
    const form = async (res, x) => res.render('admin/content-form', { title: x._id ? `Edit ${m.one}` : `Add ${m.one}`, m, x, refs: await refs() });
    r.get(`${at}/new`, area, async (req, res) => form(res, Object.fromEntries(m.fields.filter((f) => f.def !== undefined).map((f) => [f.k, f.def]))));
    r.get(`${at}/:id`, area, async (req, res) => form(res, (await m.model.findById(id(req.params.id)).lean()) || fail(404, `That ${m.one} does not exist.`)));

    async function read(req, old) {
      const b = req.body || {}, v = {}, files = Object.fromEntries((req.files || []).map((f) => [f.fieldname, f]));
      for (const f of m.fields) {
        const raw = b[f.k];
        if (f.type === 'bool') v[f.k] = raw === '1';
        else if (f.type === 'number') { v[f.k] = num(raw, f.def ?? 0); if (f.min != null && v[f.k] < f.min) fail(400, `${f.label} must be ${f.min} or more.`); } else if (f.type === 'datetime') v[f.k] = U.parseIst(raw) ?? (f.k === 'date' ? old?.date || new Date() : undefined);
        else if (f.type === 'ref') { const s = str(raw); v[f.k] = s ? id(s) : undefined; if (s && !(await M[f.model].exists({ _id: v[f.k] }))) fail(400, `Choose a ${f.label.toLowerCase()} from the list.`); } else if (f.type === 'select') v[f.k] = Object.hasOwn(f.options, raw) ? raw : Object.keys(f.options)[0];
        else if (f.type === 'icon') v[f.k] = f.options.includes(raw) ? raw : f.options[0];
        else if (f.type === 'lines') v[f.k] = str(raw).split('\n').map((x) => x.trim()).filter(Boolean);
        else if (f.type === 'url') v[f.k] = U.safeUrl(raw);
        else if (f.type === 'code') { v[f.k] = str(raw, 30).toUpperCase(); if (v[f.k] && !/^[A-Z0-9_-]+$/.test(v[f.k])) fail(400, 'A code can hold letters, numbers, - and _.'); } else if (f.type === 'image' || f.type === 'file') {
          const saved = f.type === 'image' ? await saveImage(files[f.k]) : await savePdf(files[f.k]);
          if (saved) v[f.k] = saved; else if (b[`drop_${f.k}`] === '1') v[f.k] = '';
        } else if (f.type !== 'slug') v[f.k] = str(raw, f.type === 'markdown' ? 100000 : 3000);
        if (f.req && (v[f.k] === '' || v[f.k] == null || (f.type === 'number' && str(raw) === ''))) fail(400, `Fill in "${f.label}".`);
      }
      const sf = m.fields.find((f) => f.type === 'slug');
      if (sf) {
        const typed = str(b.slug), base = typed ? U.slugify(typed) : old?.slug || U.slugify(v[sf.from]);
        v.slug = base;
        if (await m.model.exists({ slug: base, _id: { $ne: old?._id } })) { if (typed && typed !== old?.slug) fail(409, 'Another item already uses this web address.'); v.slug = `${base}-${crypto.randomBytes(3).toString('hex')}`; }
      }
      const why = m.check?.(v);
      if (why) fail(400, why);
      return v;
    }
    const dup = (e) => { if (e.code === 11000) fail(409, `Another ${m.one} already uses this ${Object.keys(e.keyPattern || { name: 1 })[0]}.`); throw e; };
    r.post(at, area, upload(20).any(), async (req, res) => {
      await m.model.create(await read(req)).catch(dup);
      refresh();
      go(res, `/admin/content${at}`, `${m.one[0].toUpperCase()}${m.one.slice(1)} added.`);
    });
    r.post(`${at}/:id`, area, upload(20).any(), async (req, res) => {
      const old = (await m.model.findById(id(req.params.id))) || fail(404, `That ${m.one} does not exist.`);
      const v = await read(req, old);
      for (const [k, x] of Object.entries(v)) old.set(k, x);
      await old.save().catch(dup);
      refresh();
      go(res, `/admin/content${at}`, `${m.one[0].toUpperCase()}${m.one.slice(1)} saved.`);
    });
    r.post(`${at}/:id/delete`, area, async (req, res) => {
      const x = id(req.params.id), why = await m.inUse?.(x);
      if (why) fail(400, why);
      await m.model.deleteOne({ _id: x });
      refresh();
      go(res, `/admin/content${at}`, `${m.one[0].toUpperCase()}${m.one.slice(1)} deleted.`);
    });
  }
  return r;
};
