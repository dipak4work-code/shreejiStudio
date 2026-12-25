// Records two walkthrough videos (website + admin) as .webm files.
// Usage: node scripts/record-demo.mjs [baseUrl] [outDir]
// Needs the local server running (npm run dev:cf). Uses installed Chrome.
// The admin tour never saves: it only shows validation and unsaved-change states.
import { chromium } from 'playwright-core';
import { mkdirSync, renameSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const [base = 'http://localhost:8788', out = './demo-videos'] = process.argv.slice(2);
const executablePath = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const size = { width: 1280, height: 720 };
mkdirSync(out, { recursive: true });

// A visible cursor and a caption bar, re-created on every page load.
const overlay = () => {
  const setup = () => {
    if (document.getElementById('__demo-cursor')) return;
    const c = document.createElement('div');
    c.id = '__demo-cursor';
    c.style.cssText = 'position:fixed;z-index:2147483647;left:-40px;top:-40px;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;background:rgba(122,28,36,.35);border:2px solid #7a1c24;pointer-events:none;transition:transform .12s';
    document.documentElement.append(c);
    addEventListener('mousemove', (e) => { c.style.left = e.clientX + 'px'; c.style.top = e.clientY + 'px'; }, true);
    addEventListener('mousedown', () => { c.style.transform = 'scale(.7)'; }, true);
    addEventListener('mouseup', () => { c.style.transform = ''; }, true);
    const cap = document.createElement('div');
    cap.id = '__demo-caption';
    cap.style.cssText = 'position:fixed;z-index:2147483646;left:50%;bottom:28px;transform:translateX(-50%);max-width:80%;padding:10px 20px;border-radius:999px;background:rgba(20,18,16,.85);color:#fff;font:500 17px/1.3 system-ui,sans-serif;pointer-events:none;opacity:0;transition:opacity .3s';
    document.documentElement.append(cap);
    const saved = sessionStorage.getItem('__demo-caption');
    if (saved) { cap.textContent = saved; cap.style.opacity = '1'; }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setup); else setup();
};

const wait = (page, ms) => page.waitForTimeout(ms);
const caption = (page, text) => page.evaluate((t) => {
  sessionStorage.setItem('__demo-caption', t);
  const cap = document.getElementById('__demo-caption');
  if (cap) { cap.textContent = t; cap.style.opacity = t ? '1' : '0'; }
}, text);

async function moveTo(page, locator) {
  await locator.scrollIntoViewIfNeeded();
  const b = await locator.boundingBox();
  if (b) await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 25 });
  await wait(page, 250);
}
async function click(page, locator) {
  await moveTo(page, locator);
  await locator.click();
}
async function smoothScroll(page, { to = 'bottom', speed = 900 } = {}) {
  await page.evaluate(async ({ to, speed }) => {
    const target = to === 'bottom' ? document.documentElement.scrollHeight - innerHeight : to;
    const start = scrollY, dist = target - start;
    const dur = Math.max(800, Math.abs(dist) / speed * 1000);
    const t0 = performance.now();
    await new Promise((r) => {
      const step = (now) => {
        const p = Math.min(1, (now - t0) / dur);
        scrollTo(0, start + dist * (p < .5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2));
        p < 1 ? requestAnimationFrame(step) : r();
      };
      requestAnimationFrame(step);
    });
  }, { to, speed });
}
async function go(page, path) {
  await page.goto(base + path, { waitUntil: 'load' });
  await wait(page, 600);
}

async function record(name, tour, contextOptions = {}) {
  const browser = await chromium.launch({ executablePath });
  const ctx = await browser.newContext({ viewport: size, recordVideo: { dir: out, size }, ...contextOptions });
  await ctx.addInitScript(overlay);
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept());
  try {
    await tour(page);
  } finally {
    const video = page.video();
    await ctx.close();
    await browser.close();
    const file = join(out, `${name}.webm`);
    if (existsSync(file)) rmSync(file);
    renameSync(await video.path(), file);
    console.log('saved', file);
  }
}

