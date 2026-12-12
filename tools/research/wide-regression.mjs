// node tools/research/wide-regression.mjs <舊圖重新辨識目錄> <新圖目錄>
// 固定舊圖的 >=40m 合格寬路，保留新入樣、退樣與兩筆獨立對照。兩次都用同版 identifyStreet。
import assert from 'node:assert/strict';
import { readFileSync as read, writeFileSync as write } from 'node:fs';
import { join } from 'node:path';

const [previous, current] = process.argv.slice(2);
function load(dir) {
  const [header, ...rows] = read(join(dir, 'wide-vector.csv'), 'utf8').trim().split(/\r?\n/);
  const fields = header.replaceAll('"', '').split(',');
  const items = new Map(JSON.parse(read(join(dir, 'wide-sources.json'))).map((t) => [t.id, t]));
  for (const line of rows) {
    const cells = [...(line + ',').matchAll(/("(?:[^"]|"")*"|[^,]*),/g)].map((m) =>
      m[1].slice(1, -1).replaceAll('""', '"'),
    );
    assert.equal(cells.length, fields.length);
    const v = Object.fromEntries(fields.map((k, i) => [k, cells[i]]));
    const t = items.get(+v.id);
    assert.equal(t.road, v.road);
    assert(!t.metrics);
    t.metrics = v;
  }
  assert.equal(items.size, rows.length);
  return items;
}
const old = load(previous),
  now = load(current);
const rows = [],
  spans = [];
for (const id of new Set([...old.keys(), ...now.keys()])) {
  const a = old.get(id),
    b = now.get(id);
  assert(b, '新圖需保留舊圖 id，請提供 wide-sources.mjs 第四個參數');
  const before = a?.metrics,
    after = b.metrics;
  const group = a?.current ? 'fixed' : a ? 'control' : 'new';
  if (a) assert.equal(a.road, b.road);
  const row = { id, road: b.road, group };
  for (const name of ['raster_status', 'vector_status', 'gov', 'game', 'error', 'left', 'right', 'over_2_stations']) {
    row[name + '_before'] = before?.[name];
    row[name + '_after'] = after[name];
  }
  if (before?.vector_status === 'ok' && after.vector_status === 'ok') {
    assert.equal(before.gov, after.gov);
    row.abs_change = +(Math.abs(+after.error) - Math.abs(+before.error)).toFixed(4);
  }
  rows.push(row);
  if (!a || ![12446, 12471].includes(id)) continue;
  for (const [i, s] of b.sections.entries()) {
    const t = a.sections[i];
    assert.equal(s.d, t.d);
    assert(Math.hypot(s.x - t.x, s.z - t.z) < 0.001);
    function gap(q) {
      const ranges = Object.values(q.ways)
        .filter((w) => w.name === b.road && w.oneway)
        .flatMap((w) => w.ap)
        .sort((l, r) => l[0] - r[0]);
      assert.equal(ranges.length, 2);
      return +(ranges[1][0] - ranges[0][1]).toFixed(4);
    }
    spans.push({ id, ds: s.d, x: s.x, z: s.z, asphalt_gap_before: gap(t), asphalt_gap_after: gap(s) });
  }
}
function save(name, items) {
  const keys = [...new Set(items.flatMap(Object.keys))];
  const quote = (v) => (v == null ? '' : '"' + String(v).replaceAll('"', '""') + '"');
  write(
    join(current, name + '.csv'),
    '\ufeff' + keys.join(',') + '\n' + items.map((r) => keys.map((k) => quote(r[k])).join(',')).join('\n') + '\n',
  );
}
save('wide-regression', rows);
save('dunhua', spans);
const fixed = rows.filter((r) => r.group === 'fixed');
const both = fixed.filter((r) => r.abs_change !== undefined);
console.log({
  fixed: fixed.length,
  both: both.length,
  exited: fixed.filter((r) => r.raster_status_after !== 'ok').map((r) => r.id),
  before: both.filter((r) => Math.abs(r.error_before) > 2).length,
  after: both.filter((r) => Math.abs(r.error_after) > 2).length,
  added: both.filter((r) => Math.abs(r.error_after) > 2 && Math.abs(r.error_before) <= 2).map((r) => r.id),
});
