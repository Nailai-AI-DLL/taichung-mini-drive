// npm run build && node tests/e2e/traffic-density.mjs [輸出目錄]
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { preview } from 'vite';
import { chromium } from 'playwright-core';
const out = process.argv[2] || 'tests/e2e/out/density';
mkdirSync(out, { recursive: true });
const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
let browser;
const errors = [],
  samples = [];
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const p = await browser.newPage({ viewport: { width: 1440, height: 810 } });
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  const density = p.locator('.drive-settings select[name=density]');
  const snapshot = async (label, count, target) => {
    await p.waitForFunction((n) => window.__game.state().trafficCars === n, count, { timeout: 12000 });
    const row = await p.evaluate(() => {
      const { trafficCars, trafficBodies, trafficTarget, paused, quality } = window.__game.state();
      return { trafficCars, trafficBodies, trafficTarget, paused, quality };
    });
    assert.equal(row.trafficTarget, target);
    assert.equal(row.trafficBodies, count);
    assert.equal(row.trafficCars, count);
    assert.equal(row.quality, 'balanced');
    samples.push({ label, ...row });
  };
  await p.goto(server.resolvedUrls.local[0]);
  assert.equal(await density.inputValue(), 'normal');
  await density.selectOption('busy');
  await p.click('[data-play=free]');
  await snapshot('busy', 45, 45);
  await p.keyboard.press('Escape');
  await density.selectOption('light');
  await snapshot('paused', 45, 15);
  await p.screenshot({ path: join(out, 'pause.jpg'), quality: 85 });
  await p.click('[data-action=pause]');
  await snapshot('light', 15, 15);
  await p.keyboard.press('t');
  await snapshot('off', 0, 15);
  await p.keyboard.press('t');
  await snapshot('on', 15, 15);
  await p.reload();
  assert.equal(await density.inputValue(), 'light');
  await p.click('[data-play=free]');
  await snapshot('restored', 15, 15);
  await p.keyboard.press('Escape');
  await density.selectOption('normal');
  await p.click('[data-action=pause]');
  await snapshot('normal', 30, 30);
  assert.deepEqual(errors, []);
  writeFileSync(join(out, 'density.json'), JSON.stringify({ samples, errors }, null, 2) + '\n');
  console.table(samples);
} finally {
  await browser?.close();
  await server.close();
}
