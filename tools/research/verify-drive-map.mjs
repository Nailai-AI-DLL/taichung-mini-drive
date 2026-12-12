// node tools/research/verify-drive-map.mjs [8A 輸出目錄]
// 以相同 R0002 與建物來源為準。讀取版控內的 7C 與本次的實測檔，避免換樣造成表面改善。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
const dir = process.argv[2] ?? 'docs/qa/drive-8-2026-12-12/map';
const read = (name) => readFileSync(join(dir, name), 'utf8');
const json = (name) => JSON.parse(read(name + '.json'));
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const old = 'docs/qa/city-scale-2026-12-12';
function csv(text) {
  const [header, ...rows] = text.trim().split(/\r?\n/);
  const fields = header.split(',').map(s => s.replaceAll('"',''));
  return rows.map((line) => {
    const cells = [...(line + ',').matchAll(/("(?:[^"]|"")*"|[^,]*),/g)].map((m) =>
      m[1].replace(/^"|"$/g, '').replaceAll('""', '"'),
    );
    assert.equal(cells.length, fields.length);
    return Object.fromEntries(fields.map((k, i) => [k, cells[i]]));
  });
}
function sections(text) {
  const data = new Map();
  for (const row of csv(text)) {
    if (row.consistent !== '1') continue;
    const id = row.r0002_id;
    const delta = +row.delta;
    assert(!data.has(id) && Number.isFinite(delta));
    data.set(id, Math.abs(delta));
  }
  return data;
}
const before = sections(readFileSync(join(old, 'current.csv'), 'utf8'));
const after = sections(read('current.csv'));
assert.equal(before.size, 11911);
assert.deepEqual(new Set(after.keys()), new Set(before.keys()));
let recovered = 0;
for (const [id, delta] of after) {
  if (delta > 2) assert(before.get(id) > 2, id);
  else if (before.get(id) > 2) recovered++;
}
const profiles = csv(read('building-profiles.csv'));
assert.equal(profiles.length, 40);
assert.equal(new Set(profiles.map((p) => p.osmId)).size, 30);
for (const { refs } of profiles) {
  if (before.get(refs) > 2) assert(after.get(refs) <= 2, refs);
  else assert(['99914', '48437'].includes(refs));
}
assert.equal(recovered, 38);
const wide = csv(read('wide-regression.csv')).filter((r) => r.group === 'fixed');
assert.equal(wide.length, 139);
assert(wide.every((r) => r.vector_status_after === 'ok' && Math.abs(+r.error_after) <= 2));
const delta = json('building-delta'),
  follow = json('setback-followup');
