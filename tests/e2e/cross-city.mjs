// npm run build && node tests/e2e/cross-city.mjs <routes.json> <out-dir> [id,...]
// 同一頁、同一輛車。每段僅在開始時定位一次，行駛中只給方向、油門、煞車與日夜。
// 不開 AI，另外由 test:e2e 與 traffic-lanes 驗收車流。報告的耗時為真實 RAF 時間。
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { preview } from 'vite';
const [routesPath, output, filter] = process.argv.slice(2);
assert(routesPath && output);
mkdirSync(output, { recursive: true });
const hash = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const routes = JSON.parse(readFileSync(routesPath, 'utf8')).filter((r) => !filter || filter.split(',').includes(r.id));
assert(routes.length);
const { minX, minZ, step, cols, heights, quant } = JSON.parse(readFileSync('public/map/range-a/elevation.json'));
function ground(x, z) {
  const u = (x - minX) / step,
    v = (z - minZ) / step,
    i = Math.floor(u),
    j = Math.floor(v);
  const h = (r) => (heights[r * cols + i] * (i + 1 - u) + heights[r * cols + i + 1] * (u - i)) / quant;
  return h(j) * (j + 1 - v) + h(j + 1) * (v - j);
}
const server = await preview({ preview: { host: '127.0.0.1', port: 0, strictPort: true }, logLevel: 'error' });
const report = {
  build: hash('dist/index.html'),
  routesHash: hash(routesPath),
  indexHash: hash('public/map/range-a/index.json'),
  viewport: { width: 1920, height: 1080 },
  traffic: false,
  errors: [],
  runs: [],
  returns: [],
};
const save = () => writeFileSync(join(output, 'drive.json'), JSON.stringify(report, null, 2) + '\n');
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-precise-memory-info'] });
  report.browser = browser.version();
  const page = await browser.newPage({ viewport: report.viewport, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => report.errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') report.errors.push(m.text());
  });
  page.on('response', (r) => {
    if (r.status() >= 400) report.errors.push([r.status(), new URL(r.url()).pathname]);
  });
  await page.exposeFunction('logDrive', (id, s) =>
    console.log(id, s.t, s.metres, s.fps, s.p99, s.err, s.tiles, s.air, s.impacts, s.notReady),
  );
  await page.goto(server.resolvedUrls.local[0] + '?traffic=off');
  await page.click('button[data-play=free]');
  await page.waitForFunction(() => window.__game?.state().carModelLoaded);
  const brake = { handbrake: true, brake: 0, throttle: 0, steer: 0 };
  const home = await page.evaluate((input) => {
    const g = window.__game;
    g.setInput(input);
    const s = g.state();
    return { x: s.x, z: s.z, heading: s.headingDeg, quality: s.quality, dpr: s.dpr };
  }, brake);
  report.home = home;
  // 在同一位置等待卸載完成後觀測資源。明確要求 GC 只發生於區間外。
  const park = async (returning) => {
    await page.evaluate(
      async ({ home, brake, returning }) => {
        const g = window.__game;
        g.monitorDrive(false);
        g.setInput(brake);
        g.setNight(false);
        if (returning) g.teleport(home.x, home.z, home.heading);
        for (let i = 0; i < 210; i++) await new Promise(requestAnimationFrame);
      },
      { home, brake, returning },
    );
    await page.requestGC();
    report.returns.push(
      await page.evaluate(() => {
        const g = window.__game,
          s = g.state();
        return {
          x: s.x,
          z: s.z,
          geometries: s.geometries,
          textures: s.textures,
          chunks: s.chunksLoaded,
          tiles: s.tilesLoaded,
          heapMiB: +(performance.memory.usedJSHeapSize / 1048576).toFixed(2),
          ready: g.driveArea().ready,
        };
      }),
    );
  };
  await park(false);
  for (const [ordinal, r] of routes.entries()) {
    let length = 0;
    const points = r.points.map(([x, z, offset], i) => {
      if (i) length += Math.hypot(x - r.points[i - 1][0], z - r.points[i - 1][1]);
      return { x, z, y: ground(x, z) + offset, d: length };
    });
    assert(points.every((p, i) => Number.isFinite(p.y) && (!i || points[i - 1].d < p.d)));
    const run = await page.evaluate(
      async ({ points, speed, id, night, brake }) => {
        const g = window.__game,
          frame = () => new Promise(requestAnimationFrame);
        const a = points[0],
          b = points[1],
          length = points.at(-1).d;
        g.setNight(night);
        g.setInput(brake);
        g.teleport(a.x, a.z, (Math.atan2(b.x - a.x, a.z - b.z) * 180) / Math.PI, a.y);
        for (let i = 0; i < 120; i++) await frame();
        if (!g.driveArea().ready) throw Error('起點未載入 ' + id);
        const windows = [],
          times = [],
          slowFrames = [],
          tiles = new Set(),
          cells = new Set(),
          roads = new Set();
        const clamp = (x) => Math.max(0, Math.min(1, x)),
          rnd = (n) => +n.toFixed(3);
        const distribution = (t) => {
          t.sort((a, b) => a - b);
          const q = (k) => rnd(t[Math.ceil(k * t.length) - 1]);
          return {
            frames: t.length,
            fps: rnd((t.length * 1000) / t.reduce((n, t) => n + t, 0)),
            p50: q(0.5),
            p95: q(0.95),
            p99: q(0.99),
            max: q(1),
            over34: t.filter((d) => d > 34).length,
            over50: t.filter((d) => d > 50).length,
          };
        };
        let prev = g.driveSample(),
          j = 0,
          distance = 0,
          err = 0,
          maxDrop = 0,
          maxStep = 0,
          notReady = 0,
          progress = 0;
        const right = prev.autoRight,
          initial = night;
        let samples = [],
          worst = null,
          checks = 0,
          stoppedAt = null,
          stop = '',
          switches = 0,
          stats;
        let start = await frame(),
          last = start,
          period = start;
        g.monitorDrive(true);
        for (;;) {
          const now = await frame(),
            dt = now - last,
            elapsed = (now - start) / 1000;
          last = now;
          times.push(dt);
          samples.push(dt);
          const s = g.driveSample();
          stats = s.stats;
          const step = Math.hypot(s.x - prev.x, s.z - prev.z);
          distance += step;
          maxStep = Math.max(maxStep, step);
          prev = s;
          let min = Infinity,
            expected = 0;
          for (let i = Math.max(0, j - 1); i < Math.min(j + 4, points.length - 1); i++) {
            const p = points[i],
              q = points[i + 1],
              dx = q.x - p.x,
              dz = q.z - p.z;
            const t = clamp(((s.x - p.x) * dx + (s.z - p.z) * dz) / (dx * dx + dz * dz));
            const e = Math.hypot(s.x - p.x - dx * t, s.z - p.z - dz * t);
            if (e < min) {
              min = e;
              j = i;
              progress = p.d + (q.d - p.d) * t;
              expected = p.y + (q.y - p.y) * t;
            }
          }
          if (min > err) {
            err = min;
            worst = { x: rnd(s.x), z: rnd(s.z), progress: rnd(progress) };
          }
          // 物理測試仍以 34 ms 計數，另外記下約兩次刷新以上的間隔以便定位。
          // perf 是整頁最慢的五幀，沒有相同幀號就留空，避免誤判原因。
          if (dt > 25) {
            const state = g.state();
            const sample = g.perf().find((p) => p.at === state.frames - 1 && Math.abs(p.ms - dt) < 0.1);
            slowFrames.push({
              t: rnd(elapsed),
              ms: rnd(dt),
              metres: rnd(progress),
              x: rnd(s.x),
              z: rnd(s.z),
              night,
              tiles: state.tilesLoaded,
              chunks: state.chunksLoaded,
              calls: state.drawCalls,
              heapMiB: rnd(performance.memory.usedJSHeapSize / 1048576),
              previousWork: sample?.prev ?? null,
            });
          }
          maxDrop = Math.max(maxDrop, expected - s.y);
          cells.add(Math.floor(s.x / 250) + ',' + Math.floor(s.z / 250));
          const ahead = progress + Math.max(5, s.speedKmh * 0.235);
          let k = j;
          while (k < points.length - 2 && points[k + 1].d < ahead) k++;
          const p = points[k],
            q = points[k + 1],
            u = (ahead - p.d) / (q.d - p.d);
          const angle =
            Math.atan2(p.x + (q.x - p.x) * u - s.x, s.z - p.z - (q.z - p.z) * u) - (s.headingDeg * Math.PI) / 180;
          g.setInput({
            throttle: clamp((speed - s.speedKmh) / 4),
            brake: clamp((s.speedKmh - speed - 1) / 6),
            steer: Math.max(-1, Math.min(1, 1.55 * Math.atan2(Math.sin(angle), Math.cos(angle)))),
            handbrake: false,
          });
          if (s.speedKmh > 5) stoppedAt = null;
          else stoppedAt ??= now;
          if (elapsed >= checks) {
            const area = g.driveArea();
            checks++;
            if (!area.ready) notReady++;
            for (const t of area.tiles) tiles.add(t);
            const label = g.state().roadName;
            if (label) roads.add(label);
          }
          if (elapsed >= 45 * (1 + switches)) {
            night = !night;
            g.setNight(night);
            switches++;
          }
          if (!Number.isFinite(s.x + s.z + s.y + s.speedKmh + progress)) stop = 'nonfinite';
          else if (stats.relocations || right !== s.autoRight) stop = 'reset';
          else if (min > 3 || maxDrop > 0.65 || step > 4) stop = 'off-route';
          else if (stoppedAt != null && now - stoppedAt > 5000) stop = 'stalled';
          else if (elapsed > (length / speed) * 5.4 + 15) stop = 'timeout';
          else if (progress >= length - 1) stop = 'complete';
          if (now - period >= 10000 || stop) {
            const state = g.state();
            const win = {
              t: rnd(elapsed),
              metres: rnd(progress),
              night,
              kmh: rnd(s.speedKmh),
              x: rnd(s.x),
              z: rnd(s.z),
              y: rnd(s.y),
              ...distribution(samples),
              err: rnd(err),
              calls: state.drawCalls,
              triangles: state.triangles,
              geometries: state.geometries,
              textures: state.textures,
              chunks: state.chunksLoaded,
              tiles: state.tilesLoaded,
              heapMiB: rnd(performance.memory.usedJSHeapSize / 1048576),
              air: stats.maxAirborne,
              impacts: stats.impacts,
              notReady,
            };
            windows.push(win);
            void window.logDrive(id, win);
            samples = [];
            period = now;
          }
          if (stop) break;
        }
        g.monitorDrive(false);
        g.setInput(brake);
        return {
          id,
          initialNight: initial,
          switches,
          stop,
          elapsed: rnd((last - start) / 1000),
          distance: rnd(distance),
          length: rnd(length),
          progress: rnd(progress),
          maxStep: rnd(maxStep),
          maxOffset: rnd(err),
          maxDrop: rnd(maxDrop),
          worst,
          stats,
          checks,
          notReady,
          cellCount: cells.size,
          distinctTiles: tiles.size,
          roads: [...roads],
          timing: distribution(times),
          slowFrames,
          windows,
        };
      },
      { points, speed: r.speed, id: r.id, night: ordinal % 2 === 1, brake },
    );
    report.runs.push(run);
    save();
    await park(true);
    save();
  }
  assert.deepEqual(report.errors, []);
  assert(report.returns.every((r) => r.ready));
  for (const r of report.runs) {
    assert.equal(r.stop, 'complete', r.id);
    assert.equal(r.slowFrames.filter((f) => f.ms > 34).length, r.timing.over34);
    assert.equal(r.notReady + r.stats.impacts + r.stats.relocations, 0, r.id);
    assert(r.stats.maxAirborne <= 12 && r.maxOffset < 1.5 && r.maxDrop <= 0.3 && r.timing.fps >= 58, r.id);
  }
} finally {
  save();
  await browser?.close();
  await server.close();
}
