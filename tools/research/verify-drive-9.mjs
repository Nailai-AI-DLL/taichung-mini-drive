// node tools/research/verify-drive-9.mjs [報告目錄] [--repeat] [drive|drive-repeat]
// 驗證存檔的完整性與評估門檻。重新跑即時駕駛、串流與啟動測試的指令見 9E 報告。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2] ?? 'docs/qa/taichung-9-2026-12-13/final';
const read = (name) => JSON.parse(readFileSync(join(dir, name + '.json')));
const hash = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const ids = ['wenxin', 'chongde', 't74'];
const sum = (items, field) => items.reduce((n, r) => n + r[field], 0);
const routes = read('routes'),
  scans = read('route-scans'),
  drive = read(process.argv[4] ?? 'drive');
const index = 'public/map/range-a/index.json';
assert.equal(drive.indexHash, hash(index));
assert.equal(drive.routesHash, hash(join(dir, 'routes.json')));
assert.deepEqual(drive.viewport, { width: 1920, height: 1080 });
assert.equal(drive.home.dpr, 1);
assert.equal(drive.home.quality, 'balanced');
assert.equal(drive.traffic, false);
assert.deepEqual(drive.errors, []);
for (const list of [routes, scans, drive.runs])
  assert.deepEqual(
    list.map((r) => r.id),
    ids,
  );
assert.equal(drive.returns.length, ids.length + 1);
for (const r of drive.returns) {
  assert(r.ready && r.heapMiB > 0 && r.chunks > 0 && r.tiles > 0);
  assert(Math.hypot(r.x - drive.home.x, r.z - drive.home.z) < 1);
}
for (const [i, route] of routes.entries()) {
  const scan = scans[i],
    r = drive.runs[i],
    w = r.windows;
  assert.equal(route.speed, 50);
  assert.deepEqual(scan.start, route.points[0]);
  assert.deepEqual(scan.end, route.points.at(-1));
  const d = route.points.reduce((n, [x, z], i, p) => (i ? n + Math.hypot(x - p[i - 1][0], z - p[i - 1][1]) : 0), 0);
  assert.equal(+d.toFixed(3), scan.meters);
  assert.equal(r.length, scan.meters);
  assert(d >= 3000 && scan.minMargin > 0.5 && scan.maxTurn < 5 && scan.gradePercent < 5);
  assert.deepEqual(
    scan.scans.map((s) => s.offset),
    [0, -0.5, 0.5],
  );
  for (const s of scan.scans)
    assert(s.missing === 0 && s.blocked === 0 && s.samples >= d && s.maxDelta < 0.1, route.name);
  assert.equal(r.stop, 'complete', route.name);
  assert(r.progress >= r.length - 1.001 && Math.abs(r.distance - d) < 5 && r.maxStep < 4);
  assert(r.maxOffset < 1.5 && r.maxDrop <= 0.3 && r.stats.maxAirborne <= 12);
  assert.equal(r.stats.impacts + r.stats.relocations + r.notReady, 0);
  assert(r.checks >= Math.floor(r.elapsed) && r.stats.steps >= 58 * r.elapsed);
  assert.equal(r.switches, Math.floor(r.elapsed / 45));
  assert.equal(r.initialNight, i % 2 === 1);
  assert(w.some((s) => s.night) && w.some((s) => !s.night));
  assert.equal(w.at(-1).metres, r.progress);
  assert.equal(w.at(-1).t, r.elapsed);
  assert.equal(w.at(-1).err, r.maxOffset);
  for (const key of ['frames', 'over34', 'over50']) assert.equal(sum(w, key), r.timing[key]);
  assert.equal(Math.max(...w.map((v) => v.max)), r.timing.max);
  assert(r.timing.fps >= 58 && Math.abs(r.timing.fps - r.timing.frames / r.elapsed) < 0.002);
  for (const [j, p] of w.entries()) {
    assert(p.t > (w[j - 1]?.t ?? 0) && p.metres > (w[j - 1]?.metres ?? 0));
    assert(p.p50 <= p.p95 && p.p95 <= p.p99 && p.p99 <= p.max && p.frames > 0);
    assert(p.tiles > 0 && p.chunks > 0 && p.geometries > 0 && p.textures > 0 && p.heapMiB > 0);
    assert.equal(p.impacts + p.notReady, 0);
  }
}

// 9E 比較修正地圖邊界前後，後續版本則用同一份新資料從空白程序執行兩遍。
const repeat = process.argv[3] === '--repeat';
const before = read(repeat ? 'stream-replay' : 'stream-before'),
  stream = read('stream');