assert.equal(delta.current.sha256, sha('public/map/range-a/world.json'));
assert.equal(delta.baselineProfilesHash, sha(join(old, 'sections.json')));
assert.equal(delta.checks.verifiedBaselineAreas, 287);
assert(delta.checks.verifiedProfileGeometry && delta.checks.verifiedLineage);
assert.equal(delta.global.removed + delta.global.worse, 0);
assert.equal(follow.matched, 287);
assert.equal(follow.worse + follow.unmatched + follow.newOverlapHalf, 0);
assert.equal(follow.corrected, 9);
// 永春東七路恢復原建物後，首次能比對到同源牆面。將新出現的超差和舊樣本分開驗證。
assert.deepEqual(follow.newlyMasked, ['17236/right']);
const restored = csv(read('building-sources.csv')).find((b) => b.sourceId === '8011515584');
assert.equal(restored.status, 'restored');
const side = (text) => csv(text).find((r) => r.direction === 'right' && r.id === '17236');
assert.equal(side(readFileSync(join(old, 'spacing.csv'), 'utf8')).category, 'different');
const now = side(read('spacing.csv'));
assert.equal(now.gameId, restored.sourceId);
assert.equal(now.gameId, now.refId);
assert(Math.abs(+now.faceDiff) > 2 && Math.abs(+now.gapDiff) < 1);
assert.equal(follow.currentMasked, follow.stillMasked + 1);
const sides = json('spacing').sides;
assert.equal(sides.gameOverlapHalf + sides.asphaltOverlapHalf, 0);
assert.equal(sides.maskedFaceShift, follow.currentMasked);
const bridge = json('bridge-summary');
assert.equal(bridge.indexSha256, sha('public/map/range-a/index.json'));
assert.equal(bridge.groundContact.samples, 10040);
assert.equal(
  bridge.cross.over7 +
    bridge.joins.over10cm +
    bridge.paint.missing +
    bridge.paint.below +
    bridge.paint.above10 +
    bridge.paint.worst.length +
    bridge.ramps.openGap +
    bridge.groundContact.over5cm,
  0,
);
const entry = json('frontage/entry-regression');
assert.equal(entry.fixed.n, 279);
assert.equal(entry.comparable.lost, 0);
assert(entry.fixed.recovered > 0);
for (const name of ['entries', 'fronts']) {
  assert.equal(sha(join(dir, 'frontage', name + '.csv')), entry.current.hashes[name]);
  assert.equal(sha(join(old, 'frontage', name + '.csv')), entry.baseline.hashes[name]);
}
assert.equal(sha(join(dir, 'frontage/routes.json')), sha('src/world/gen/arcade-routes.json'));
assert.equal(json('space/summary').sha256, sha('src/world/gen/open-space.json'));
assert.equal(csv(read('remaining.csv')).length, 0);
const overlaps = csv(read('service-replay.csv'));
assert.equal(overlaps.length, 39);
assert(
  overlaps.every(
    (r) => +r.overlapAfter <= 0.05 && +r.axisInsideAfter === 0 && +r.hitAfter === 0 && +r.referenceHitAfter === 0,
  ),
);
const routes = json('block-routes');
assert.equal(routes.length, delta.auditedSections);
const { results, errors } = json('block-drive');
assert.deepEqual(errors, []);
assert.deepEqual(
  results.map((r) => r.id),
  routes.map((r) => r.id),
);
assert(results.every((r) => r.passed && r.progress >= 12 && r.maxDrift < 0.85 && !r.autoRight));
const world = delta.current.sha256;
assert.equal(json('retention').worldSha256, world);
assert.equal(json('space/summary').hashes.world, world);
const mesh = json('space/mesh');
assert.equal(mesh.belowGround + mesh.outside, 0);
assert.equal(mesh.builtAt, delta.current.builtAt);
for (const [name, count] of [
  ['bridge-drive', 66],
  ['contacts/bridge-drive', 8],
]) {
  const drive = json(name);
  assert.equal(drive.builtAt, delta.current.builtAt);
  const values = Object.values(drive.summary);
  assert.equal(
    values.reduce((n, r) => n + r.runs, 0),
    count,
  );
  assert(values.every((r) => r.passed === r.runs && r.chassisContacts === 0));
}
const marks = json('mark-summary').stats;
const lock = readFileSync('map-data.lock', 'utf8').match(/^commit=([a-f0-9]{40})$/m)?.[1];
assert(lock);
assert.equal(marks.version, lock);
assert.equal(marks.sha256, world);
assert.equal(marks.crossingDistinctPairs + marks.render.missing.length + marks.yellow.stripsOver2cm, 0);
assert.equal(marks.gaps.pavedBlank + marks.spacing.over10MM, 0);
assert(Object.values(marks.coverage).every((t) => t.offAsphaltM === 0));
assert.equal(json('terrain').all.over2cm, 0);
const arcade = json('frontage/summary');
assert.equal(arcade.pathPass, entry.paths.n);
assert.equal(arcade.occupiedSlots, 0);
assert.equal(arcade.pinned.bays, 26471);
assert.equal(arcade.openEnds, arcade.sharedWalls * 2);
assert.deepEqual(json('arcade-seams').failures, []);
assert.equal(json('arcade-seams').pairs, arcade.sharedWalls);

const beforeShots = json('before/capture'),
  afterShots = json('after/capture');
for (const capture of [beforeShots, afterShots]) {
  assert.deepEqual(capture.errors, []);
  assert.equal(capture.results.length, json('views').length);
}
const views = (c) => c.results.map((r) => [r.name, r.view, r.night]);
assert.deepEqual(views(beforeShots), views(afterShots));
for (const shot of beforeShots.results)
  for (const version of ['before', 'after']) {
    const bytes = readFileSync(join(dir, version, shot.name + '.jpg'));
    assert(bytes.length > 1024 && bytes.readUInt16BE() === 0xffd8);
  }
console.log({
  recovered,
  corrected: follow.corrected,
  unresolved: follow.currentMasked,
  blocked: entry.current.blocked,
  drives: results.length,
  pairs: afterShots.results.length,
});
