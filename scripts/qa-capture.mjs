import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

const base = 'http://127.0.0.1:8080/';
await mkdir('screenshots', { recursive: true });
const browser = await chromium.launch({ headless: true });
for (const viewport of [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'mobile', width: 390, height: 844 },
]) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('console', m => { if (m.type() === 'error') errors.push(`console:${m.text()}`); });
  page.on('pageerror', e => errors.push(`page:${e.message}`));
  const response = await page.goto(base, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(2500);
  const result = await page.evaluate(() => ({
    title: document.title,
    width: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    canvas: document.querySelectorAll('canvas').length,
    buttons: [...document.querySelectorAll('button')].map(b => ({ text: b.textContent?.trim(), label: b.getAttribute('aria-label') })),
    body: document.body.innerText,
    localScene: localStorage.getItem('lumenfold.scene.v2')?.length ?? 0,
  }));
  await page.screenshot({ path: `screenshots/${viewport.name}.png` });
  console.log(JSON.stringify({ viewport, status: response?.status(), errors, result }));
  await page.close();
}
await browser.close();
