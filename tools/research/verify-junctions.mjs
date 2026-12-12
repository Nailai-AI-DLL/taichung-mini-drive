// node tools/research/verify-junctions.mjs [9C 報告目錄]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const dir = process.argv[2] ?? 'docs/qa/taichung-9-2026-12-13/markings';
const read = (file) => JSON.parse(readFileSync(join(dir, file + '.json'), 'utf8'));
const hash = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const sum = (values) => Object.values(values).reduce((n, x) => n + x, 0);
const src = 'src/world/gen/approach-marks.json';
const plan = read('approaches'),
  results = read('mark-junctions'),
  summary = read('mark-summary').stats;
const spec = JSON.parse(readFileSync(src, 'utf8'));
for (const name of ['index', 'world', 'elevation'])
  assert.equal(hash('public/map/range-a/' + name + '.json'), plan.hashes[name]);
assert.equal(plan.hashes.output, hash(src));
assert.equal(plan.hashes.world, summary.sha256);
assert.equal(plan.builtAt, spec.builtAt);
assert.equal(plan.osmTimestamp, spec.osmTimestamp);
assert.equal(plan.arrows.symbols, spec.arrows.length);
assert.equal(plan.boxes.illustrative, spec.boxes.length);
assert.equal(plan.boxes.candidates, plan.boxes.illustrative + sum(plan.boxes.rejectedStops));
assert.equal(plan.arrows.matchedStops, plan.arrows.acceptedStops + sum(plan.arrows.rejectedStops));
const stats = results.stats;
assert.deepEqual(stats, summary.junctions);
assert(stats.arrows >= 48 && stats.boxes >= 300 && stats.noses >= 400);
assert.equal(stats.arrows, spec.arrows.length);
assert.equal(stats.boxes, spec.boxes.length);
assert.equal(stats.noses, results.noses.length);
assert.equal(stats.samples.symbol, stats.triangles * 4);
assert.equal(stats.samples.nose, stats.noses * 5);
assert(stats.crossChunk > 0 && stats.maxAreaErrorPct <= 0.5);
assert.deepEqual(stats.missing, []);
assert.deepEqual(stats.counts, {});
const keys = new Map(results.emitted.map((m) => [[m.osmId, m.x, m.z].join(), m]));
assert.equal(keys.size, stats.boxes + stats.arrows);
for (const [kind, rows] of [
  ['arrow', spec.arrows],
  ['box', spec.boxes],
])
  for (const [id, x, z, dx, dz, a, b] of rows) {
    const m = keys.get([id, x, z].join());
    assert.equal(m.kind, kind);
    assert(m.area > 0 && m.parts > 0 && m.triangles >= m.parts);
    assert(Math.hypot(dx - m.dx, dz - m.dz) < 0.00001);
    if (kind === 'arrow') assert.equal(m.mask, a);
    else assert.deepEqual([m.width, m.length], [a, b]);
  }
assert.equal(summary.render.stripsSeen, summary.counts.strips);
assert.equal(
  summary.render.missing.length +
    summary.crossingDistinctPairs +
    summary.yellow.samplesOver2cm +
    summary.spacing.over10MM +
    summary.gaps.pavedBlank +
    summary.backward.drawnReversals +
    summary.terrain.allRoadsBelow2cm,
  0,
);
assert(Object.values(summary.coverage).every((c) => !c.offAsphaltM));
const before = read('before/capture'),
  after = read('after/capture');
assert.equal(before.errors.length + after.errors.length, 0);
const views = read('views');
assert.equal(after.results.length, views.length);
assert.deepEqual(
  before.results.map(({ name, view, night }) => ({ name, view, night })),
  after.results.map(({ name, view, night }) => ({ name, view, night })),
);
for (const [i, [name]] of views.entries()) {
  assert.equal(name, after.results[i].name);
  const files = ['before', 'after'].map((stage) => hash(join(dir, stage, name + '.jpg')));
  assert.notEqual(files[0], files[1], name);
}
console.log('9C', stats, views.length, 'paired views');
