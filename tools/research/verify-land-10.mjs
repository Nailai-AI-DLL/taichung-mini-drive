// node tools/research/verify-land-10.mjs [10D 報告目錄]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const base = process.argv[2] ?? 'docs/qa/taichung-10-2026-12-13/land';
const json = (file) => JSON.parse(readFileSync(join(base, file + '.json')));
const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const inventory = json('land-inventory'),
  mesh = json('geometry');
assert.equal(sha('tools/map-build/queries/range_a_surfaces.overpassql'), inventory.sha256.query);
assert.equal(sha('src/world/gen/land-cover.json'), inventory.sha256.derived);
assert.equal(sha('public/map/range-a/index.json'), inventory.sha256.index);
const source = JSON.parse(readFileSync('src/world/gen/land-cover.json'));
for (const key of ['builtAt', 'osmTimestamp', 'origin', 'bounds']) assert.deepEqual(source[key], inventory[key]);
assert.equal(inventory.commonWays, 39);
assert.equal(inventory.source, inventory.sources + Object.values(inventory.excluded).reduce((a, b) => a + b, 0));
assert.equal(inventory.sources, 1524);
assert.equal(inventory.categories.parking.sources, 726);
assert.equal(source.patches.length, inventory.polygons);
assert.equal(new Set(source.patches.map((p) => p[0])).size, inventory.sources);
assert.equal(
  source.patches.reduce((n, p) => n + p[2].length - 1, 0),
  inventory.holes,
);
assert.equal(mesh.tiles, 134);
assert.equal(mesh.sources, inventory.sources);
assert.equal(mesh.polygons, inventory.polygons);
assert.equal(mesh.seams, 9789);
assert.equal(mesh.unpaired, 0);
assert(mesh.maxGapM < 0.001 && mesh.maxSeamHeightM < 0.001 && mesh.maxAreaErrorM2 < 0.03);
assert(Math.abs(mesh.area - inventory.coveredM2) < 0.001 && Math.abs(mesh.drawnArea - mesh.area) < 0.5);

const prev = json('before/coincidence'),
  next = json('after/coincidence');
assert.equal(prev.exceptions.length, 11);
assert.equal(next.exceptions.length, 0);
assert.equal(next.totals.containedShells, 9);
assert.equal(next.totals.fullyMergedGroups, 1134);
assert.equal(next.totals.overlapGroups, 1134);
assert.equal(next.totals.removedShellCopies - prev.totals.removedShellCopies, 11);
assert.equal(next.totals.repeatedProjectingSigns, 0);
for (const mode of ['census', 'scooters']) {
  const a = json('before/land-' + mode),
    b = json('after/land-' + mode);
  assert.equal(a.hashes.index, inventory.sha256.index);
  assert.equal(a.tiles, 134);
  assert.equal(b.tiles, 134);
  assert.equal(a.chunks, 1719);
  assert.equal(b.chunks, 1719);
  assert.equal(a.total.buildings, 284299);
  for (const key of [
    'fronts',
    'visibleFronts',
    'shopBays',
    'groundTriangles',
    'groundBatches',
    'landmarks',
    'buildings',
    'customColor',
  ])
    assert.equal(a.total[key], b.total[key]);
  assert.deepEqual(a.groups, b.groups);
  for (const key of ['furniture', 'fronts', 'marks', 'roads', 'terrain', 'index'])
    assert.equal(a.hashes[key], b.hashes[key]);
  assert.deepEqual(
    b.doors,
    [8023356992, 8023357056].map((id) => ({ id, roadId: 898487486, bays: 1, depth: 1.75 })),
  );
  assert.deepEqual(a.doors, []);
  assert.equal(a.hashes.closed, a.hashes.collisions);
  assert.equal(b.hashes.closed, a.hashes.collisions);
  assert.notEqual(b.hashes.collisions, a.hashes.collisions);
  assert.equal(b.total.physicalTriangles - a.total.physicalTriangles, 24);
  assert.equal(a.total.drawnTriangles - b.total.drawnTriangles, 246);
  assert.equal(a.total.propsTriangles - b.total.propsTriangles, 182);
}

const r = json('frontage/entry-regression');
assert.deepEqual(r.fixed, {
  n: 271,
  matched: 271,
  recovered: 45,
  recoveredBy: { center: 40, path: 5 },
  stillBlocked: 226,
  retired: 0,
});
assert.equal(r.comparable.lost + r.retired.n + r.added.n, 0);
assert.equal(r.current.accessible, 26226);
assert.deepEqual(json('frontage/routes'), json('../access/frontage/routes'));
const expected = new Set(['8023138880', '8023138944']);
for (const table of ['fronts', 'entries']) {
  const path = 'frontage/' + table + '.csv';
  assert.equal(sha(join(base, path)), r.current.hashes[table]);
  const rows = (f) => readFileSync(join(base, f), 'utf8').trim().split(/\r?\n/).sort();
  const old = rows('../access/' + path),
    cur = rows(path);
  assert.equal(old.length, cur.length);
  const changes = cur.filter((v, i) => v !== old[i]);
  assert.equal(changes.length, 2);
  assert.deepEqual(new Set(changes.map((v) => v.split(',')[2])), expected);
  if (table === 'entries') assert(changes.every((v) => v.split(',')[7] === '1'));
}
const d = json('doors'),
  passages = json('passages'),
  seams = json('seams');
assert.equal(d.sweeps, 24);
assert.equal(d.unloads, 4);
assert.equal(d.checks.length, 4);
assert(d.checks.every((c) => c.wallX === 1050.95 && c.clearance > 2.15));
assert.equal(
  passages.entries.reduce((s, e) => s + e.sweeps, 0),
  258,
);
assert.equal(seams.clear, 210);
assert.equal(seams.sealed, 58);
assert.equal(seams.reloaded, 58);
assert.deepEqual([...passages.failures, ...seams.failures], []);

const before = json('before/capture'),
  after = json('after/capture');
assert.deepEqual([...before.errors, ...after.errors], []);
assert.equal(before.results.length, after.results.length);
assert(before.results.length >= 14);
for (const [i, a] of before.results.entries()) {
  const b = after.results[i];
  for (const key of ['name', 'view', 'night']) assert.deepEqual(a[key], b[key]);
  for (const step of ['before', 'after']) {
    const img = readFileSync(join(base, step, a.name + '.jpg'));
    assert(img.length > 10000 && img.readUInt16BE(0) === 0xffd8);
  }
  assert(b.calls <= a.calls + 1 && b.triangles > 0, a.name);
}
const perf = ['before/budget', 'unbatched', 'after/budget'].map(json);
for (const run of perf) {
  assert.deepEqual(run.errors, []);
  assert.equal(run.boot.length, 3);
  assert.equal(run.views.length, 8);
}
for (const [i, r] of perf[2].views.entries()) {
  const a = perf[0].views[i],
    b = perf[1].views[i];
  assert(r.name === a.name && r.name === b.name);
  assert.equal(r.tri, b.tri, r.name);
  assert(r.calls <= a.calls + 1 && r.calls < 300 && r.calls < b.calls, r.name);
}
console.log({
  sources: mesh.sources,
  polygons: mesh.polygons,
  seams: mesh.seams,
  duplicates: next.totals.fullyMergedGroups,
  accessible: r.current.accessible,
  comparisons: after.results.length,
  peak: perf.map((p) => Math.max(...p.views.map((v) => v.calls))),
});
