// node --import tsx tests/e2e/revisit-city.mjs <routes.json> <out.json>
// 同一頁來回載入相同區域，和實際駕車分開量測。使用固定位置、朝向及日夜，回站後比對駐留集合。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { GridElevationSampler } from '../../src/world/surface.ts';

const [routesFile, out] = process.argv.slice(2);
assert(routesFile && out);
const grid = JSON.parse(readFileSync('public/map/range-a/elevation.json'));
const elevation = new GridElevationSampler({
  ...grid,
  heights: grid.heights.map((h) => h / grid.quant),
});
const routes = readFileSync(routesFile);
const stops = JSON.parse(routes).map(({ id, points }, i) => {
  const [x, z, h] = points.at(-21),
    [tx, tz] = points.at(-20);
  return {
    id,
    x,
    z,
    y: elevation.sampleY(x, z) + h,
    heading: (Math.atan2(tx - x, z - tz) * 180) / Math.PI,
    night: i !== 0,
  };
});
const server = await preview({
  preview: { host: '127.0.0.1', port: 0, strictPort: true },
  logLevel: 'error',
});
const report = {
  routesHash: createHash('sha256').update(routes).digest('hex'),
  viewport: { width: 1920, height: 1080 },
  stops,
  errors: [],
  visits: [],
};
let browser;
try {
  browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--enable-precise-memory-info'],
  });
  report.browser = browser.version();
  const page = await browser.newPage({
    viewport: report.viewport,
    deviceScaleFactor: 1,
  });
  page.on('pageerror', (e) => report.errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') report.errors.push(m.text());
  });
  page.on('requestfailed', (r) => report.errors.push([new URL(r.url()).pathname, r.failure()?.errorText]));
  page.on('response', (r) => {
    if (r.status() >= 400) report.errors.push([new URL(r.url()).pathname, r.status()]);
  });
  await page.goto(server.resolvedUrls.local[0] + '?traffic=off');
  await page.click('button[data-play=free]');
  await page.waitForFunction(() => window.__game?.state().carModelLoaded);
  stops.push(
    await page.evaluate(() => {
      const g = window.__game;
      g.setInput({ steer: 0, throttle: 0, brake: 0, handbrake: true });
      const s = g.state();
      return {
        id: 'home',
        x: s.x,
        z: s.z,
        heading: s.headingDeg,
        night: false,
      };
    }),
  );
  for (let pass = 1; pass <= 5; pass++) {
    for (const stop of stops) {
      const frames = await page.evaluate(async ({ x, z, y, heading, night }) => {
        const g = window.__game;
        g.setNight(night);
        g.teleport(x, z, heading, y);
        let prev,
          steady = 0;
        for (let i = 1; i <= 480; i++) {
          await new Promise(requestAnimationFrame);
          if (i % 10) continue;
          const s = g.state(),
            area = g.driveArea();
          const key = JSON.stringify([area.tiles.sort(), s.chunksLoaded, s.textures, s.geometries]);
          steady = area.ready && key === prev ? steady + 10 : 0;
          prev = key;
          if (i >= 120 && steady >= 40) return i;
        }
        throw Error('區域未就緒或讀值不穩定');
      }, stop);
      await page.requestGC();
      const visit = await page.evaluate(() => {
        const s = window.__game.state(),
          area = window.__game.driveArea();
        return {
          ready: area.ready,
          x: s.x,
          z: s.z,
          y: s.y,
          heading: s.headingDeg,
          tiles: area.tiles.sort(),
          chunks: s.chunksLoaded,
          geometries: s.geometries,
          textures: s.textures,
          heapMiB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(2),
        };
      });
      report.visits.push({ pass, id: stop.id, frames, ...visit });
      console.log(pass, stop.id, visit.tiles.length, visit.chunks, visit.geometries, visit.textures, visit.heapMiB);
      assert(
        visit.ready &&
          Math.hypot(visit.x - stop.x, visit.z - stop.z) < 1 &&
          (stop.y === undefined || Math.abs(visit.y - stop.y) < 1),
        stop.id,
      );
    }
  }
  assert.deepEqual(report.errors, []);
  for (const { id } of stops) {
    // 第一圈預熱。後四圈同站的圖磚及 WebGL 物件計數應一致。JS 堆積受瀏覽器回收策略影響，僅記錄。
    const [reference, ...rest] = report.visits.filter((v) => v.id === id && v.pass >= 2);
    for (const v of rest)
      for (const key of ['tiles', 'chunks', 'geometries', 'textures'])
        assert.deepEqual(v[key], reference[key], id + ' ' + key);
  }
} finally {
  writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
  await browser?.close();
  await server.close();
}
