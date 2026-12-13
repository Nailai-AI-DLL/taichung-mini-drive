// node tools/research/render-summary-10.mjs <render-pairs.json> <render-summary.json> [--median]
// 每輪的 P50、P95 來自 render-budget.mjs。先在同一輪內作差，另列各組中位數與最差 P95，保留變異。
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const [input, output] = process.argv.slice(2);
const medianCheck = process.argv.includes('--median');
assert(input && output);
const { index, builds, runs } = JSON.parse(readFileSync(input));
assert.equal(index, createHash('sha256').update(readFileSync('public/map/range-a/index.json')).digest('hex'));
assert.notEqual(builds.before, builds.after);
const sum = (arr) => arr.reduce((a, b) => a + b, 0);
const median = (values) => {
  const a = [...values].sort((a, b) => a - b);
  assert.equal(a.length, 4);
  return +(0.5 * (a[1] + a[2])).toFixed(3);
};
const same = (values) => {
  assert.equal(new Set(values).size, 1);
  return values[0];
};
const renderer = same(runs.flatMap((r) => r.boot.map((b) => b.renderer)));
assert.equal(runs.length, 8);
const names = runs[0].views.map((v) => v.name);
assert.equal(names.length, medianCheck ? 16 : 12);
assert.equal(new Set(names).size, names.length);
if (medianCheck) assert.deepEqual(names.slice(12), ['median-day', 'median-night', 'median-close', 'median-over']);
for (let i = 0; i < runs.length; i++) {
  const r = runs[i];
  assert.equal(r.key, ['before', 'after', 'after', 'before'][i % 4]);
  assert.equal(r.pair, Math.floor(i / 2) + 1);
  assert.deepEqual(
    r.views.map((v) => v.name),
    names,
  );
  assert.deepEqual(r.errors, []);
  assert.equal(r.dpr, 1);
  assert(r.boot.length && r.boot.every((b) => b.tiles === 6 && b.bytes === runs[0].boot[0].bytes));
  for (const v of r.views) {
    assert(!v.disjoint && v.samples === 48 && v.calls > 0 && v.tri > 0);
    for (const q of [v.gpu, v.frame]) assert(q && q.length === 3 && q[0] > 0 && q[1] >= q[0] && q[2] >= q[1]);
  }
}
const views = names.map((name, i) => {
  const rows = runs.map((r) => r.views[i]);
  const group = (key) => runs.filter((r) => r.key === key).map((r) => r.views[i]);
  const before = group('before'),
    after = group('after');
  const summarise = (items) => ({
    calls: same(items.map((r) => r.calls)),
    triangles: same(items.map((r) => r.tri)),
    medianGpuP50: median(items.map((r) => r.gpu[1])),
    medianGpuP95: median(items.map((r) => r.gpu[2])),
    worstGpuP95: Math.max(...items.map((r) => r.gpu[2])),
    worstFrameP95: Math.max(...items.map((r) => r.frame[2])),
  });
  const a = summarise(before),
    b = summarise(after);
  if (medianCheck) {
    assert.equal(b.calls, a.calls, name);
    assert.equal(b.triangles, a.triangles + (name.startsWith('median-') ? 22 : 0), name);
  } else assert.equal(b.calls, a.calls + 1, name);
  const deltas = after.map((v, j) => +(v.gpu[1] - before[j].gpu[1]).toFixed(3));
  return {
    name,
    night: same(rows.map((v) => v.night)),
    tiles: same(rows.map((v) => v.tiles)),
    chunks: same(rows.map((v) => v.chunks)),
    before: a,
    after: b,
    pairedGpuP50Changes: deltas,
    medianPairedChange: median(deltas),
  };
});
const summary = {
  index,
  builds,
  chrome: same(runs.map((r) => r.chrome)),
  renderer,
  units: 'ms',
  samples: sum(runs.flatMap((r) => r.views.map((v) => v.samples))),
  views,
};
writeFileSync(output, JSON.stringify(summary, null, 2) + '\n');
for (const v of views)
  console.log(
    v.name,
    v.before.medianGpuP50,
    v.after.medianGpuP50,
    v.medianPairedChange,
    v.after.medianGpuP95,
    v.after.worstGpuP95,
    v.after.worstFrameP95,
  );
