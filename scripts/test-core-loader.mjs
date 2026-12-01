import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

// Exercise the real default loader, including Vite's ?url asset handling.
const server = await createServer({ configFile: false, server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  server.middlewares.use((req, res, next) => {
    if (req.url !== '/') return next();
    res.setHeader('Content-Type', 'text/html');
    res.end('<!doctype html><title>Core loader check</title>');
  });
  await server.listen();
  const ssr = await server.ssrLoadModule('/src/lib/core/geometry.ts');
  const spec = { weave: 'ribbon', freq: 5, sweep: 0.7, start: 1.4, drift: -2.3, phase: 2.4, scale: 0.85, hue: 28 };
  assert.equal((await ssr.generateGeometry(spec, 100, 6)).backend, 'js');
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(server.resolvedUrls.local[0]);
  const result = await page.evaluate(async spec => {
    const { generateGeometry } = await import('/src/lib/core/geometry.ts');
    return generateGeometry(spec, 100, 6);
  }, spec);
  assert.equal(result.backend, 'wasm');
  assert.equal(result.paths.length, 12);
  assert.ok(result.paths.every(path => path.every(p => Number.isFinite(p.x) && Number.isFinite(p.y))));
  assert.deepEqual(errors, []);
  console.log('PASS: Vite SSR fallback and browser default WASM loader');
} finally {
  await browser?.close();
  await server.close();
}
