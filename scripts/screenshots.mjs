// Captures full-page screenshots at the four target widths, light + dark.
// Usage: node scripts/screenshots.mjs <baseUrl> <outDir> [path1 path2 ...]
// Uses the locally installed Chrome (no browser download).
import { chromium } from 'playwright-core';

const [base = 'http://localhost:4322', out = './screenshots', ...paths] = process.argv.slice(2);
const routes = paths.length ? paths : ['/'];
const widths = [360, 768, 1280, 1920];
const executablePath = process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe';

const browser = await chromium.launch({ executablePath });
for (const scheme of ['light', 'dark']) {
  for (const width of widths) {
    const ctx = await browser.newContext({
      viewport: { width, height: 900 },
      colorScheme: scheme,
      deviceScaleFactor: 1,
      isMobile: width < 768,
      hasTouch: width < 768,
    });
    const page = await ctx.newPage();
    for (const route of routes) {
      await page.goto(base + route, { waitUntil: 'load' });
      // Scroll through so lazy images load and scroll-driven reveals finish.
      await page.evaluate(async () => {
        for (let y = 0; y < document.body.scrollHeight; y += 600) {
          window.scrollTo(0, y);
          await new Promise((r) => setTimeout(r, 60));
        }
        window.scrollTo(0, 0);
      });
      await page.waitForTimeout(400);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      const name = `${route.replace(/\W+/g, '_') || 'home'}-${width}-${scheme}.png`;
      await page.screenshot({ path: `${out}/${name}`, fullPage: true });
      console.log(`${name}${overflow > 0 ? `  HORIZONTAL OVERFLOW ${overflow}px` : ''}`);
    }
    await ctx.close();
  }
}
await browser.close();
