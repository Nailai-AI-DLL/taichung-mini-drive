// node tests/e2e/boot-pairs.mjs <基準建置> <新版建置> <輸出檔>
// 固定同機同瀏覽器，交替啟動兩版各六次。每次新建無快取瀏覽器內容，GPU／OS 快取仍可能共用。
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
const [before, after, out] = process.argv.slice(2);
assert(before && after && out);
const map = (folder) => readFileSync(join(folder, 'map', 'range-a', 'index.json'));
assert(map(before).equals(map(after)), '地圖不一致');
const servers = {},
  results = [],
  errors = [];
let browser;
try {
  for (const [key, outDir] of Object.entries({ before, after })) {
    servers[key] = await preview({
      build: { outDir },
      preview: { host: '127.0.0.1', port: 0, strictPort: true },
      logLevel: 'error',
    });
  }
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  for (let i = 0; i < 6; i++)
    for (const key of i % 2 ? ['after', 'before'] : ['before', 'after']) {
      const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      await page.addInitScript(() => {
        const times = (window.__boot = {});
        function collect() {
          const g = window.__game;
          if (g) {
            times.menu ??= performance.now();
            const s = g.state();
            if (s.frames > 0) times.first ??= performance.now();
            if (s.carModelLoaded) times.car ??= performance.now();
            if (times.first && times.car) return;
          }
          requestAnimationFrame(collect);
        }
        requestAnimationFrame(collect);
      });
      await page.goto(servers[key].resolvedUrls.local[0] + '?traffic=off');
      await page.waitForFunction(() => window.__boot.car && window.__boot.first);
      const run = await page.evaluate(() => {
        const round = (n) => Math.round(n * 10) / 10;
        const times = window.__boot;
        const s = window.__game.state();
        const m = Object.fromEntries(
          performance
            .getEntriesByType('mark')
            .filter((m) => m.name.startsWith('drive:'))
            .map((m) => [m.name.slice(6), m.startTime]),
        );
        const tiles = performance
          .getEntriesByType('resource')
          .filter((e) => e.name.includes('/tiles/') && e.responseEnd <= times.menu);
        return {
          menu: round(times.menu),
          first: round(times.first),
          car: round(times.car),
          boot: round(m.boot),
          world: round(m.world - m.boot),
          scene: round(m.scene - m.world),
          chunks: round(m.chunks - m.scene),
          compile: round(m.compiled - m.chunks),
          firstRender: round(m['first-render']),
          afterCompile: round(times.first - m.compiled),
          tiles: tiles.length,
          bytes: tiles.reduce((n, r) => n + r.decodedBodySize, 0),
          quality: s.quality,
          geometries: s.geometries,
        };
      });
      results.push({ pair: i + 1, key, ...run });
      console.log(i + 1, key, run.first);
      await page.close();
    }
  const summary = {};
  for (const key of ['before', 'after']) {
    const subset = results.filter((r) => r.key === key),
      row = {};
    for (const col of [
      'menu',
      'first',
      'car',
      'boot',
      'world',
      'scene',
      'chunks',
      'compile',
      'firstRender',
      'afterCompile',
    ]) {
      const v = subset.map((r) => r[col]).sort((a, b) => a - b);
      assert(v.every(Number.isFinite), col);
      row[col] = +(0.5 * (v[2] + v[3])).toFixed(2);
    }
    summary[key] = row;
  }
  writeFileSync(out, JSON.stringify({ chrome: browser.version(), errors, results, medianMs: summary }, null, 2) + '\n');
  assert.deepEqual(errors, []);
  assert.equal(new Set(results.map((r) => r.bytes)).size, 1);
  assert(results.every((r) => r.tiles === 6 && r.quality === 'balanced' && r.first < 10000));
} finally {
  await browser?.close();
  for (const server of Object.values(servers)) await server.close();
}
