// node tools/research/verify-districts.mjs [9D 報告目錄] [9C 與 9D 的 frontage-space 輸出目錄各一]
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const [dir = 'docs/qa/taichung-9-2026-12-13/districts', base, now] = process.argv.slice(2);
const read = (n) => JSON.parse(readFileSync(join(dir, n + '.json'), 'utf8'));
const hash = (buf) => createHash('sha256').update(buf).digest('hex');
const old = read('baseline'),
  current = read('current'),
  coincident = read('coincidence');
assert.deepEqual(current.hashes, old.hashes);
assert.equal(current.hashes.index, hash(readFileSync('public/map/range-a/index.json')));
assert.equal(current.tiles, 134);
assert.equal(current.chunks, 1719);
const t = coincident.totals;
assert.equal(current.total.buildings, 284219);
assert.equal(current.total.physicalTriangles, t.colliderTriangles);
assert.equal(t.sourceParts, t.visibleParts + t.removedShellCopies);
assert.equal(current.total.drawnTriangles, t.drawnShellTriangles);
assert.equal(current.total.visibleFronts, t.visibleShopfronts);
assert.equal(t.overlapGroups, t.fullyMergedGroups + coincident.exceptions.length);
assert.equal(t.removedShellCopies, 1126);
assert.equal(t.separateLandmarkSolids, old.total.landmarks);
assert.equal(current.total.fronts, old.total.fronts);
assert(
  current.total.drawnTriangles + current.total.propsTriangles < old.total.drawnTriangles + old.total.propsTriangles,
);
for (const group of ['seventh', 'fengjia', 'central', 'shuinan', 'neutral']) assert(current.groups[group].count > 0);
assert.deepEqual(current.groups.named, old.groups.named);
const on = read('with-scooters-after');
assert.deepEqual(on.hashes, read('with-scooters-before').hashes);
const signs = read('signs');
assert.equal(signs.signs, t.projectingSigns);
assert(signs.after < signs.before);
const seam = read('arcade-seams');
assert.equal(seam.clear, 208);
assert.equal(seam.reloaded, seam.sealed);
assert.deepEqual(seam.failures, []);
const digest = (d, name) =>
  hash(
    readFileSync(join(d, name + '.csv'), 'utf8')
      .trim()
      .split(/\r?\n/)
      .sort()
      .join('\n'),
  );
if (base && now) {
  const result = {};
  for (const n of ['entries', 'fronts', 'pinned']) {
    assert.equal(digest(base, n), digest(now, n), n);
    result[n] = digest(now, n);
  }
  const summary = (d) => JSON.parse(readFileSync(join(d, 'summary.json')));
  const a = summary(base),
    b = summary(now);
  assert.deepEqual(a.pinned, b.pinned);
  assert.equal(b.horizontal.faces + t.removedHeaderBays, a.horizontal.faces);
  writeFileSync(join(dir, 'access.json'), JSON.stringify({ sortedRowsSha256: result, summary: b }, null, 2) + '\n');
}
const access = read('access');
for (const name of ['entries', 'fronts'])
  assert.equal(digest(join(dir, '..', 'scale', 'frontage'), name), access.sortedRowsSha256[name]);
assert.equal(access.summary.buildingColliderTriangles, current.total.physicalTriangles);
assert.equal(access.summary.bays, current.total.shopBays);
assert.equal(access.summary.pinned.sameFront, t.sourceShopfronts);
const before = read('before/capture'),
  after = read('after/capture'),
  views = read('views');
assert.equal(before.errors.length + after.errors.length, 0);
const cameras = (v) => v.results.map(({ name, view, night }) => ({ name, view, night }));
assert.deepEqual(cameras(before), cameras(after));
assert.deepEqual(
  after.results.map((s) => s.name),
  views.map((v) => v[0]),
);
for (const [name] of views) {
  const files = ['before', 'after'].map((d) => hash(readFileSync(join(dir, d, name + '.jpg'))));
  assert.notEqual(files[0], files[1], name);
}
const a = read('budget-before'),
  b = read('budget-after');
for (const budget of [a, b]) {
  assert.equal(budget.boot.length, 3);
  assert.equal(budget.views.length, 8);
  assert.deepEqual(budget.errors, []);
}
for (const [i, v] of b.views.entries()) {
  const last = a.views[i];
  assert.equal(v.name, last.name);
  assert.equal(v.textures, last.textures);
  assert(v.tri <= last.tri * 1.02 && v.calls <= last.calls + 2);
}
console.log(
  '9D',
  t.removedShellCopies,
  'hidden copies,',
  current.total.shopBays,
  'unchanged access rows,',
  views.length,
  'paired views',
);
