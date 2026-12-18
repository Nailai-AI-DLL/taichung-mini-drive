// 台 74 連續行駛。只在開頭定位一次，以油門、煞車與方向盤跟隨同一條實際道路。
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const seconds = Number(process.argv[2] ?? 300);
const speed = Number(process.env.ROUTE_KMH ?? 51);
assert(speed >= 15 && speed <= 51 && seconds > 0);
const index = JSON.parse(readFileSync('public/map/range-a/index.json', 'utf8'));
const pts = index.roads.find(r => r.osmId === 1040814122).pts;
const points = [];
let length = 0;
for (let i = 0; i < pts.length; i += 2) {
  if (i) length += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]) / 10;
  points.push({ x: pts[i] / 10, z: pts[i + 1] / 10, length });
}
const startM = Number(process.env.ROUTE_START_M ?? 0);
const initial = points.findIndex((p,i) => i >= 5 && p.length >= points[5].length + startM);
assert(initial >= 5 && startM >= 0 && startM < length && points[initial].length + seconds*speed/3.6 < length, 'route too short');
const server = await preview({ build: { outDir: process.argv[3] ?? 'dist' }, preview: { host: '127.0.0.1', port: 0, strictPort: true }, logLevel: 'error' });
let browser;
try {
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.exposeFunction('reportLap', data => console.log(JSON.stringify(data)));
  await page.goto(server.resolvedUrls.local[0] + '?traffic=off');
  await page.click('button[data-play="free"]');
  const result = await page.evaluate(async ({points, seconds, night, initial, speed}) => {
    const g = window.__game, frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    let j = initial;
    const a = points[j], b = points[j + 1];
    g.teleport(a.x, a.z, Math.atan2(b.x - a.x, a.z - b.z) * 180 / Math.PI);
    for (let f = 0; f < 100; f++) await frame();
    const windows = [], raw = [], spikes = [];
    const tasks = [];
    const taskTiming = PerformanceObserver.supportedEntryTypes.includes('longtask');
    const observer = new PerformanceObserver(list => {
      for (const e of list.getEntries()) tasks.push({start: e.startTime, duration: e.duration});
    });
    if (taskTiming) observer.observe({type:'longtask'});
    let programs = g.programCount?.();
    let lastState = g.state();
    let last = await frame(), start = last, interval = start, samples = [], maxOffset = 0;
    let previous = a, travelled = 0, maxStep = 0;
    const clamp = n => Math.min(1, Math.max(0, n));
    g.setNight(night);
    while (last - start < seconds * 1000) {
      const now = await frame(), s = g.state(), dt = now - last;
      if (dt > 33) {
        const work = g.frameWork?.() ?? g.perf().find(f => f.at === s.frames - 1)?.prev;
        spikes.push({ t: now - start, dt, x: s.x, z: s.z, frame: s.frames,
          chunks: [lastState.chunksLoaded, s.chunksLoaded], tiles: [lastState.tilesLoaded, s.tilesLoaded],
          work: work ?? null, programs: [programs, g.programCount?.()] });
      }
      programs = g.programCount?.();
      lastState = s;
      samples.push(dt);
      raw.push(dt);
      last = now;
      const distance = p => Math.hypot(s.x - p.x, s.z - p.z);
      const step = distance(previous);
      maxStep = Math.max(maxStep, step);
      travelled += step;
      previous = s;
      while (j < points.length - 2 && distance(points[j + 1]) < distance(points[j])) j++;
      let k = j + 1;
      while (k < points.length - 1 && distance(points[k]) < 16) k++;
      const aim = points[k];
      const delta = Math.atan2(aim.x - s.x, s.z - aim.z) - s.headingDeg * Math.PI / 180;
      const angle = Math.atan2(Math.sin(delta), Math.cos(delta));
      // 量車輛到折線的垂距，沿路頂點間距會超過 16 m。
      const segmentDistance = (u, v) => {
        const dx = v.x - u.x, dz = v.z - u.z;
        const t = clamp(((s.x - u.x) * dx + (s.z - u.z) * dz) / (dx * dx + dz * dz || 1));
        return distance({ x: u.x + dx * t, z: u.z + dz * t });
      };
      const offset = Math.min(segmentDistance(points[j - 1], points[j]), segmentDistance(points[j], points[j + 1]));
      maxOffset = Math.max(maxOffset, offset);
      g.setInput({ throttle: clamp((speed - s.speedKmh) / 6), brake: clamp((s.speedKmh - speed - 2) / 10),
        steer: Math.min(1, Math.max(-1, 1.3 * angle)), handbrake: false });
      if (now - interval >= 10000 || now - start >= seconds * 1000) {
        samples.sort((a, b) => a - b);
        const w = { t: Math.round((now - start) / 1000), metres: Math.round(travelled), kmh: +s.speedKmh.toFixed(2),
          fps: +(1000 * samples.length / (now - interval)).toFixed(2), p95: +samples[Math.floor(samples.length * 0.95)].toFixed(2),
          max: samples.at(-1), over33: samples.filter(t => t > 33).length, calls: s.drawCalls, triangles: s.triangles,
          geometries: s.geometries, textures: s.textures, chunks: s.chunksLoaded, tiles: s.tilesLoaded, x: s.x, z: s.z, y: s.y };
        windows.push(w);
        void window.reportLap(w);
        samples = [];
        interval = now;
        if (windows.length % 5 === 0) g.setNight(night !== (windows.length % 10 === 5));
      }
    }
    await frame();
    for (const e of observer.takeRecords()) tasks.push({start:e.startTime,duration:e.duration});
    observer.disconnect();
    for (const task of tasks) task.start -= start;
    for (const spike of spikes) {
      spike.taskOverlap = taskTiming ? tasks.filter(e => e.start < spike.t && e.start+e.duration > spike.t-spike.dt).length : null;
    }
    return { raw, spikes, night, tasks, taskTiming, speed, initial, seconds: (last - start) / 1000, windows, travelled, maxStep, maxOffset, autoRight: g.state().autoRight };
  }, { points, seconds, initial, speed, night: process.env.NIGHT === '1' });
  mkdirSync('tests/e2e/out', { recursive: true });
  writeFileSync('tests/e2e/out/route.json', JSON.stringify({ ...result, errors }));
  assert.deepEqual(errors, []);
  assert.ok(result.travelled > seconds * 10 * speed / 51 && result.maxStep < 4 && result.maxOffset < 8 && result.autoRight === 0,
    JSON.stringify([result.travelled, result.maxStep, result.maxOffset, result.autoRight]));
} finally {
  await browser?.close();
  await server.close();
}
