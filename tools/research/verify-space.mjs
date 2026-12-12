// node tools/research/verify-space.mjs <舊版目錄> <實測目錄> [building-changes-range-a.jsonl]
// 無第三個參數時只讀。指定建圖紀錄時，在實測目錄產出斷面變動、待查外框和擦角清單。
import assert from 'node:assert/strict';
import { readFileSync as read, writeFileSync as write } from 'node:fs';
import { join } from 'node:path';
const [previous, out, log] = process.argv.slice(2);
const json = (name, dir = out) => JSON.parse(read(join(dir, name + '.json')));
function csv(name) {
  const [header, ...lines] = read(join(out, name + '.csv'), 'utf8')
    .trim()
    .split(/\r?\n/);
  const keys = header.replaceAll('"', '').split(',');
  return lines.map((line) => {
    const cells = [...(line + ',').matchAll(/("(?:[^"]|"")*"|[^,]*),/g)].map((m) =>
      m[1].startsWith('"') ? m[1].slice(1, -1).replaceAll('""', '"') : m[1],
    );
    assert.equal(cells.length, keys.length, name);
    return Object.fromEntries(keys.map((k, i) => [k, cells[i]]));
  });
}
function save(name, fields, rows) {
  const cell = (x) => '"' + String(x).replaceAll('"', '""') + '"';
  const target = join(out, name + '.csv');
  const body = '\ufeff' + fields.join(',') + '\n' + rows.map((r) => r.map(cell).join(',')).join('\n') + '\n';
  if (log) write(target, body);
  else assert.equal(read(target, 'utf8'), body, name + ' 與原始資料不符');
}
const sections = (name) =>
  new Map(
    csv(name)
      .filter((r) => +r.consistent)
      .map((r) => [r.r0002_id, r]),
  );
const old = sections('before'),
  now = sections('current');
assert.equal(old.size, 11910);
const changes = [];
for (const [id, a] of old) {
  const b = now.get(id);
  assert(b, '原斷面退出 ' + id);
  for (const k of ['road', 'x', 'z', 'ref_width', 'gov_span']) assert.equal(a[k], b[k]);
  if (a.delta !== b.delta || a.centre_delta !== b.centre_delta)
    changes.push([id, a.road, a.ref_width, a.gov_span, a.delta, b.delta, a.centre_delta, b.centre_delta]);
}
save(
  'changed-sections',
  ['id', 'road', 'nominal', 'gov', 'errorBefore', 'errorAfter', 'centreBefore', 'centreAfter'],
  changes,
);
const count = (rows, test) => rows.filter(test).length;
for (const min of [0, 40]) {
  const pairs = [...old.values()].filter((r) => +r.ref_width >= min);
  const bad = (r) => Math.abs(+r.delta) > 2;
  const next = (r) => now.get(r.r0002_id);
  const before = count(pairs, bad),
    after = count(pairs, (r) => bad(next(r)));
  assert.equal(
    count(pairs, (r) => !bad(r) && bad(next(r))),
    0,
  );
  assert(after < before);
  console.log({ min, pairs: pairs.length, before, after });
}
const replay = csv('service-replay');
assert.equal(new Set(replay.map((r) => r.id)).size, 39);
for (const r of replay) {
  for (const k of ['axisInsideAfter', 'hitAfter', 'referenceHitAfter', 'overlapAfter'])
    assert.equal(r[k], '0', r.id + '/' + k);
  assert(r.axisAfter && Math.abs(+r.axisAfter) < 0.06);
}
assert.equal(csv('remaining').length, 0);
const drive = json('drive');
assert.deepEqual(drive.errors, []);
assert.deepEqual(drive.results.map((r) => String(r.id)).sort(), replay.map((r) => r.id).sort());
assert(drive.results.every((r) => r.passed && r.progress >= 12 && r.autoRight === 0));
const fronts = json('frontage/summary');
assert(fronts.sharedWalls > 0 && fronts.sharedSweep === fronts.sharedWalls);
assert(fronts.throughSweep > 0 && fronts.throughSweep === fronts.twoOpenEnds);
assert(
  fronts.occupiedSlots === 0 &&
    fronts.paintedSlots > 0 &&
    fronts.paintedSlots === fronts.paintedWithModel &&
    fronts.paintedSlots === fronts.paintedWithScooterBox,
);
assert.equal(json('terrain').all.over2cm, 0);
const hash = json('retention').worldSha256;
const marks = json('mark-summary').stats;
assert.equal(marks.render.missing.length, 0);
assert.equal(marks.extra.duplicateStrips, 0);
assert.equal(marks.yellow.stripsOver5cm, 0);
assert.equal(marks.spacing.over10MM, 0);
assert.equal(marks.backward.drawnReversals, 0);
assert.equal(marks.terrain.allRoadsBelow2cm, 0);
assert(Object.values(marks.contiguous).every(t=>t.all===0));
assert.equal(json('mark-summary').stats.sha256, hash);
assert.equal(json('city').sha256, hash);
assert.equal(json('routes').summary.worldHash, hash);
const position = ({ name, view, night }) => ({ name, view, night });
let photos = 0;
for (const folder of ['service', 'views', 'extra']) {
  const a = json(folder + '/capture', previous),
    b = json(folder + '/capture');
  assert.deepEqual([...a.errors, ...b.errors], []);
  assert.deepEqual(a.results.map(position), b.results.map(position));
  photos += b.results.length;
}
assert.equal(photos, 50);
const fixed = csv('space-regression'),
  summary = json('space-regression');
assert.equal(fixed.length, 529);
assert(fixed.every((r) => r.status === 'retained' && r.oldRefId === r.newGameId));
const masked = csv('spacing').filter(
  (r) => r.category === 'same' && Math.abs(+r.faceDiff) > 2 && Math.abs(+r.gapDiff) < 1,
);
assert.equal(masked.length, summary.currentMasked);
if (log) {
  const cuts = new Map();
  for (const line of read(log, 'utf8').trim().split('\n')) {
    const e = JSON.parse(line);
    if (e.reason === 'clearance') cuts.set(String(e.id), e);
  }
  assert.equal(cuts.size, json('retention').selfCheck.clearanceEvents);
  const rows = masked
    .sort((a, b) => Math.abs(+b.faceDiff) - Math.abs(+a.faceDiff))
    .map((r) => {
      const event = cuts.get(r.gameId);
      const type = summary.newlyMasked.includes(r.id + '/' + r.direction) ? 'new' : 'retained';
      return [
        r.id,
        r.direction,
        r.road,
        r.x,
        r.z,
        type,
        r.gameId,
        r.faceDiff,
        r.edgeDiff,
        r.gapDiff,
        event?.beforeM2 ?? '',
        event?.afterM2 ?? '',
        event?.roads.join(' ') ?? '',
      ];
    });
  save(
    'setback-review',
    [
      'id',
      'direction',
      'road',
      'x',
      'z',
      'cohort',
      'building',
      'faceDiff',
      'edgeDiff',
      'gapDiff',
      'beforeM2',
      'afterM2',
      'osmIds',
    ],
    rows,
  );
  const corners = [...cuts.values()].filter((r) => r.recoveredCorner);
  assert(corners.every((r) => r.afterM2 >= 0.7 * r.beforeM2 - 0.001));
  save(
    'recovered',
    ['building', 'beforeM2', 'afterM2', 'osmIds'],
    corners.map((e) => [e.id, e.beforeM2, e.afterM2, e.roads.join(' ')]),
  );
}
console.log({ photos, drive: drive.results.length, masked: masked.length, hash });
