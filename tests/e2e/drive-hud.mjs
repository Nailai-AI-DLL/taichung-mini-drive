// npm run build && node tests/e2e/drive-hud.mjs [輸出目錄]
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { preview } from 'vite';
import { chromium } from 'playwright-core';
const out = process.argv[2] || 'tests/e2e/out/hud';
mkdirSync(out, { recursive: true });
const server = await preview({ preview: { host: '127.0.0.1', port: 0 }, logLevel: 'error' });
let browser;
const errors = [],
  samples = [];
const sizes = [
  [1440, 810],
  [1024, 768],
  [844, 390],
  [390, 844],
];
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (const theme of ['c', 'a', 'b']) {
    const p = await browser.newPage({ viewport: { width: 1440, height: 810 }, reducedMotion: 'reduce' });
    p.on('pageerror', (e) => errors.push(e.message));
    p.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await p.goto(server.resolvedUrls.local[0] + '?traffic=off&hud=' + theme);
    await p.click('[data-play=pickup]');
    await p.waitForFunction(
      () => window.__game.state().pickup.target && document.querySelector('.speed-limit').textContent === '40',
    );
    await p.locator('.help-toggle').click();
    await p.locator('.key-list').waitFor({ state: 'visible' });
    await p.locator('.help-toggle').click();
    await p.waitForFunction(() => !document.querySelector('.toast.show'));
    for (const [width, height] of sizes) {
      await p.setViewportSize({ width, height });
      await p.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const result = await p.evaluate(() => {
        const boxes = ['.road-sign.show', '.help', '.minimap', '.credit', '.speed', '.cici-head', '.cici-goal'].map(
          (selector) => {
            const node = document.querySelector(selector);
            const { x, y, right, bottom } = node.getBoundingClientRect();
            return { selector, x, y, right, bottom };
          },
        );
        const issues = [];
        for (const [index, a] of boxes.entries()) {
          if (
            a.x < -0.5 ||
            a.y < -0.5 ||
            a.right > innerWidth + 0.5 ||
            a.bottom > innerHeight + 0.5 ||
            a.right - a.x < 10
          )
            issues.push('bounds ' + a.selector);
          for (const b of boxes.slice(0, index)) {
            if (
              Math.min(a.right, b.right) > Math.max(a.x, b.x) + 0.5 &&
              Math.min(a.bottom, b.bottom) > Math.max(a.y, b.y) + 0.5
            )
              issues.push(a.selector + ' / ' + b.selector);
          }
        }
        const range = document.querySelector('.cici-goal-range');
        const goal = document.querySelector('.cici-goal');
        if (!range.textContent.endsWith(' m') || range.getBoundingClientRect().right > goal.getBoundingClientRect().right) {
          issues.push('distance');
        }
        const { x, z } = window.__game.state();
        const heading = 31.44 * Math.PI / 180;
        const rightM = (x + 1893.8) * Math.cos(heading) + (z - 392.8) * Math.sin(heading);
        if (Math.abs(rightM - 1.425) > 0.08) issues.push('lane');
        return { issues, rightM, limit: document.querySelector('.speed-limit').textContent };
      });
      samples.push({ theme, width, height, ...result });
      if (theme === 'c' || result.issues.length || width === 1440)
        await p.screenshot({ path: join(out, theme + width + '.jpg'), quality: 89 });
    }
    await p.setViewportSize({ width: 1440, height: 810 });
    if (theme === 'c') {
      await p.keyboard.down('s');
      await p.waitForFunction(() => document.querySelector('.speed-motion').textContent === '倒車');
      await p.keyboard.down('w');
      await p.waitForFunction(() => document.querySelector('.speed-motion').textContent === '煞車');
      await p.keyboard.up('s');
      await p.waitForFunction(() => document.querySelector('.speed.over-limit'));
      await p.keyboard.up('w');
      await p.keyboard.press('n');
      await p.screenshot({ path: join(out, 'moving-night.jpg'), quality: 90 });
    }
    await p.close();
  }
  console.table(samples);
  assert.deepEqual(errors, []);
  assert.ok(samples.every((s) => !s.issues.length && s.limit === '40'));
} finally {
  writeFileSync(join(out, 'hud.json'), JSON.stringify({ samples, errors }, null, 2) + '\n');
  await browser?.close();
  await server.close();
}