// ---------- Website ----------
await record('website-tour', async (page) => {
  await go(page, '/');
  await caption(page, 'Home page — hero, featured stories, services and reviews');
  await wait(page, 2000);
  await smoothScroll(page, { speed: 700 });
  await wait(page, 1200);
  await smoothScroll(page, { to: 0, speed: 3000 });

  await caption(page, 'Portfolio — filter stories by category');
  await click(page, page.locator('header a[href="/portfolio/"]').first());
  await page.waitForLoadState('load');
  await wait(page, 1500);
  const filter = page.locator('main a[href="/portfolio/?cat=weddings"]').first();
  if (await filter.count()) { await click(page, filter); await page.waitForLoadState('load'); await wait(page, 1500); }
  await smoothScroll(page, { to: 400, speed: 600 });

  await caption(page, 'A story — full gallery with a photo viewer');
  const story = page.locator('main a[href^="/portfolio/"]:not([href*="?"]):not([href="/portfolio/"]):visible').first();
  await click(page, story);
  await page.waitForLoadState('load');
  await wait(page, 1500);
  await smoothScroll(page, { to: 700, speed: 600 });
  const photo = page.locator('[data-lb]').first();
  await click(page, photo);
  await wait(page, 1800);
  for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowRight'); await wait(page, 1300); }
  await page.keyboard.press('Escape');
  await wait(page, 800);

  await caption(page, 'Services & pricing');
  await go(page, '/services/');
  await wait(page, 1200);
  await smoothScroll(page, { speed: 800 });
  await wait(page, 800);

  await caption(page, 'About the photographer');
  await go(page, '/about/');
  await wait(page, 1200);
  await smoothScroll(page, { speed: 900 });

  await caption(page, 'Journal — blog posts');
  await go(page, '/journal/');
  await wait(page, 1500);
  await smoothScroll(page, { speed: 900 });

  await caption(page, 'Contact — enquiry form, WhatsApp and call buttons');
  await go(page, '/contact/');
  await wait(page, 1200);
  const name = page.locator('#f-name');
  await click(page, name);
  await name.pressSequentially('Priya Sharma', { delay: 70 });
  const email = page.locator('#f-email');
  await click(page, email);
  await email.pressSequentially('priya@example.com', { delay: 50 });
  await moveTo(page, page.locator('#f-type'));
  await page.locator('#f-type').selectOption({ index: 1 });
  await wait(page, 1500);
  await smoothScroll(page, { speed: 700 });
  await wait(page, 1000);

  await caption(page, 'Works on phones too');
  await page.setViewportSize({ width: 390, height: 720 });
  await go(page, '/');
  await wait(page, 1200);
  const menu = page.locator('button[popovertarget="mobile-menu"]').first();
  if (await menu.isVisible()) { await click(page, menu); await wait(page, 1800); await page.keyboard.press('Escape'); }
  await smoothScroll(page, { to: 1500, speed: 700 });
  await wait(page, 1500);
});

// ---------- Admin ----------
await record('admin-tour', async (page) => {
  await go(page, '/admin/');
  await page.waitForSelector('nav[aria-label="Admin"]');
  await caption(page, 'Studio admin — every section of the website in one place');
  await wait(page, 2500);

  await caption(page, 'Portfolio stories — reorder, edit or add new');
  await click(page, page.getByRole('link', { name: 'Portfolio stories' }).first());
  await wait(page, 2200);

  await caption(page, 'Editing a story — title, text, cover photo and gallery');
  await click(page, page.locator('main ul a, main ol a').first());
  await page.waitForSelector('#f-title');
  await wait(page, 1500);
  const title = page.locator('#f-title');
  await click(page, title);
  await page.keyboard.press('End');
  await title.pressSequentially(' (sample edit)', { delay: 60 });
  await caption(page, 'Changes are tracked — "Unsaved changes" appears until you save');
  await smoothScroll(page, { to: 0, speed: 2000 });
  await wait(page, 2200);

  await caption(page, 'Every photo needs a description (alt text) — good for Google and accessibility');
  const alt = page.locator('input[id$="-alt"]').first();
  await click(page, alt);
  await alt.fill('');
  await wait(page, 800);
  await click(page, page.getByRole('button', { name: 'Save & publish' }));
  await wait(page, 2800);
  await smoothScroll(page, { speed: 700 });
  await wait(page, 1000);

  await caption(page, 'Photo library — upload once, reuse anywhere');
  await click(page, page.getByRole('link', { name: 'Photo library' }).first());
  await wait(page, 1800);
  await smoothScroll(page, { speed: 700 });
  await wait(page, 800);
  await smoothScroll(page, { to: 0, speed: 3000 });

  await caption(page, 'Services & pricing — packages and what\'s included');
  await click(page, page.getByRole('link', { name: 'Services & pricing' }).first());
  await wait(page, 1500);
  await click(page, page.locator('main ul a, main ol a').first());
  await wait(page, 1500);
  await smoothScroll(page, { speed: 700 });

  await caption(page, 'Home page text and photos');
  await click(page, page.getByRole('link', { name: 'Home page' }).first());
  await wait(page, 1500);
  await smoothScroll(page, { speed: 800 });

  await caption(page, 'Site settings — name, contact details, WhatsApp, hours, SEO');
  await click(page, page.getByRole('link', { name: 'Site settings' }).first());
  await wait(page, 1800);
  await smoothScroll(page, { speed: 600 });
  await wait(page, 1000);
  await smoothScroll(page, { to: 0, speed: 3000 });

  await caption(page, '"Publish website" rebuilds the live site with your changes (1–2 minutes)');
  await moveTo(page, page.getByRole('button', { name: 'Publish website' }));
  await wait(page, 3000);
});
