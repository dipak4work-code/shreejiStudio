// Lighthouse (mobile, default throttling) on every page, plus a JS budget check.
//   npm run build && node scripts/serve-dist.mjs   (in another terminal)
//   node scripts/lighthouse.mjs [baseUrl] [path ...]
// Reports are saved to .cache/lighthouse/<page>.html for details.
import lighthouse from 'lighthouse';
import * as chromeLauncher from 'chrome-launcher';
import { mkdir, writeFile } from 'node:fs/promises';

const [base = 'http://localhost:4350', ...only] = process.argv.slice(2);
const PAGES = only.length
  ? only
  : ['/', '/portfolio/', '/portfolio/sample-wedding-story/', '/services/', '/about/', '/contact/', '/journal/', '/journal/welcome/', '/404.html'];
// Own JS per page: external scripts (bytes over the wire) + inline scripts,
// excluding the on-demand lightbox and third-party scripts.
const JS_BUDGET = 60 * 1024;
// Error pages are deliberately noindex, so Lighthouse's "is-crawlable" SEO check is expected to fail there.
const NOINDEX = new Set(['/404.html']);
const chromePath = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';

await mkdir('.cache/lighthouse', { recursive: true });
const chrome = await chromeLauncher.launch({ chromePath, chromeFlags: ['--headless=new', '--no-first-run'] });
const pct = (s) => (s == null ? ' n/a' : String(Math.round(s * 100)).padStart(4));
const rows = [];
let failed = false;

try {
  for (const p of PAGES) {
    const result = await lighthouse(base + p, { port: chrome.port, output: ['json', 'html'], logLevel: 'error' });
    const lhr = result.lhr;
    const c = lhr.categories;
    const scores = [c.performance.score, c.accessibility.score, c['best-practices'].score, c.seo.score];
    const reqs = lhr.audits['network-requests']?.details?.items ?? [];
    const ownJs = reqs
      .filter((r) => r.resourceType === 'Script' && r.url.startsWith(base) && !/lightbox/.test(r.url))
      .reduce((n, r) => n + (r.transferSize ?? 0), 0);
    // Inline scripts count towards the budget too (JSON-LD data blocks do not).
    const html = await (await fetch(base + p)).text();
    const inlineJs = [...html.matchAll(/<script(?![^>]*\bsrc=)(?![^>]*application\/ld\+json)[^>]*>([\s\S]*?)<\/script>/g)].reduce((n, m) => n + Buffer.byteLength(m[1]), 0);
    const totalJs = ownJs + inlineJs;
    const m = (id) => lhr.audits[id]?.displayValue ?? '';
    rows.push({ p, scores, ownJs: totalJs, lcp: m('largest-contentful-paint'), cls: m('cumulative-layout-shift'), tbt: m('total-blocking-time') });
    const slug = p.replace(/\W+/g, '_') || 'home';
    await writeFile(`.cache/lighthouse/${slug}.html`, result.report[1]);

    const seoExempt = NOINDEX.has(p) && lhr.audits['is-crawlable'].score === 0;
    const low = scores.some((sc, i) => sc < 0.9 && !(i === 3 && seoExempt)) || totalJs > JS_BUDGET;
    if (low) failed = true;
    console.log(`${p.padEnd(36)} P${pct(scores[0])}  A${pct(scores[1])}  BP${pct(scores[2])}  SEO${pct(scores[3])}   JS ${(totalJs / 1024).toFixed(1)} KB${seoExempt ? '  (noindex: SEO crawlability exempt)' : ''}   LCP ${rows.at(-1).lcp}  CLS ${rows.at(-1).cls}  TBT ${rows.at(-1).tbt}${low ? '   <-- below target' : ''}`);
    if (low) {
      for (const cat of Object.values(c)) {
        for (const ref of cat.auditRefs) {
          const a = lhr.audits[ref.id];
          if (ref.weight > 0 && a.score !== null && a.score < 0.9) console.log(`      [${cat.title}] ${a.title}${a.displayValue ? ` — ${a.displayValue}` : ''}`);
        }
      }
    }
  }
} finally {
  chrome.kill();
}
await writeFile('.cache/lighthouse/summary.json', JSON.stringify(rows, null, 2));
console.log(failed ? '\nSome pages are below target (90 / 60 KB).' : '\nAll pages meet the targets (90+ in every category, JS under 60 KB).');
process.exitCode = failed ? 1 : 0;
