// Imports the site's current content (src/content + photos) into the admin database
// through the admin API, so everything passes the same validation as the admin panel.
//
// Local:   npm run dev:cf   (in another terminal)  then  npm run seed:admin
// Target:  ADMIN_URL (default http://localhost:8788). Requires DEV_AUTH_EMAIL locally.
// Safe to re-run: entries that already exist (same collection + slug) are skipped.
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import YAML from 'yaml';

const BASE = (process.env.ADMIN_URL ?? 'http://localhost:8788').replace(/\/$/, '');
const ROOT = path.resolve('src/content');

const headers = { origin: BASE, accept: 'application/json' };
async function call(method, url, body) {
  const init = { method, headers: { ...headers } };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) { init.body = JSON.stringify(body); init.headers['content-type'] = 'application/json'; }
  const res = await fetch(BASE + url, init);
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${method} ${url} → ${res.status}: ${data?.detail ?? ''} ${data?.fields ? JSON.stringify(data.fields) : ''}`);
  return data;
}

const parseMd = (text) => {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  return m ? { data: YAML.parse(m[1]) ?? {}, body: m[2].trim() } : { data: {}, body: text.trim() };
};

/** Every content file and the collection it belongs to. */
async function sources() {
  const out = [];
  for (const [dir, collection] of [['portfolio', 'portfolio'], ['services', 'services'], ['testimonials', 'testimonials'], ['faq', 'faq'], ['blog', 'blog']]) {
    for (const f of (await readdir(path.join(ROOT, dir))).sort()) {
      out.push({ collection, slug: f.replace(/\.(md|json)$/, ''), file: path.join(ROOT, dir, f) });
    }
  }
  out.push({ collection: 'home', file: path.join(ROOT, 'home/home.json') });
  out.push({ collection: 'about', file: path.join(ROOT, 'about/about.md') });
  for (const p of ['portfolio', 'services', 'contact', 'journal']) out.push({ collection: `page-${p}`, file: path.join(ROOT, `pages/${p}.json`) });
  out.push({ collection: 'settings', file: path.join(ROOT, 'settings/site.json') });
  return out;
}

const uploaded = new Map(); // absolute image path -> media id
async function mediaFor(src, fromFile, alt) {
  const abs = path.resolve(path.dirname(fromFile), src);
  if (uploaded.has(abs)) return uploaded.get(abs);
  const bytes = await readFile(abs);
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: 'image/jpeg' }), path.basename(abs));
  if (alt) form.append('alt', alt);
  try {
    const { default: sharp } = await import('sharp');
    const meta = await sharp(bytes).metadata();
    form.append('width', String(meta.width));
    form.append('height', String(meta.height));
  } catch { /* optional */ }
  const media = await call('POST', '/api/admin/media', form);
  uploaded.set(abs, media.id);
  process.stdout.write('.');
  return media.id;
}

/** Turns {src, alt, caption} photo objects into {mediaId, alt, caption}, recursively. */
async function convertImages(value, fromFile) {
  if (Array.isArray(value)) return Promise.all(value.map((v) => convertImages(v, fromFile)));
  if (value && typeof value === 'object') {
    if (typeof value.src === 'string' && typeof value.alt === 'string') {
      const out = { mediaId: await mediaFor(value.src, fromFile, value.alt), alt: value.alt };
      if (value.caption) out.caption = value.caption;
      return out;
    }
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = await convertImages(v, fromFile);
    return out;
  }
  return value;
}

const toDate = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : v);

const existing = new Map();
let created = 0, skipped = 0;
for (const s of await sources()) {
  const text = await readFile(s.file, 'utf8');
  const { data, body } = s.file.endsWith('.md') ? parseMd(text) : { data: JSON.parse(text), body: null };
  const status = data.draft ? 'DRAFT' : 'PUBLISHED';
  delete data.draft;
  delete data.order; // display order comes from the file name order / later reordering
  for (const k of ['date', 'publishedAt', 'updatedAt']) if (k in data) data[k] = toDate(data[k]);
  const converted = await convertImages(data, s.file);

  if (s.slug) {
    if (!existing.has(s.collection)) existing.set(s.collection, new Set((await call('GET', `/api/admin/content/${s.collection}`)).map((e) => e.slug)));
    if (existing.get(s.collection).has(s.slug)) { skipped++; continue; }
    await call('POST', `/api/admin/content/${s.collection}`, { slug: s.slug, data: converted, body, status });
  } else {
    const current = await call('GET', `/api/admin/content/${s.collection}/_single`);
    if (current.id) { skipped++; continue; }
    await call('PUT', `/api/admin/content/${s.collection}/_single`, { data: converted, body, status });
  }
  created++;
}

// Keep the original display order: sort each list by the old `order` field, then by name.
for (const col of ['portfolio', 'services', 'testimonials', 'faq']) {
  const files = (await sources()).filter((s) => s.collection === col);
  const orders = await Promise.all(files.map(async (s) => {
    const text = await readFile(s.file, 'utf8');
    const d = s.file.endsWith('.md') ? parseMd(text).data : JSON.parse(text);
    return { slug: s.slug, order: d.order ?? 100 };
  }));
  orders.sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug));
  const entries = await call('GET', `/api/admin/content/${col}`);
  const bySlug = new Map(entries.map((e) => [e.slug, e.id]));
  await call('POST', `/api/admin/content/${col}/reorder`, { ids: orders.map((o) => bySlug.get(o.slug)).filter(Boolean) });
}

console.log(`\nImported ${created} entries and ${uploaded.size} photos (${skipped} already existed) into ${BASE}.`);
