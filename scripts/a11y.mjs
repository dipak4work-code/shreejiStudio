// axe-core accessibility scan (WCAG 2.0/2.1/2.2 A + AA, plus best practices).
// Every page at 360px and 1280px, light and dark theme, plus interactive
// states: mobile menu open, lightbox open, form with errors.
//   npm run build && node scripts/serve-dist.mjs   (in another terminal)
//   node scripts/a11y.mjs [baseUrl]
import { chromium } from 'playwright-core';
import { readFile } from 'node:fs/promises';

const base = process.argv[2] ?? 'http://localhost:4350';
const PAGES = ['/', '/portfolio/', '/portfolio/sample-wedding-story/', '/services/', '/about/', '/contact/', '/journal/', '/journal/welcome/', '/404.html', '/contact/thanks/'];
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
const axeSource = await readFile('node_modules/axe-core/axe.min.js', 'utf8');
const executablePath = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const browser = await chromium.launch({ executablePath });
let total = 0;
const seen = new Map();

async function scan(page, label) {
  await page.addScriptTag({ content: axeSource });
  const res = await page.evaluate(async (tags) => {
    // eslint-disable-next-line no-undef
    const r = await axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] });
    return r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 4) }));
  }, TAGS);
  for (const v of res) {
    const key = `${v.id} @ ${label.split(' ')[0]}`;
    if (seen.has(key)) continue;
    seen.set(key, true);
    total++;
    console.log(`  ✗ [${v.impact}] ${v.id}: ${v.help}\n      ${label}\n      ${v.nodes.join('\n      ')}`);
  }
  return res.length;
}

async function settle(page) {
  // Scroll through so lazy images load and scroll-driven reveals complete.
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 40)); }
    window.scrollTo(0, 0);
  });
  await page.waitForTimeout(300);
}

for (const scheme of ['light', 'dark']) {
  for (const width of [360, 1280]) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, reducedMotion: 'reduce', isMobile: width < 768, hasTouch: width < 768 });
    // Keep third-party Turnstile out of the scan (its iframe is Cloudflare's responsibility).
    await ctx.route('https://challenges.cloudflare.com/**', (r) => r.abort());
    const page = await ctx.newPage();
    for (const p of PAGES) {
      await page.goto(base + p, { waitUntil: 'load' });
      await settle(page);
      await scan(page, `${p} ${width}px ${scheme}`);
    }

    // Interactive states
    await page.goto(base + '/', { waitUntil: 'load' });
    if (width < 1024) {
      await page.click('button[popovertarget="mobile-menu"]');
      await page.waitForTimeout(300);
      await scan(page, `/ [menu open] ${width}px ${scheme}`);
    }
    await page.goto(base + '/portfolio/sample-wedding-story/#photo-2', { waitUntil: 'load' });
    await page.waitForSelector('dialog.lb[open]');
    await page.waitForTimeout(400);
    await scan(page, `/portfolio/… [lightbox open] ${width}px ${scheme}`);

    await page.goto(base + '/contact/', { waitUntil: 'load' });
    await page.click('[data-submit]');
    await page.waitForTimeout(200);
    await scan(page, `/contact/ [form errors] ${width}px ${scheme}`);
    await ctx.close();
  }
}
await browser.close();
console.log(total ? `\n${total} distinct violation(s).` : '\nNo axe violations (WCAG 2.2 A/AA + best practices) on any page, size, theme or state.');
process.exitCode = total ? 1 : 0;