if (repeat) assert.deepEqual(stream, before);
assert.equal(stream.builtAt, JSON.parse(readFileSync(index)).meta.builtAt);
assert.equal(stream.sha256, before.sha256);
assert.equal(stream.tiles, 134);
assert.equal(stream.revisitedMeshes, stream.tiles);
assert.equal(stream.revisitedPayloads, stream.tiles);
assert.equal(stream.fetches, stream.unloaded);
assert.equal(stream.applied + stream.initialTiles, stream.unloaded);
assert.equal(stream.chunkLoads, stream.furnished);
assert.equal(stream.chunkUnloads, stream.furnished);
assert.equal(stream.passes.length, 2);
assert.equal(before.passes.length, 2);
for (const [i, p] of stream.passes.entries()) {
  if (!repeat) assert.equal(before.passes[i].outsideMap, 46);
  assert.equal(p.stops, stream.tiles);
  assert.equal(p.extraEmptyKeys + p.tiles + p.chunks + p.liveAfterGC, 0);
  assert.equal(p.retainedBaseKeys, stream.terrainAndBaseKeys);
  assert(p.weakSamples > 0);
}
const fault = stream.failureCases;
assert(fault.recovered && fault.staleReplyDiscarded && fault.http404Unavailable);
assert.equal(fault.http503RetryMs, 2000);
assert.equal(fault.wrongCoordinatesRetryMs, 4000);

const revisit = read('revisit');
assert.deepEqual(revisit.errors, []);
assert.equal(revisit.routesHash, drive.routesHash);
assert.deepEqual(
  revisit.stops.map((p) => p.id),
  [...ids, 'home'],
);
assert.equal(revisit.visits.length, 5 * revisit.stops.length);
for (const stop of revisit.stops) {
  const laps = revisit.visits.filter((v) => v.id === stop.id);
  assert.deepEqual(
    laps.map((v) => v.pass),
    [1, 2, 3, 4, 5],
  );
  for (const v of laps) {
    assert(v.ready && Math.hypot(v.x - stop.x, v.z - stop.z) < 1 && v.heapMiB > 0);
    if (stop.y !== undefined) assert(Math.abs(v.y - stop.y) < 1);
    if (v.pass > 2)
      for (const key of ['tiles', 'chunks', 'textures', 'geometries']) assert.deepEqual(v[key], laps[1][key]);
  }
}

const boot = read('boot'),
  game = read('game');
assert.deepEqual(boot.errors, []);
assert.equal(boot.results.length, 12);
assert.equal(new Set(boot.results.map((r) => r.bytes)).size, 1);
assert(
  boot.results.every(
    (r) =>
      r.tiles === 6 && r.bytes > 0 && r.quality === 'balanced' && r.menu > 0 && r.first >= r.menu && r.first < 10000,
  ),
);
for (let k = 1; k <= 6; k++)
  assert.deepEqual(
    boot.results.filter((r) => r.pair === k).map((r) => r.key),
    k % 2 ? ['before', 'after'] : ['after', 'before'],
  );
for (const key of ['before', 'after']) {
  const group = boot.results.filter((r) => r.key === key);
  for (const col of ['menu', 'first', 'car']) {
    const values = group.map((r) => r[col]).sort((a, b) => a - b);
    assert.equal(boot.medianMs[key][col], +((values[2] + values[3]) / 2).toFixed(2));
  }
}
assert(game.pass && game.seconds >= 60 && game.summary.avgFps >= 58 && game.stream.over33ms === 0);
assert.equal(game.stream.stallThresholdMs, 34);
assert(game.stream.worstFrameMs <= game.stream.stallThresholdMs);
assert.deepEqual(game.errors, []);
const checks = Object.values(game.checks);
assert(checks.length >= 20 && checks.every((c) => c.pass));

const elapsed = sum(drive.runs, 'elapsed'),
  timings = drive.runs.map((r) => r.timing);
console.log({
  probes: sum(
    scans.flatMap((s) => s.scans),
    'samples',
  ),
  seconds: +elapsed.toFixed(3),
  metres: +sum(drive.runs, 'distance').toFixed(3),
  frames: sum(timings, 'frames'),
  fps: +(sum(timings, 'frames') / elapsed).toFixed(3),
  over34: sum(timings, 'over34'),
  steps: sum(
    drive.runs.map((r) => r.stats),
    'steps',
  ),
  areaChecks: sum(drive.runs, 'checks'),
  switches: sum(drive.runs, 'switches'),
  streamStops: sum(stream.passes, 'stops'),
  revisits: revisit.visits.length,
  firstMs: [boot.medianMs.before.first, boot.medianMs.after.first],
  gameChecks: checks.length,
});
