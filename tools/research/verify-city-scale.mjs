// node tools/research/verify-city-scale.mjs [報告目錄]
// 獨立重讀版本、固定樣本與配對輸出，不接受不同 world.json 產出的結果混用。
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const dir = process.argv[2] ?? 'docs/qa/city-scale-2026-12-12';
const read = (path) => readFileSync(join(dir, path), 'utf8');
const json = (path) => JSON.parse(read(path + '.json'));
const lines = (path) =>
  read(path + '.csv')
    .trim()
    .split(/\r?\n/)
    .slice(1);
const lock = readFileSync('map-data.lock', 'utf8').match(/^commit=([0-9a-f]{40})$/m)?.[1];
const sha = createHash('sha256').update(readFileSync('public/map/range-a/world.json')).digest('hex');
const buildings = json('building-delta'),
  marks = json('mark-summary').stats,
  setbacks = json('setback-followup');
const arcade = json('frontage/summary'),
  spacing = json('spacing').sides;
assert.ok(lock);
assert.equal(marks.version, lock);
for (const h of [buildings.current.sha256, json('retention').worldSha256, marks.sha256]) assert.equal(h, sha);
// R0002 表可能含逗號，先保留完整引用欄。
const csv = (name) => {
  const rows = read(name + '.csv')
    .trim()
    .split(/\r?\n/);
  const cells = (line) =>
    [...(line + ',').matchAll(/("(?:[^"]|"")*"|[^,]*),/g)].map((m) =>
      m[1].startsWith('"') ? m[1].slice(1, -1).replaceAll('""', '"') : m[1],
    );
  const fields = cells(rows.shift());
  return rows.map((row) => {
    const data = cells(row);
    assert.equal(data.length, fields.length);
    return Object.fromEntries(fields.map((k, i) => [k, data[i]]));
  });
};
const sections = (file) =>
  new Map(
    csv(file)
      .filter((r) => r.consistent === '1')
      .map((r) => [r.r0002_id, Math.abs(+r.delta)]),
  );
const before = sections('../street-refinement-2026-12-12/current'),
  after = sections('current');
