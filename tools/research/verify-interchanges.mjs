// node tools/research/verify-interchanges.mjs [9B 報告目錄]
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
const out = process.argv[2] ?? 'docs/qa/taichung-9-2026-12-13/bridges';
const read = (n) => JSON.parse(readFileSync(join(out, n + '.json'), 'utf8'));
const sha = (key) =>
  createHash('sha256')
    .update(readFileSync('public/map/range-a/' + key + '.json'))
    .digest('hex');
const index = sha('index'),
  dtm = sha('elevation');
const baseline = read('baseline/ramp-inventory'),
  current = read('ramp-inventory'),
  sweep = read('ramp-sweep'),
  drive = read('ramp-drive');
assert.equal(baseline.n, 175);
assert.equal(current.n, 164);
for (const r of [baseline, current]) {
  assert.equal(r.hashes.index, index);
  assert.equal(r.hashes.elevation, dtm);
  assert.equal(
    Object.values(r.status).reduce((a, b) => a + b),
    r.n,
  );
}
assert.equal(sweep.indexSha256, index);
assert.equal(sweep.opened, baseline.n - current.n);
assert.equal(sweep.inactive, current.n);
assert.equal(sweep.connections.length, sweep.opened * 2);
assert.equal(sweep.disconnected.length + sweep.total.blocked + sweep.total.missing, 0);
assert(sweep.total.samples >= 8400);
assert.equal(drive.hash, index);
assert.equal(drive.results.length, 6);
const covered = new Set(drive.results.flatMap((r) => r.ids));
assert.deepEqual(covered, new Set(sweep.connections.map((c) => c.ramp)));
for (const r of drive.results) {
  assert.deepEqual(
    r.runs.map((s) => s.speed),
    [35, 52],
  );
  assert(r.start > 5 && r.end <= r.length - 5);
  for (const s of r.runs) {
    assert(s.passed && s.s >= r.length - 1 && s.err < 1.35 && s.maxDrop < 0.3 && s.maxAir < 12);
    assert.deepEqual(s.contacts, {});
  }
}
const mesh = read('bridge-summary');
assert.equal(mesh.indexSha256, index);
assert.equal(mesh.geometry.activeWays, 130);
assert.equal(
  mesh.cross.over7 +
    mesh.joins.over10cm +
    mesh.groundContact.over5cm +
    mesh.ramps.openGap +
    mesh.crossingClearance.underBus +
    mesh.pierOnDeck.length,
  0,
);
assert.equal(mesh.paint.missing + mesh.paint.below + mesh.paint.above10 + mesh.paint.worst.length, 0);
for (const [file, n] of [
  ['bridge-drive', 66],
  ['contacts/bridge-drive', 8],
]) {
  const d = read(file);
  assert.equal(d.builtAt, sweep.builtAt);
  assert.equal(
    Object.values(d.summary).reduce((sum, v) => sum + v.runs, 0),
    n,
  );
  assert(Object.values(d.summary).every((s) => s.runs === s.passed && !s.chassisContacts));
}
const orders = read('orders').summary;
assert.equal(orders.worldHash, sha('world'));
assert.equal(orders.places.valid, 82);
assert.equal(orders.orders.successes, 30);
assert.equal(orders.orders.reachable, 60);
assert.equal(orders.orders.validRadius, 60);
assert.deepEqual(orders.orders.failures, []);
const capture = (folder) => {
  const c = read(folder + '/capture');
  assert.deepEqual(c.errors, []);
  assert.equal(c.results.length, read('views').length);
  return c.results.map(({ name, view, night }) => {
    assert.equal(readFileSync(join(out, folder, name + '.jpg')).readUInt16BE(), 0xffd8);
    return { name, view, night };
  });
};
assert.deepEqual(capture('before'), capture('after'));
console.log({ segments: covered.size, remaining: current.n, stations: sweep.total.samples, drives: 12, previous: 74 });
