// npm run build && node tests/e2e/controls.mjs [輸出目錄]
// 惠來路出生點使用實際鍵盤事件，檢查重疊煞車、視角切換與重置。關閉隨機交通。
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const out = process.argv[2] ?? 'tests/e2e/out/controls';
mkdirSync(out, { recursive: true });
const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
let browser;
const errors = [],
  samples = [];
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 810 } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  const snapshot = async (label) => {
    const sample = await page.evaluate(() => {
      const { x, y, z, headingDeg, speedKmh, cameraPos, firstPerson, autoRight, roadName } = window.__game.state();
      return { x, y, z, headingDeg, speedKmh, cameraPos, firstPerson, autoRight, roadName };
    });
    samples.push({ label, ...sample });
    assert([sample.x, sample.y, sample.z, ...sample.cameraPos, sample.speedKmh].every(Number.isFinite));
    assert.equal(sample.autoRight, 0);
    return sample;
  };
  await page.goto(server.resolvedUrls.local[0] + '?traffic=off');
  await page.click('button[data-play=free]');
  await page.waitForFunction(() => window.__game.state().carModelLoaded);
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.__game.state().speedKmh >= 32, undefined, { timeout: 15000 });
  const start = await snapshot('throttle');
  await page.keyboard.down('s');
  await page.waitForFunction(() => Math.abs(window.__game.state().speedKmh) < 0.5, undefined, { timeout: 7000 });
  const stop = await snapshot('brake');
  await page.waitForTimeout(1200);
  const hold = await snapshot('hold');
  const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  assert(distance(start, stop) < 25 && distance(stop, hold) < 0.4 && Math.abs(hold.speedKmh) < 1);
  await page.keyboard.up('w');
  await page.keyboard.up('s');
  await page.screenshot({ path: join(out, 'chase.jpg'), quality: 90 });
  await page.keyboard.press('c');
  await page.keyboard.press('c');
  await page.waitForFunction(() => window.__game.state().firstPerson);
  await snapshot('eye');
  await page.screenshot({ path: join(out, 'eye.jpg'), quality: 90 });
  await page.keyboard.down('w');
  await page.waitForFunction(() => window.__game.state().speedKmh >= 15);
  await page.keyboard.up('w');
  await page.keyboard.press('r');
  const reset = await snapshot('reset');
  assert(Math.abs(reset.speedKmh) < 1 && reset.firstPerson);
  await page.waitForTimeout(500);
  await snapshot('settled');
  assert.deepEqual(errors, []);
  writeFileSync(join(out, 'controls.json'), JSON.stringify({ samples, errors }, null, 2) + '\n');
  console.log({
    brakeDistanceM: distance(start, stop),
    holdDriftM: distance(stop, hold),
    speedAfterReset: reset.speedKmh,
  });
} finally {
  await browser?.close();
  await server.close();
}
