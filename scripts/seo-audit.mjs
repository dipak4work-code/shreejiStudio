// SEO audit of the built site: titles, descriptions, canonicals, share images,
// JSON-LD validity and duplicates. Run after `npm run build`: npm run audit:seo
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';

const walk = (d) =>
  readdirSync(d).flatMap((f) => {
    const p = path.join(d, f);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.html') ? [p] : [];
  });
const pages = walk('dist').filter((p) => !p.split(path.sep).includes('admin'));
const titles = new Map();
const descs = new Map();
let problems = 0;
const get = (h, re) => (h.match(re) || [])[1];

for (const p of pages) {
  const h = readFileSync(p, 'utf8');
  const url = '/' + path.relative('dist', p).split(path.sep).join('/').replace(/index\.html$/, '');
  const t = get(h, /<title>([^<]*)<\/title>/);
  const d = get(h, /<meta name="description" content="([^"]*)"/);
  const canon = get(h, /<link rel="canonical" href="([^"]*)"/);
  const og = get(h, /<meta property="og:image" content="([^"]*)"/);
  const tw = get(h, /<meta name="twitter:card" content="([^"]*)"/);
  const noindex = /name="robots" content="noindex/.test(h);
  const types = [...h.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => {
    try {
      return [].concat(JSON.parse(m[1])['@type']).join('+');
    } catch {
      problems++;
      return 'INVALID-JSON';
    }
  });
  const ogFile = og && path.join('dist', new URL(og).pathname);
  const issues = [];
  if (!t) issues.push('no title');
  if (!d) issues.push('no description');
  if (!canon) issues.push('no canonical');
  if (tw !== 'summary_large_image') issues.push('no twitter card');
  if (!og || !existsSync(ogFile)) issues.push(`og image missing (${og})`);
  if (d && d.length > 170) issues.push(`description ${d.length} chars`);
  if (!noindex) {
    titles.set(t, [...(titles.get(t) || []), url]);
    descs.set(d, [...(descs.get(d) || []), url]);
  }
  problems += issues.length;
  console.log(`${url.padEnd(40)} ${noindex ? '[noindex] ' : ''}${types.join(', ')}${issues.length ? '  !! ' + issues.join('; ') : ''}`);
}
for (const [k, v] of [...titles, ...descs]) {
  if (v.length > 1) {
    problems++;
    console.log('DUPLICATE:', String(k).slice(0, 60), v);
  }
}
const sm = readFileSync('dist/sitemap-0.xml', 'utf8');
const locs = [...sm.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
console.log(`\nsitemap: ${locs.length} urls -> ${locs.join(' ')}`);
console.log(problems ? `\n${problems} problem(s)` : '\nno problems');
