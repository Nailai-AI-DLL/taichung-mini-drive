// node --import tsx tools/research/verify-ramps-10.mjs [10C 報告目錄]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { playableRoads, rampChains } from '../../src/map/elevated.ts';
import { additionalRamps, previousRamps } from '../../src/map/ramp-plans.ts';

const out = process.argv[2] ?? 'docs/qa/taichung-10-2026-12-13/ramps';
const read = (name) => JSON.parse(readFileSync(join(out, name + '.json')));
const data = (name) => readFileSync('public/map/range-a/' + name + '.json');
const sha = (name) => createHash('sha256').update(data(name)).digest('hex');
const index = sha('index'),
  dtm = sha('elevation');
const old = read('baseline/ramp-inventory'),
  curr = read('ramp-inventory');
const rows = JSON.parse(data('index')).roads,
  allowed = new Set(playableRoads(rows));
const open = new Set(rampChains.flatMap((c) => c.ids));
const added = new Set(additionalRamps.flatMap((c) => c.ids));
const legacy = new Set(previousRamps.flatMap((c) => c.ids));
const inactive = new Set(rows.filter((r) => !allowed.has(r)).map((r) => r.osmId));
assert.equal(legacy.size, 11);
assert.equal(added.size, 37);
assert.equal(open.size, 48);
assert.equal(additionalRamps.length, 19);
assert.equal(inactive.size, 127);
assert.equal(rows.filter((r) => open.has(r.osmId) && allowed.has(r)).length, open.size);
for (const [report, ids] of [
  [old, new Set([...inactive, ...added])],
  [curr, inactive],
]) {
  assert.equal(report.hashes.index, index);
  assert.equal(report.hashes.elevation, dtm);
  assert.equal(report.n, ids.size);
  assert.equal(
    Object.values(report.status).reduce((a, b) => a + b),
    report.n,
  );
  assert.deepEqual(new Set(report.groups.flatMap((g) => g.ids)), ids);
}
const mesh = read('bridge-summary'),
  before = read('baseline/bridge-summary');
assert.equal(before.geometry.activeWays, 130);
for (const m of [before, mesh]) {
  assert.equal(m.indexSha256, index);
  assert.equal(m.ramps.alongM, 0.5);
  assert.equal(m.ramps.acrossM, 0.025);
}
assert.equal(mesh.geometry.activeWays, 167);
assert.equal(mesh.geometry.dividerFaces, 49);
assert(mesh.paint.sample >= 45000 && mesh.groundContact.samples >= 27000 && mesh.joins.matched >= 490);
assert(mesh.ramps.open >= 16000 && mesh.ramps.maxStep < 0.03);
assert.equal(mesh.ramps.smallGap + mesh.ramps.openGap + mesh.ramps.over10cm, 0);
assert.equal(mesh.paint.missing + mesh.paint.below + mesh.paint.above10 + mesh.paint.worst.length, 0);
assert.equal(
  mesh.cross.over7 +
    mesh.joins.over10cm +
    mesh.groundContact.over5cm +
    mesh.crossingClearance.underBus +
    mesh.crossingClearance.missing +
    mesh.pierOnDeck.length +
    mesh.npcConflicts.ways,
  0,
);
assert(mesh.crossingClearance.summary[1] >= 3.25);
const crossSections = readFileSync(join(out, 'bridge-ramp.csv'), 'utf8').trim().split(/\r?\n/);
const header = crossSections
  .shift()
  .replace(/^\uFEFF/, '')
  .split(',');
const stations = crossSections.map((line) =>
  Object.fromEntries(line.split(',').map((v, i) => [header[i], +v.slice(1, -1)])),
);
assert.equal(stations.length, mesh.ramps.n);
const unguarded = stations.filter((r) => r.railCount === 0);
assert.equal(unguarded.length, mesh.ramps.open);
assert(unguarded.every((r) => r.gapWidth === 0 && r.maxStep <= 0.03));
const neighbors = read('ramp-neighbors');
for (const [r, ids] of [
  [read('baseline/ramp-neighbors'), legacy],
  [neighbors, open],
]) {
  assert.deepEqual(new Set(r.ids), ids);
  assert.equal(r.hashes.index, index);
  assert.equal(r.hashes.elevation, dtm);
}
let checks = 0;
for (const kind of ['ground', 'narrow', 'elevated', 'car', 'bus', 'ramp-car', 'ramp-bus']) {
  const s = neighbors.summary[kind];
  assert(s.tested > 1000 && s.added === 0 && s.after === 0, kind);
  checks += s.tested;
}
assert(checks >= 160000);
assert.deepEqual(neighbors.conflicts, []);
const sweep = read('ramp-sweep'),
  drives = read('ramp-drive');
assert.equal(sweep.indexSha256, index);
assert.equal(drives.hash, index);
assert.equal(sweep.baseline, 175);
assert.equal(sweep.opened, open.size);
assert.equal(sweep.inactive, curr.n);
assert.equal(sweep.connections.length, open.size * 2);
assert(sweep.total.samples >= 46500);
assert.equal(sweep.disconnected.length + sweep.total.blocked + sweep.total.missing, 0);
assert.deepEqual(new Set(sweep.connections.map((c) => c.ramp)), open);
assert.equal(drives.results.length, rampChains.length);
for (const [i, r] of drives.results.entries()) {
  const plan = rampChains[i];
  assert.deepEqual([r.from, ...r.ids, r.to], [plan.from, ...plan.ids, plan.to]);
  assert.deepEqual(
    r.runs.map((x) => x.speed),
    [35, 52],
  );
  assert(r.start > 5 && r.end <= r.length - 5);
  for (const t of r.runs) {
    assert(t.passed && t.s >= r.length - 1 && t.err < 1.35 && t.maxDrop < 0.3 && t.maxAir < 12);
    assert.deepEqual(t.contacts, {});
  }
}
for (const [file, n] of [
  ['bridge-drive', 66],
  ['contacts/bridge-drive', 8],
]) {
  const d = read(file);
  assert.equal(d.builtAt, sweep.builtAt);
  assert.equal(
    Object.values(d.summary).reduce((a, b) => a + b.runs, 0),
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
const marks = read('mark-summary').stats;
assert.equal(marks.sha256, orders.worldHash);
assert.equal(marks.render.stripsSeen, 14438);
assert.equal(marks.inactive.inactive, inactive.size);
assert.equal(
  marks.render.missing.length +
    marks.spacing.over10MM +
    marks.yellow.samplesOver2cm +
    marks.crossingDistinctPairs +
    marks.inactive.matchedStrips,
  0,
);
const openings = read('entry-regression');
assert.equal(openings.current.accessible, 26224);
assert.equal(openings.comparable.lost + openings.added.n + openings.retired.n, 0);
const shots = read('views');
function capture(side) {
  const c = read(side + '/capture');
  assert.deepEqual(c.errors, []);
  assert.deepEqual(
    c.results.map(({ name }) => name),
    shots.map(([name]) => name),
  );
  return c.results.map(({ name, view, night }) => {
    const photo = readFileSync(join(out, side, name + '.jpg'));
    assert(photo.readUInt16BE() === 0xffd8 && photo.length > 15000);
    return { name, view, night };
  });
}
assert.deepEqual(capture('before'), capture('after'));
console.log({
  newRoutes: additionalRamps.length,
  newWays: added.size,
  remaining: curr.n,
  openStations: unguarded.length,
  laneChecks: checks,
  sweeps: sweep.total.samples,
  drives: drives.results.length * 2 + 74,
  photos: shots.length * 2,
});
