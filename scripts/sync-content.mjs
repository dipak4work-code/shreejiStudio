// Pulls PUBLISHED content and photos from the admin API into the site's content files,
// so the static build uses what the photographer published in /admin.
//
// Runs automatically before `astro build`. It does nothing unless CONTENT_API_URL is set
// (e.g. https://yoursite.pages.dev on Cloudflare, or http://localhost:8788 locally), so the
// site still builds from the committed files when there is no admin database yet.
//
// The admin database is the source of truth: content files and uploaded photos that are no
// longer published are removed from src/content and src/assets/uploads.
import { mkdir, readdir, rm, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import YAML from 'yaml';

const API = process.env.CONTENT_API_URL?.replace(/\/$/, '');
if (!API) {
  console.log('[sync-content] CONTENT_API_URL not set — building from the committed content files.');
  process.exit(0);
}

const UPLOADS = path.resolve('src/assets/uploads');
const res = await fetch(`${API}/api/public/site`, { headers: { accept: 'application/json' } });
if (!res.ok) {
  console.error(`[sync-content] ${API}/api/public/site answered ${res.status}.`);
  if (process.env.SYNC_CONTENT_STRICT === '1') process.exit(1);
  console.error('[sync-content] Keeping the committed content files instead.');
  process.exit(0);
}
const site = await res.json();

/** Photo references → paths the Astro image pipeline can optimise. */
function toFileImages(value, contentFile) {
  if (Array.isArray(value)) return value.map((v) => toFileImages(v, contentFile));
  if (value && typeof value === 'object') {
    if (typeof value.mediaId === 'string') {
      const m = site.media[value.mediaId];
      if (!m) throw new Error(`Missing media ${value.mediaId}`);
      const rel = path.relative(path.dirname(contentFile), path.join(UPLOADS, m.filename)).split(path.sep).join('/');
      return { src: rel, alt: value.alt, ...(value.caption ? { caption: value.caption } : {}) };
    }
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, toFileImages(v, contentFile)]));
  }
  return value;
}

// 1. Photos: download any we don't have yet.
await mkdir(UPLOADS, { recursive: true });
const wantedPhotos = new Set();
let downloaded = 0;
for (const m of Object.values(site.media)) {
  wantedPhotos.add(m.filename);
  const target = path.join(UPLOADS, m.filename);
  if (await stat(target).then(() => true, () => false)) continue;
  const r = await fetch(m.url);
  if (!r.ok) throw new Error(`Could not download ${m.url} (${r.status})`);
  await writeFile(target, Buffer.from(await r.arrayBuffer()));
  downloaded++;
}

// 2. Content files.
const written = new Set();
for (const c of site.collections) {
  for (const e of c.entries) {
    const file = path.resolve(c.output.path.replace('{slug}', e.slug));
    const data = toFileImages(e.data, file);
    if (c.orderField) data[c.orderField] = e.order;
    await mkdir(path.dirname(file), { recursive: true });
    const text = c.output.format === 'markdown'
      ? `---\n${YAML.stringify(data, { lineWidth: 0, aliasDuplicateObjects: false })}---\n\n${e.body ?? ''}\n`
      : `${JSON.stringify(data, null, 2)}\n`;
    await writeFile(file, text);
    written.add(file);
  }
}

// 3. Remove what is no longer published (only inside the collection folders we manage).
const managedDirs = new Set(site.collections.filter((c) => c.output.path.includes('{slug}')).map((c) => path.resolve(path.dirname(c.output.path))));
let removed = 0;
for (const dir of managedDirs) {
  for (const f of await readdir(dir).catch(() => [])) {
    const p = path.join(dir, f);
    if (!written.has(p)) { await rm(p); removed++; }
  }
}
for (const f of await readdir(UPLOADS)) {
  if (!wantedPhotos.has(f)) { await rm(path.join(UPLOADS, f)); removed++; }
}

console.log(`[sync-content] ${written.size} content files, ${Object.keys(site.media).length} photos (${downloaded} new), ${removed} stale files removed.`);
