// npm run build && node tests/e2e/service-drive.mjs [輸出 JSON] [建置目錄] [逗號分隔的路段]
// 同一批 R0002 中站前後各 6 m。不依遊戲路軸移動起點。另記錄物理步的碰撞事件和逐幀載入情形。
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const [file = 'tests/e2e/out/service-drive.json', outDir = 'dist', ids] = process.argv.slice(2);
// PROFILE_ROUTES 可指定由 tools/research/profile-routes.mjs 產出的 51 條車道探針。
const city = process.env.CITY_ROUTES;
const expected = city ? Number(process.env.CITY_ROUTE_COUNT) : process.env.PROFILE_ROUTES ? 51 : 39;
assert(Number.isInteger(expected) && expected > 0);
const cases = JSON.parse(
  readFileSync(city ?? process.env.PROFILE_ROUTES ?? 'docs/qa/space-fixes-2026-12-12/service-routes.json', 'utf8'),
);
assert.equal(new Set(cases.map((r) => r.id)).size, expected);
const samples = ids ? cases.filter((c) => ids.split(',').includes(String(c.id))) : cases;
assert.equal(samples.length, ids ? ids.split(',').length : expected);
const server = await preview({
  build: { outDir },
  preview: { host: '127.0.0.1', port: 0, strictPort: true },
  logLevel: 'error',
});
const results = [],
  errors = [];
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push([r.url(), r.status()]);
  });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(server.resolvedUrls.local[0] + '?traffic=off');
  await page.click('button[data-play="free"]');
  await page.waitForFunction(() => window.__game?.state().carModelLoaded);
  for (const route of samples) {
    const data = await page.evaluate(async ({ x, z, dx, dz, id, distance = 12 }) => {
      const g = window.__game,
        frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const a = x - 6 * dx,
        b = z - 6 * dz,
        heading = (Math.atan2(dx, -dz) * 180) / Math.PI;
      const brake = { throttle: 0, brake: 1, steer: 0, handbrake: true };
      g.setInput(brake);
      g.teleport(a, b, heading);
      // 舊建置沒有 driveArea。串流地圖的磚數即使穩定在零也不能起跑。
      const ready = (s) =>
        s.chunksLoaded > 0 &&
        !s.travelling &&
        (!s.tilesTotal || s.tilesLoaded > 0) &&
        (!g.driveArea || g.driveArea().ready);
      let stable = 0,
        last = -1;
      for (let i = 0; i < 600 && stable < 36; i++) {
        await frame();
        const s = g.state();
        stable = s.tilesLoaded === last && ready(s) ? stable + 1 : 0;
        last = s.tilesLoaded;
      }
      if (stable < 36) throw new Error('目的地載入逾時 ' + id);
      g.teleport(a, b, heading);
      for (let i = 0; i < 12; i++) await frame();
      const start = g.state();
      if (!ready(start) || Math.hypot(start.x - a, start.z - b) > 1) throw new Error('起點未就緒 ' + id);
      g.monitorDrive?.(true);
      let notReady = 0;
      let maxDrift = 0,
        progress = 0,
        maxStep = 0,
        prev = start,
        frames = 0;
      const now = performance.now();
      g.setInput({ throttle: 1, brake: 0, steer: 0, handbrake: false });
      while (progress < distance && performance.now() - now < 6000 + (distance > 12 ? 150 * distance : 0)) {
        await frame();
        const s = g.state();
        if (distance > 12) {
          g.setInput({ throttle: s.speedKmh < 45 ? 0.8 : 0, brake: s.speedKmh > 50 ? 0.2 : 0, steer: 0, handbrake: false });
        }
        if (!ready(s)) notReady++;
        frames++;
        progress = (s.x - a) * dx + (s.z - b) * dz;
        maxDrift = Math.max(maxDrift, Math.abs((s.x - a) * dz - (s.z - b) * dx));
        maxStep = Math.max(maxStep, Math.hypot(s.x - prev.x, s.z - prev.z));
        prev = s;
      }
      g.setInput(brake);
      const stats = g.driveSample?.().stats;
      g.monitorDrive?.(false);
      const autoRight = prev.autoRight - start.autoRight;
      const passed =
        progress >= distance &&
        maxDrift < 0.85 &&
        maxStep < 2 &&
        autoRight === 0 &&
        notReady === 0 &&
        (!stats || (stats.steps > 0 && stats.impacts === 0 && stats.relocations === 0 && stats.maxAirborne <= 12));
      return {
        passed,
        progress,
        maxDrift,
        maxStep,
        autoRight,
        frames,
        kmh: prev.speedKmh,
        tiles: start.tilesLoaded,
        areaChecked: !!g.driveArea,
        notReady,
        stats,
      };
    }, route);
    results.push({ id: route.id, ...data });
    console.log(route.id, data.passed, data.progress.toFixed(2), data.maxDrift.toFixed(2));
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(
    file,
    JSON.stringify({ results, errors }, (_, v) => (typeof v === 'number' ? +v.toFixed(4) : v), 2) + '\n',
  );
  assert.deepEqual(errors, []);
  assert.deepEqual(
    results.filter((r) => !r.passed).map((r) => r.id),
    [],
  );
} finally {
  await browser?.close();
  await server.close();
}