assert.equal(before.size, 11911);
assert.deepEqual(new Set(before.keys()), new Set(after.keys()));
for (const [id, error] of after) assert(Number.isFinite(error) && (error <= 2 || before.get(id) > 2), id);
const wide = csv('wide-regression').filter((r) => r.group === 'fixed');
assert.equal(wide.length, 139);
assert.equal(wide.filter((r) => r.vector_status_after === 'ok').length, 139);
assert(wide.filter((r) => Math.abs(+r.error_after) > 2).length === 0);
assert.equal(buildings.auditedSections, 183);
assert.equal(buildings.global.removed, 0);
assert.deepEqual(
  csv('building-sources')
    .filter((r) => r.status === 'worse')
    .map((r) => [r.sourceId, +r.deltaM2]),
  [['8017620416', -0.03]],
);
assert.equal(buildings.global.worse, 1);
assert.equal(buildings.global.lossM2, 0.03);
assert.equal(buildings.checks.verifiedBaselineAreas, 472);
assert.equal(buildings.checks.verifiedProfileGeometry, true);
assert.equal(buildings.checks.verifiedLineage, true);
const stations = csv('divided-stations');
assert.equal(stations.filter((r) => r.kind === 'target').length, 21);
assert.equal(stations.length, 27);
assert(stations.every((r) => Math.abs(+r.errorAfter) <= 2));
assert.equal(setbacks.matched, 472);
assert.equal(setbacks.worse + setbacks.unmatched + setbacks.newOverlapHalf + setbacks.newlyMasked.length, 0);
assert.ok(setbacks.corrected === 185);
assert.equal(lines('setback-followup').length, 472);
assert.equal(spacing.gameOverlapHalf + spacing.asphaltOverlapHalf, 0);
assert.equal(spacing.maskedFaceShift, setbacks.currentMasked);
assert.equal(json('terrain').all.over2cm, 0);
assert.equal(lines('remaining').length, 0);
assert.equal(lines('service-replay').length, 39);
for (const r of csv('service-replay')) {
  assert(+r.overlapAfter <= 0.05 && +r.axisInsideAfter === 0 && +r.hitAfter === 0 && +r.referenceHitAfter === 0, r.id);
}
assert.equal(arcade.pinned.bays, 26552);
assert.equal(arcade.openEnds, arcade.sharedWalls * 2);
assert.equal(arcade.sharedSweep, arcade.sharedWalls);
assert.equal(arcade.occupiedSlots, 0);
assert.equal(arcade.entryGuides, arcade.guideSweep);
assert.equal(arcade.bays, lines('frontage/entries').length);
assert.equal(arcade.fronts, lines('frontage/fronts').length);
assert.ok(arcade.homePaths > 0 && arcade.shopPanels > 0);
for (const [label, n] of [
  ['drive', 39],
  ['city-drive', 183],
  ['profile-drive', 51],
]) {
  const { results, errors } = json(label);
  assert.deepEqual(errors, []);
  assert.equal(results.length, n);
  assert.equal(new Set(results.map((r) => r.id)).size, n);
  assert(results.every((r) => r.passed && r.progress >= 12 && r.maxDrift < 0.85 && r.maxStep < 2 && !r.autoRight));
}
assert.deepEqual(
  json('profile-routes').map((r) => r.id),
  json('profile-drive').results.map((r) => r.id),
);
let pairs = 0;
for (const [latest, old] of [
  ['focus', 'before/focus'],
  ['spot', '../street-refinement-2026-12-12/spot'],
  ...['views', 'extra', 'service'].map((name) => [name, '../street-refinement-2026-12-12/' + name]),
]) {
  const a = json(latest + '/capture'),
    b = json(old + '/capture');
  pairs += a.results.length;
  assert.deepEqual(a.errors, []);
  assert.deepEqual(b.errors, []);
  assert.deepEqual(
    a.results.map((r) => [r.name, r.view, r.night]),
    b.results.map((r) => [r.name, r.view, r.night]),
  );
  for (const shot of a.results)
    for (const path of [latest, old]) {
      const data = readFileSync(join(dir, path, shot.name + '.jpg'));
      assert(data.length > 1024 && data.readUInt16BE() === 0xffd8);
    }
}
assert.equal(pairs, 86);
assert.equal(marks.crossingDistinctPairs, 0);
assert.equal(lines('mark-crossings').length, 0);
assert.equal(marks.render.missing.length, 0);
assert(marks.yellow.stripsOver2cm < marks.rawYellow.stripsOver2cm);
assert.equal(marks.yellow.stripsOver2cm, 0);
assert.equal(marks.yellow.stripsOver5cm, 0);
assert.equal(marks.gaps.pavedBlank + marks.spacing.over10MM, 0);
assert(Object.values(marks.coverage).every((t) => t.offAsphaltM === 0));
const seams = json('arcade-seams');
assert.deepEqual(seams.failures, []);
assert.equal(seams.clear, 2 * seams.crossChunk);
assert.equal(seams.unloaded, seams.crossChunk);
assert.equal(seams.pairs, arcade.sharedWalls);
const { summary } = json('signal-audit');
assert.equal(summary.conflicts, 0);
assert.deepEqual(json('travel').errors, []);
assert.equal(json('city').sha256, sha);

