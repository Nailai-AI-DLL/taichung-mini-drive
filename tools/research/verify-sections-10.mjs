// node tools/research/verify-sections-10.mjs [10A 輸出目錄]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { verifySectionRelease } from './verify-section-release.mjs';
import { districtLayers, verifyDistrict } from './district-audit.mjs';

const dir = process.argv[2] ?? 'docs/qa/taichung-10-2026-12-13/sections';
const json = (name) => JSON.parse(readFileSync(join(dir, name + '.json')));
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
districtLayers(dir, JSON.parse(readFileSync('public/map/range-a/index.json')).roads);
const changes = verifyDistrict(dir);
const decisions = readFileSync(join(dir, 'selection.csv'), 'utf8').trim().split(/\r?\n/).slice(1);
assert.equal(decisions.length, 306);
assert.deepEqual(
  decisions.filter((row) => row.endsWith(',accepted')).map((row) => Number(row.split(',')[0])),
  changes.map((t) => t.id),
);
const corrected = changes.filter((t) => t.fixed).map((t) => t.id);
assert.equal(changes.length, 189);
assert.equal(corrected.length, 140);
assert.equal(new Set(changes.map((t) => t.osmId)).size, 155);
assert.equal(changes.filter((t) => t.spatialOnly).length, 49);
assert(changes.every((r) => Math.abs(r.delta10A) <= 2));
const { report, fixed, follow, entry, delta, routes, index, world, marks } = verifySectionRelease(
  dir,
  '9A',
  corrected.length,
  '23c0d885c0580cc9f9489746949fb58381527c47bc61a36260d7ea735b1a0790',
);
assert.deepEqual(
  fixed.sort((a, b) => a - b),
  corrected,
);
assert.deepEqual(
  json('section-candidates').recovered.sort((a, b) => a - b),
  corrected,
);
assert.equal(delta.totalSections, 538);
assert.equal(delta.excludedSections, 349);
assert.equal(delta.auditedSections, changes.length);
assert.equal(delta.global.lossM2, 0);
assert.deepEqual(
  routes.flatMap((r) => r.refs).sort((a, b) => a - b),
  changes.map((t) => t.id),
);
assert.deepEqual(follow.newlyMasked, []);
assert.equal(follow.buildingIdChanges + follow.over2GapAtLeast1, 0);
assert.equal(follow.currentMasked + follow.corrected, follow.total);
const audit = json('setback-audit');
assert.equal(audit.hashes.spacing, sha(join(dir, 'spacing.csv')));
assert.equal(audit.hashes.world, world);
assert.equal(audit.current.masked, follow.currentMasked);
assert.equal(audit.fixed.outcome.within2, follow.corrected);
assert.deepEqual(audit.newKeys, []);
const view = json('ui/checks');
assert.deepEqual(view.errors, []);
assert.deepEqual(
  view.rows.map((r) => r.width),
  [1440, 390],
);
for (const row of view.rows) {
  assert.equal(row.size.viewport, row.size.content);
  assert.equal(row.tally[1], corrected.length);
  assert.equal(row.tally[5], audit.current.segments);
  assert.equal(row.previous[5], audit.baseline.segments);
}

assert.equal(entry.added.byRoute.blocked ?? 0, 0);
assert.equal(entry.fixed.retired, 0);
assert.equal(entry.current.blocked + entry.fixed.recovered, entry.fixed.n);

const symbols = json('approaches');
assert.equal(symbols.hashes.index, index);
assert.equal(symbols.hashes.world, world);
assert.equal(symbols.hashes.elevation, sha('public/map/range-a/elevation.json'));
assert.equal(symbols.hashes.output, sha('src/world/gen/approach-marks.json'));
assert.equal(marks.loadedTiles, marks.totalTiles);
assert.equal(marks.totalTiles, 134);
assert(marks.junctions.noses > 0);
assert.equal(marks.junctions.arrows, symbols.arrows.symbols);
assert.equal(marks.junctions.boxes, symbols.boxes.illustrative);
assert.deepEqual(marks.junctions.issues, []);
assert.deepEqual(marks.junctions.missing, []);
assert.deepEqual(json('mark-junctions').stats, marks.junctions);
const { orders, places } = json('pickup').summary;
assert.equal(orders.successes, 30);
assert.equal(orders.reachable, 60);
assert.equal(orders.validRadius, 60);
assert.equal(places.valid, 82);
assert.equal(places.newNotNearest, 0);
console.log({
  ...report,
  audited: changes.length,
  netM2: delta.global.deltaM2,
  crossings: marks.crossingDistinctPairs,
});
