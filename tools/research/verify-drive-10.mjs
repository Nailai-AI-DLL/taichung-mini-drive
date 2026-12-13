// node tools/research/verify-drive-10.mjs
// 用鎖定的地圖和現有原始測試記錄，重建離線頁面的索引、區間、時間圖與成對效能統計，比對交付內容。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const qa = 'docs/qa/taichung-10-2026-12-13';
const dir = join(qa, 'final');
const file = (path) => readFileSync(path);
const json = (folder, name) => JSON.parse(file(join(folder, name + '.json')));
const read = (name) => json(dir, name);
const sha = (path) => createHash('sha256').update(file(path)).digest('hex');
const run = (name, ...args) =>
  execFileSync(process.execPath, ['tools/research/' + name + '.mjs', ...args], { stdio: 'inherit' });
for (const name of ['drive', 'drive-repeat']) run('verify-drive-9', dir, '--repeat', name);
const main = read('drive');
const second = read('drive-repeat');
assert.equal(main.browser, second.browser);
assert.equal(main.routesHash, sha('docs/qa/taichung-9-2026-12-13/final/routes.json'));
assert.deepEqual(
  main.runs.map((r) => r.timing.over34),
  [1, 0, 0],
);
assert.deepEqual(
  second.runs.map((r) => r.timing.over34),
  [0, 0, 0],
);
const stream = read('stream');
assert(stream.landLoads > 0 && stream.landLoads <= stream.chunkLoads);
assert.equal(stream.changedBatches, stream.applied + stream.unloaded);
const joined = read('stream-joins');
assert.equal(joined.source, sha(join(dir, 'drive-repeat.json')));
assert.equal(joined.cellSize, 250);
assert.deepEqual(
  joined.records.map((r) => r.swaps),
  [7, 4, 1],
);
assert.deepEqual(
  joined.records.map((r) => r.samples),
  [3980, 4030, 4240],
);
const events = joined.records.flatMap((r) => r.slow);
assert.deepEqual(
  events.map((f) => f.nearby.map((n) => n.cells)),
  [[['4,-1', '3,-1']], [['12,-3', '11,-3']]],
);
for (const f of events) assert(f.chunks === 2 && f.nearby[0].distance < 0.6);

// 用真實的標線批次回復 10D，包含索引順序。兩種路邊機車設定都要只差一處島頭。
for (const model of ['land-census', 'land-scooters']) {
  const now = read(model);
  const before = json(qa, 'land/after/' + model);
  assert.equal(now.tiles, 134);
  assert.equal(now.chunks, 1719);
  assert.equal(now.hashes.index, main.indexHash);
  assert.notEqual(now.hashes.marks, before.hashes.marks);
  now.hashes.marks = now.hashes.withoutNose;
  delete now.hashes.withoutNose;
  assert.deepEqual(now, before);
}
const original = json(qa, 'sections/mark-junctions');
const altered = read('mark-before');
const restored = read('mark-junctions');
const sorted = (rows) => rows.map((row) => JSON.stringify(row)).sort();
const nose = { x: 5037.944, z: -3799.712, heading: 21.438, width: 2.42 };
assert.deepEqual(restored.stats, original.stats);
assert.equal(restored.stats.noses, 427);
assert.equal(restored.stats.samples.nose, 2135);
assert.deepEqual(sorted(restored.noses), sorted(original.noses));
assert.deepEqual(sorted(restored.noses), sorted([...altered.noses, nose]));
for (const other of [original, altered]) assert.deepEqual(sorted(restored.emitted), sorted(other.emitted));
const stats = read('mark-summary').stats;
const baseline = json(qa, 'ramps/mark-summary').stats;
assert.deepEqual(baseline.junctions, altered.stats);
assert.deepEqual(stats.junctions, restored.stats);
baseline.junctions.noses++;
baseline.junctions.samples.nose += 5;
baseline.render.markTriangles += 22;
assert.deepEqual(stats, baseline);
const photos = read('median/after/capture');
const start = read('median/before/capture');
assert.deepEqual(photos.errors, []);
assert.equal(photos.results.length, 4);
assert.deepEqual(
  photos.results.map((q) => q.name),
  read('median/views').map((row) => row[0]),
);
for (const view of start.results) view.triangles += 22;
assert.deepEqual(photos, start);