assert.deepEqual(
  json('city-routes').map((r) => r.id),
  json('city-drive').results.map((r) => r.id),
);
const checksum = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');
const bridge = json('bridge-summary');
assert.equal(bridge.indexSha256, checksum('public/map/range-a/index.json'));
assert.equal(
  bridge.cross.over7 +
    bridge.joins.over10cm +
    bridge.paint.missing +
    bridge.ramps.openGap +
    bridge.crossingClearance.underBus,
  0,
);
assert.equal(bridge.metro.portalFrames, 4);
assert(bridge.metro.busClearance[1] > 0);
assert.equal(bridge.groundContact.over20cm, 0);
const runs = json('bridge-drive').summary;
assert.equal(
  Object.values(runs).reduce((n, r) => n + r.runs, 0),
  66,
);
assert(Object.values(runs).every((r) => r.passed === r.runs && r.chassisContacts === 0));
assert.equal(seams.crossTile, 29);
assert.equal(seams.sealed, seams.crossTile * 2);
assert.equal(seams.reloaded, seams.sealed);
const reg = json('frontage/entry-regression');
for (const name of ['fronts', 'entries']) {
  assert.equal(reg.current.hashes[name], checksum(join(dir, 'frontage', name + '.csv')));
  assert.equal(
    reg.baseline.hashes[name],
    checksum(join(dir, '../street-refinement-2026-12-12/frontage', name + '.csv')),
  );
}
assert.equal(reg.fixed.n, 307);
assert.equal(reg.fixed.recovered, 34);
assert.equal(reg.comparable.lost, 0);
assert.equal(reg.current.blocked, 279);
assert.equal(arcade.pathPass, reg.paths.n);
// 同一組開間可能因空地分塊加入而改變載入順序。逐筆比較路徑、偏移、來源、目標及筆數。
const byBay = (a, b) => (a.target === b.target ? a.bay - b.bay : a.target < b.target ? -1 : 1);
assert.deepEqual(
  json('frontage/routes').sort(byBay),
  JSON.parse(readFileSync('src/world/gen/arcade-routes.json', 'utf8')).sort(byBay),
);
const facade = json('facade/summary'),
  spaces = json('space/summary'),
  mesh = json('space/mesh');
assert.equal(facade.after.headers, arcade.bays);
assert.equal(arcade.horizontal.faces, arcade.bays);
for (const k of [
  'cutShop',
  'cutHome',
  'garageOver4m3',
  'crossPillar',
  'homeWindowBelowFirstFloor',
  'parapetWindowBuildings',
])
  assert.equal(facade.after[k], 0);
assert.equal(spaces.sha256, checksum('src/world/gen/open-space.json'));
for (const r of [facade, spaces, mesh, json('bridge-drive')]) assert.equal(r.builtAt, buildings.current.builtAt);
assert.equal(mesh.patches, spaces.patches);
assert.equal(spaces.hashes.world, sha);
assert.equal(spaces.maxObstacleM2 + spaces.maxOffGreenM2, 0);
assert.equal(mesh.belowGround + mesh.outside, 0);
assert(mesh.maxErrorM < 0.001 && spaces.maxOverlapM2 < 1e-5);
for (const [name, g] of Object.entries(mesh.groups)) {
  assert.equal(g.patches, spaces.byKind[name].parts);
  assert(Math.abs(g.planM2 - g.meshM2) < Math.max(0.05, g.planM2 * 0.0001));
}
const more = json('contacts/bridge-drive');
assert.equal(more.builtAt, buildings.current.builtAt);
assert.equal(more.summary.grade.runs, 8);
assert.equal(more.summary.grade.passed, 8);
assert.equal(more.summary.grade.chassisContacts, 0);
assert(csv('contacts/bridge-drive').every((r) => +r.airFrames === 0));
for (const [name, n] of [
  ['contacts', 4],
  ['quality', 12],
]) {
  const capture = json(name + '/capture');
  assert.deepEqual(capture.errors, []);
  assert.equal(capture.results.length, n);
  for (const [i, shot] of capture.results.entries()) {
    const suffix = name === 'quality' ? '-' + (i % 4) + '-' + shot.quality : '';
    if (name === 'quality') {
      assert.equal(shot.quality, ['balanced', 'low', 'high', 'balanced'][i % 4]);
      assert(shot.vehicles > 0);
    }
    assert(readFileSync(join(dir, name, shot.name + suffix + '.jpg')).readUInt16BE() === 0xffd8);
  }
}
const traffic = csv('traffic');
assert.equal(traffic.length, 56);
assert(traffic.every((r) => +r.impacts === 0 && +r.minGapM > 0));
const routing = json('routes').summary;
assert.equal(routing.worldHash, sha);
assert.equal(routing.places.valid, 82);
assert.equal(routing.orders.reachable, 60);
assert.equal(routing.orders.validRadius, 60);
assert.equal(json('city').headers, arcade.bays);
assert.equal(json('city').insideRoad + json('city').inJunction + json('city').inCrossing, 0);
console.log('已核對 7A 至 7C 街景、建物、騎樓、駕駛與版本', sha);
