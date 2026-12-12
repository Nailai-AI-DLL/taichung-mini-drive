// node tools/research/verify-street-refinement.mjs [報告目錄]
// 獨立重讀版本、固定樣本與配對輸出，不接受不同 world.json 產出的結果混用。
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const dir = process.argv[2] ?? 'docs/qa/street-refinement-2026-12-12';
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
const before = sections('../space-fixes-2026-12-12/current'),
  after = sections('current');
assert.equal(before.size, 11911);
assert.deepEqual(new Set(before.keys()), new Set(after.keys()));
for (const [id, error] of after) assert(Number.isFinite(error) && (error <= 2 || before.get(id) > 2), id);
const wide = csv('wide-regression').filter((r) => r.group === 'fixed');
assert.equal(wide.length, 139);
assert.equal(wide.filter((r) => r.vector_status_after === 'ok').length, 139);
assert(wide.filter((r) => Math.abs(+r.error_after) > 2).length <= 7);
assert.equal(buildings.auditedSections, 47);
assert.equal(buildings.global.worse + buildings.global.removed, 0);
assert.equal(setbacks.matched, 526);
assert.equal(setbacks.worse + setbacks.unmatched + setbacks.newOverlapHalf + setbacks.newlyMasked.length, 0);
assert.ok(setbacks.corrected >= 54);
assert.equal(lines('setback-followup').length, 526);
assert.equal(spacing.gameOverlapHalf + spacing.asphaltOverlapHalf, 0);
assert.equal(spacing.maskedFaceShift, setbacks.currentMasked);
assert.equal(json('terrain').all.over2cm, 0);
assert.equal(lines('remaining').length, 0);
assert.equal(lines('service-replay').length, 39);
for (const r of csv('service-replay')) {
  assert(+r.overlapAfter <= 0.05 && +r.axisInsideAfter === 0 && +r.hitAfter === 0 && +r.referenceHitAfter === 0, r.id);
}
assert.equal(arcade.pinned.bays, 26565);
assert.equal(arcade.openEnds, arcade.sharedWalls * 2);
assert.equal(arcade.sharedSweep, arcade.sharedWalls);
assert.equal(arcade.occupiedSlots, 0);
assert.equal(arcade.entryGuides, arcade.guideSweep);
assert.equal(arcade.bays, lines('frontage/entries').length);
assert.equal(arcade.fronts, lines('frontage/fronts').length);
assert.ok(arcade.homePaths > 0 && arcade.shopPanels > 0);
for (const [label, n] of [
  ['drive', 39],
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
  ['spot', 'before/spot'],
  ...['views', 'extra', 'service'].map((name) => [name, '../space-fixes-2026-12-12/' + name]),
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
assert.equal(pairs, 62);
assert.equal(marks.crossingDistinctPairs, 0);
assert.equal(lines('mark-crossings').length, 0);
assert.equal(marks.render.missing.length, 0);
assert(marks.yellow.stripsOver2cm < marks.rawYellow.stripsOver2cm);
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
const parse = (dir) =>
  new Map(
    read(dir + '/fronts.csv')
      .trim()
      .split(/\r?\n/)
      .slice(1)
      .map((line) => {
        const r = line.split(',');
        return [[...r.slice(0, 9), ...r.slice(15, 17)].join(','), +r[11]];
      }),
  );
const old = parse('../space-fixes-2026-12-12/frontage'),
  latest = parse('frontage');
const fixed = [...old.keys()].filter((k) => latest.has(k));
assert.equal(fixed.length, arcade.pinned.sameFront);
assert(fixed.every((k) => old.get(k) === latest.get(k)));
console.log('未移動門面原始進入數逐筆相符', fixed.length);
console.log('已核對街景、建物、騎樓、駕駛與版本', sha);