// 啟用 37 個匝道路段後，核對路網可選出口及同寬直行。號誌測試只有 CPU 量測允許浮動。
const lanes = read('traffic-lanes');
const prior = json(qa, 'sections/traffic-lanes');
prior.stat.ways += 37;
prior.stat.nodes += 2;
prior.stat.straightAvailable++;
assert.deepEqual(lanes, prior);
assert.equal(lanes.indexSha256, main.indexHash);
for (const name of ['miss', 'jumps', 'uturn', 'splitMiss']) assert.equal(lanes.stat[name], 0);
for (const [count, stops, released, remaining] of [
  [15, 89, 83, 6],
  [30, 179, 166, 13],
  [45, 274, 246, 28],
]) {
  const id = 'signal-' + count;
  const current = read(id);
  const previous = json(qa, 'sections/' + id);
  for (const trial of [current, previous]) {
    for (const row of trial.runs) {
      assert(row.median >= 0 && row.p95 >= row.median);
      delete row.median;
      delete row.p95;
    }
  }
  assert.deepEqual(current, previous);
  assert.equal(current.summary.cars, count);
  assert.equal(current.summary.conflicts, 0);
  assert.equal(current.runs.length, 6);
  assert.equal(current.runs.filter((r) => r.withSignals).length, 3);
  const total = (key) => current.runs.reduce((v, r) => v + r[key], 0);
  assert.deepEqual(['stops', 'released', 'remaining'].map(total), [stops, released, remaining]);
  for (const k of ['red', 'lostWaiting', 'overlapSteps', 'overlapPairs']) assert.equal(total(k), 0);
}
const cases = json(qa, 'remaining-summary');
assert.deepEqual(
  cases.counts.map((c) => c.n),
  [531, 196, 226, 127],
);
assert.equal(cases.commonSides, 30);
assert.equal(cases.independentSections, 697);
assert.equal(cases.transects, cases.independentSections);
assert.equal(cases.matchedSections, 153);
assert.equal(cases.matchedRoads, 124);
assert.deepEqual(cases.matchedAndMasked, [3061, 8128, 12068, 130045]);
assert.equal(cases.hashes['public/map/range-a/index.json'], main.indexHash);
assert.equal(cases.builtAt, stream.builtAt);
// 先前的腳本只看連續幀載入量穩定。保留零圖磚卻被判成通過的原始測試作為重跑依據。
const unverified = read('section-drive-initial');
assert.deepEqual(
  unverified.results.filter((r) => r.tiles === 0).map((r) => r.id),
  ['1369175970-61347-26506'],
);
const roads = read('section-drive');
assert.deepEqual(
  roads.results.map((r) => r.id),
  unverified.results.map((r) => r.id),
);
const sections = json(qa, 'sections/routes');
assert.deepEqual(roads.errors, []);
assert.equal(roads.results.length, 189);
assert.deepEqual(
  roads.results.map((r) => r.id),
  sections.map((r) => r.id),
);
for (const r of roads.results) {
  assert(r.passed && r.progress >= 12 && r.maxDrift < 0.85 && r.maxStep < 2 && r.autoRight === 0 && r.tiles > 0, r.id);
  assert(r.areaChecked && r.notReady === 0 && r.stats.steps > 0, r.id);
  assert(r.stats.impacts === 0 && r.stats.relocations === 0 && r.stats.maxAirborne <= 12, r.id);
}
const temp = mkdtempSync(join(tmpdir(), 'verify-drive-10-'));
try {
  const check = (name, path) => assert.equal(sha(join(temp, name)), sha(path), name);
  run('compare-10', join(temp, 'catalog.js'));
  run('remaining-10', temp);
  for (const name of ['catalog.js', 'remaining.js', 'remaining-summary.json']) check(name, join(qa, name));
  run('scale-view', join(qa, 'sections'), join(temp, 'scale-view.html'), '9A');
  check('scale-view.html', join(qa, 'sections/scale-view.html'));
  execFileSync(
    process.execPath,
    ['--import', 'tsx', 'tools/research/stream-joins.mjs', dir, join(temp, 'stream-joins.json')],
    { stdio: 'inherit' },
  );
  check('stream-joins.json', join(dir, 'stream-joins.json'));
  run('drive-view', dir, join(temp, 'drive-view.html'), '10E');
  check('drive-view.html', join(dir, 'drive-view.html'));
  run('render-summary-10', join(dir, 'render-pairs.json'), join(temp, 'render-summary.json'));
  check('render-summary.json', join(dir, 'render-summary.json'));
  run('drive-replay', dir, join(temp, 'routes.json'));
  const routes = json(temp, 'routes');
  for (const replay of [read('replay-before'), read('replay')]) {
    assert.deepEqual(replay.errors, []);
    assert.equal(replay.routesHash, sha(join(temp, 'routes.json')));
    assert.equal(replay.indexHash, main.indexHash);
    assert.equal(replay.browser, main.browser);
    assert.equal(replay.traffic, false);
    assert.equal(replay.home.quality, 'balanced');
    assert.deepEqual(replay.viewport, main.viewport);
    assert(replay.returns.length === routes.length + 1 && replay.returns.every((r) => r.ready));
    assert.deepEqual(
      replay.runs.map((r) => r.id),
      routes.map((r) => r.id),
    );
    for (const [i, r] of replay.runs.entries()) {
      const { from, to, start, end } = routes[i].source;
      assert.equal(r.stop, 'complete');
      assert.equal(r.initialNight, i % 2 === 1);
      assert.equal(r.switches, 0);
      assert(Math.abs(r.length - (to - from)) < 0.002 && r.progress >= r.length - 1.001 && from <= start && to >= end);
      assert.equal(r.notReady + r.stats.impacts + r.stats.relocations, 0);
      assert.equal(r.timing.over34, 0);
      assert(r.stats.maxAirborne <= 12 && r.maxOffset < 1.5 && r.maxDrop <= 0.3 && r.timing.fps >= 58);
    }
  }
  const replay = read('replay');
  assert.equal(replay.build, second.build);
  assert.match(second.build, /^[0-9a-f]{64}$/);
  run('render-summary-10', join(dir, 'median-pairs.json'), join(temp, 'median-summary.json'), '--median');
  check('median-summary.json', join(dir, 'median-summary.json'));
  for (const r of [...replay.runs, ...second.runs]) {
    assert.equal(r.slowFrames.filter((f) => f.ms > 34).length, r.timing.over34);
    for (const f of r.slowFrames)
      assert(f.ms >= 25 && f.ms <= r.timing.max && f.t <= r.elapsed && f.metres <= r.length);
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}

// 高速穿越第一次有兩個尖峰。保留原始失敗，兩次重新測量沿用同一門檻。
const gameBefore = read('game-before');
const initial = read('game-initial');
assert(gameBefore.pass && !initial.pass);
assert.equal(initial.stream.stallThresholdMs, 34);
assert.equal(initial.stream.over33ms, 2);
assert.equal(Object.values(initial.checks).filter((c) => !c.pass).length, 1);
for (const id of ['game-repeat', 'game']) {
  const trial = read(id);
  assert(trial.pass && Object.values(trial.checks).every((c) => c.pass));
  assert.equal(trial.seconds, 60);
  assert.equal(trial.dpr, 1);
  assert.equal(trial.viewport, initial.viewport);
  assert.equal(trial.gpu, initial.gpu);
  assert.deepEqual(Object.keys(trial.checks), Object.keys(initial.checks));
  assert.deepEqual(trial.errors, []);
  const { stream } = trial;
  assert.equal(stream.distanceM, 1440);
  assert.equal(stream.stallThresholdMs, 34);
  assert.equal(stream.over33ms, 0);
  assert(stream.maxTeleportMs >= 0 && Number.isFinite(stream.z));
  assert.equal(stream.slowFrames.filter((f) => f.ms > 34).length, stream.over33ms);
  for (const frame of stream.slowFrames) {
    assert(frame.ms > 25 && frame.ms <= stream.worstFrameMs);
    assert(frame.previousTeleportMs === null || frame.previousTeleportMs <= stream.maxTeleportMs);
    assert(frame.previousX >= -3200 && frame.previousX <= -1760);
    assert(frame.t > 0 && frame.t < 21);
  }
}
const gpu = read('render-summary');
assert.equal(gpu.samples, 4608);
const paired = read('median-summary');
assert.equal(paired.samples, 6144);
assert.equal(paired.chrome, main.browser);
assert.equal(paired.builds.before, gpu.builds.after);
assert.equal(paired.builds.after, second.build);
assert.equal(paired.index, main.indexHash);
assert.equal(gpu.chrome, main.browser);
assert.equal(gpu.index, main.indexHash);
assert.equal(read('boot').chrome, main.browser);
const budget = read('budget');
assert.deepEqual(budget.errors, []);
assert.equal(budget.chrome, main.browser);
assert.equal(budget.dpr, 1);
const previousBudget = read('render-pairs').runs.find((r) => r.key === 'after');
assert.equal(budget.views.length, 12);
for (const [i, v] of budget.views.entries()) {
  for (const field of ['name', 'night', 'calls', 'tri', 'tiles', 'chunks'])
    assert.equal(v[field], previousBudget.views[i][field], v.name + ' ' + field);
}
const probe = read('map-baseline');
assert(Math.abs(probe.cameraDelta - 3.2) < 0.2 && probe.elevation > 300 && probe.boundaryZ < -3998);
const fallback = read('fallback');
assert.equal(
  fallback.version,
  file('map-data.lock')
    .toString()
    .match(/^id=(.*)$/m)[1],
);
assert.equal(fallback.base, '/taichung-mini-drive/');
assert.equal(fallback.chrome, main.browser);
assert.deepEqual(fallback.errors, []);
assert.deepEqual(
  fallback.runs.map((r) => r.fallback),
  [false, true],
);
assert.equal(fallback.comparisons.length, 9);
assert(fallback.comparisons.some((c) => c.extraCalls > 0));
for (const [i, c] of fallback.comparisons.entries()) {
  const [a, b] = fallback.runs.map((r) => r.samples[i]);
  assert.equal(c.pixels, 1280 * 720);
  assert(c.over12 < c.pixels * 0.01 && c.meanMaxChannel < 1 && c.redRange > 50);
  assert.equal(c.extraCalls, b.calls - a.calls);
  assert.equal(c.id, a.id);
  for (const k of ['id', 'night', 'quality', 'chunks', 'tiles', 'triangles']) assert.equal(a[k], b[k]);
}
for (const run of fallback.runs) {
  assert(run.tileFiles > 6 && run.mapFiles > run.tileFiles);
  assert.equal(run.samples.length, 9);
  assert.equal(new Set(run.samples.map((m) => m.id)).size, 9);
  for (const q of ['low', 'balanced', 'high']) assert.equal(run.samples.filter((m) => m.quality === q).length, 3);
}
const review = read('review');
assert.equal(review.chrome, main.browser);
assert.equal(review.offline, true);
assert.deepEqual(
  review.checks.map((c) => c.width),
  [1440, 390],
);
for (const c of review.checks) {
  assert.deepEqual(c.errors, []);
  assert.equal(c.images, 158);
  assert.equal(c.night, 5);
  assert.deepEqual(
    c.peaks,
    [main, second].map((data) => data.runs.map((r) => r.timing.max)),
  );
  assert.deepEqual(
    c.categories,
    cases.counts.map((s) => s.n),
  );
  assert.deepEqual(c.paired, [cases.commonSections, cases.commonSides]);
  assert.deepEqual(c.joint, cases.matchedAndMasked);
  assert(c.fullMapAfterResize && c.middleStation === 8128);
  assert.equal(c.shared, 11);
  assert.deepEqual(c.stations, [1376, 100158]);
  assert.deepEqual(
    c.routes,
    main.runs.map((r) => r.id),
  );
}
console.log({
  landLoads: stream.landLoads,
  shortDrives: roads.results.length,
  peakOffset: Math.max(...roads.results.map((r) => r.maxDrift)),
  browser: main.browser,
  images: review.checks[0].images,
  gpuSamples: { land: gpu.samples, median: paired.samples },
  streamCandidates: events.length,
  peakMs: Math.max(...second.runs.map((r) => r.timing.max)),
  fallback: fallback.comparisons.length,
});
