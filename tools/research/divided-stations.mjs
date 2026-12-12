// node tools/research/divided-stations.mjs <6C-2 目錄> <新版目錄>
// 三站用同一條市府法線。斷面總寬合格仍可能漏掉側道，因此也比對各幅方向、車道數與分隔島。
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const [base, out] = process.argv.slice(2);
assert(base && out && resolve(base) !== resolve(out));
const read = (dir) => new Map(JSON.parse(readFileSync(join(dir, 'wide-sources.json'))).map((t) => [t.id, t]));
const a = read(base),
  b = read(out);
const width = (range) => range[1] - range[0];
const layout = (section) =>
  Object.entries(section.ways)
    .map(([id, r]) => [+id, r.oneway, r.lanes])
    .sort((x, y) => x[0] - y[0]);
const targets = [4089, 6645, 11621, 11897, 96983, 100160, 100213];
const rows = [];
for (const id of [...targets, 2989, 12267]) {
  const old = a.get(id),
    current = b.get(id);
  assert.deepEqual(
    old.sections.map((s) => s.d),
    [-6, 0, 6],
  );
  assert.equal(current.sections.length, 3);
  for (const [i, t] of current.sections.entries()) {
    const s = old.sections[i];
    for (const key of ['x', 'z', 'd', 'reference']) assert.deepEqual(t[key], s[key], id + ' 測線改變');
    assert.deepEqual(layout(t), layout(s), id + ' 道路或車道組成改變');
    // 臺灣大道外幅收窄後，側道間原本被併入柏油的間隙可恢復分隔。逐站確認舊島仍在，
    // 新增島完全落在兩條柏油帶中間，且沒有侵入任一幅。
    if (id === 96983) {
      assert.deepEqual(t.med.slice(0, -1), s.med);
      const [l, r] = t.med.at(-1);
      assert(l > 0 && r - l > 1.5 && l >= t.ap.at(-2)[1] && r <= t.ap.at(-1)[0]);
    } else assert.equal(t.med.length, s.med.length, id + ' 分隔島數量改變');
    const ref = width(t.reference),
      before = width(s.street),
      after = width(t.street);
    const kind = targets.includes(id) ? 'target' : 'neighbor';
    const abs = Math.abs(after - ref);
    assert(abs <= 2 && (kind === 'neighbor' || abs < Math.abs(before - ref)), id + ' 寬差超標 ' + t.d);
    rows.push({
      id,
      road: current.road,
      kind,
      station: t.d,
      x: t.x,
      z: t.z,
      ref,
      before,
      after,
      errorBefore: before - ref,
      errorAfter: after - ref,
      oldMedians: s.med.length,
      medians: t.med.length,
      ways: layout(t)
        .map((r) => r[0])
        .join(' '),
    });
  }
}
const quote = (x) => (typeof x === 'number' ? +x.toFixed(4) : '"' + x.replaceAll('"', '""') + '"');
writeFileSync(
  join(out, 'divided-stations.csv'),
  '\ufeff' +
    [Object.keys(rows[0]).join(','), ...rows.map((row) => Object.values(row).map(quote).join(','))].join('\n') +
    '\n',
);
console.log('全數通過', rows.length);
