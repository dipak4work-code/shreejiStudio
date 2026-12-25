// Sample photos for the demo site — CC0 images from StockSnap, found via the
// Openverse API (https://openverse.org). They exist only so the design can be
// judged with real imagery: replace them with the photographer's own work
// through the CMS before launch.
//
//   npm run sample-photos
//
// 1. Searches Openverse (CC0 / public domain, StockSnap source) for a few terms.
// 2. Picks the curated photos below by ID — so the result is reproducible.
// 3. Downloads them (cached in .cache/sample-photos/) and writes site-ready
//    files to src/assets/uploads/ and public/reels/ (crops where a fixed
//    shape is needed).
// 4. Writes docs/sample-photo-credits.md.
//
// Note: StockSnap only exposes ~960px-wide files through the API, so these
// samples are softer than real portfolio photos will be at full width.
import sharp from 'sharp';
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

const UA = 'photography-portfolio-sample-fetch/1.0';
const CACHE = path.resolve('.cache/sample-photos');
const UPLOADS = path.resolve('src/assets/uploads');
const REELS = path.resolve('public/reels');
const QUERIES = ['wedding couple', 'bride', 'family portrait', 'woman portrait', 'conference', 'party', 'audience', 'celebration', 'photographer camera', 'wedding reception'];

/** Story galleries: output prefix → StockSnap IDs (first one is the cover). */
const STORIES = {
  'wedding-1': ['YJHZWANTEG', '2BJEGE3LJ4', 'X8KS5S2T0V', 'RRB1FQ98DO', 'MIXX8KP98P', '42CCSLBXA7'],
  'wedding-2': ['GI154PSYGF', '4DN49MX83N', '121CFQQ5ZM', 'XNBK7TFBAU', 'KBSWTHYXXH', '94BSREFBKS'],
  family: ['OIUD9DEKPG', 'RZ0ARMUB77', '6G9JL1XVYS', 'R0P6STPFE0', 'KPAKLGPS7E'],
  portrait: ['JDUWJJCPRQ', 'ZL2KWPMLLI', 'JBCWCLO4JI', 'ZG1SST226T'],
  gala: ['1CA9B8B930', 'OS989CI8D6', 'STI3801TYE', '3YELAUQN98', 'CJIKPS1FVB'],
  launch: ['FYXAZHCHGM', 'T9FBXCLG7C', '54M8Z4V4JG', 'AWAFB2ZLMS', 'N9EDXX8BPQ'],
};

/** Fixed-shape crops: file → [ID, width, height, folder, position?] (default: smart "attention" crop). */
const CROPS = {
  'hero-1.jpg': ['GI154PSYGF', 1600, 900, UPLOADS],
  'hero-2.jpg': ['6G9JL1XVYS', 1600, 900, UPLOADS],
  'hero-3.jpg': ['AWAFB2ZLMS', 1600, 900, UPLOADS],
  'about-portrait.jpg': ['C8QUV9KGQM', 960, 1200, UPLOADS],
  'about-detail.jpg': ['2BJEGE3LJ4', 960, 960, UPLOADS],
  'service-weddings.jpg': ['121CFQQ5ZM', 960, 1200, UPLOADS, 'west'],
  'service-portraits.jpg': ['JBCWCLO4JI', 960, 1200, UPLOADS],
  'service-events.jpg': ['1CA9B8B930', 960, 1200, UPLOADS],
  'cta.jpg': ['KBSWTHYXXH', 960, 1200, UPLOADS],
  'blog-venues.jpg': ['MIXX8KP98P', 960, 640, UPLOADS],
  'blog-portraits.jpg': ['KPAKLGPS7E', 960, 640, UPLOADS],
  'sample-reel-1.jpg': ['121CFQQ5ZM', 540, 960, REELS, 'west'],
  'sample-reel-2.jpg': ['JBCWCLO4JI', 540, 960, REELS],
  'sample-reel-3.jpg': ['T9FBXCLG7C', 540, 960, REELS],
  'sample-reel-4.jpg': ['XNBK7TFBAU', 540, 960, REELS],
};

const wanted = new Set([...Object.values(STORIES).flat(), ...Object.values(CROPS).map(([id]) => id)]);
const meta = new Map();

search: for (const q of QUERIES) {
  for (const page of [1, 2]) {
    const u = new URL('https://api.openverse.org/v1/images/');
    u.search = new URLSearchParams({ q, license: 'cc0,pdm', category: 'photograph', source: 'stocksnap', page_size: '20', page: String(page), mature: 'false' });
    const res = await fetch(u, { headers: { 'user-agent': UA } });
    if (!res.ok) throw new Error(`Openverse ${res.status} for "${q}"`);
    for (const r of (await res.json()).results) {
      const id = r.url.split('/').pop().replace(/\.jpg$/, '');
      if (wanted.has(id) && !meta.has(id)) meta.set(id, r);
    }
    if ([...wanted].every((id) => meta.has(id))) break search;
  }
}
const missing = [...wanted].filter((id) => !meta.has(id));
if (missing.length) throw new Error(`Not found on Openverse any more: ${missing.join(', ')} — pick replacements.`);

await mkdir(CACHE, { recursive: true });
await mkdir(UPLOADS, { recursive: true });
await mkdir(REELS, { recursive: true });
const src = (id) => path.join(CACHE, `${id}.jpg`);
for (const [id, r] of meta) {
  if (existsSync(src(id))) continue;
  const img = await fetch(r.url, { headers: { 'user-agent': UA } });
  if (!img.ok) throw new Error(`Download failed ${img.status}: ${r.url}`);
  await writeFile(src(id), Buffer.from(await img.arrayBuffer()));
}

const jpeg = { quality: 84, mozjpeg: true };
for (const [prefix, ids] of Object.entries(STORIES)) {
  for (const [i, id] of ids.entries()) {
    await sharp(src(id)).rotate().jpeg(jpeg).toFile(path.join(UPLOADS, `${prefix}-${String(i + 1).padStart(2, '0')}.jpg`));
  }
}
for (const [file, [id, w, h, dir, pos]] of Object.entries(CROPS)) {
  await sharp(src(id)).rotate().resize(w, h, { fit: 'cover', position: pos ?? sharp.strategy.attention }).jpeg(jpeg).toFile(path.join(dir, file));
}

const cell = (s) => String(s ?? '').replace(/\|/g, '\\|');
const rows = [...meta.entries()].map(([id, r]) => `| ${id} | ${cell(r.title)} | ${cell(r.creator ?? 'StockSnap')} | ${r.license.toUpperCase()} | [source](${r.foreign_landing_url}) |`);
await mkdir('docs', { recursive: true });
await writeFile(
  'docs/sample-photo-credits.md',
  `# Sample photo credits\n\nThe demo content uses CC0 (public domain) photos from [StockSnap](https://stocksnap.io), found via [Openverse](https://openverse.org). No attribution is legally required; it is listed here as a courtesy. **Replace all of them with the photographer's own work before launch.**\n\nRegenerate with \`npm run sample-photos\`.\n\n| ID | Title | Creator | Licence | Source |\n|---|---|---|---|---|\n${rows.join('\n')}\n`,
);
console.log(`Wrote ${Object.values(STORIES).flat().length} gallery photos and ${Object.keys(CROPS).length} crops; credits in docs/sample-photo-credits.md`);
