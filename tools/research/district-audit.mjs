// node tools/research/district-audit.mjs <10A 目錄> <9A profiles.jsonl> <10A profiles.jsonl>
// 只封存實際使用的三站法線。不把名字相近的其他 OSM 路段也列入套用範圍。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { sections } from './section-candidates.mjs';
import { sectionBaselines } from './section-baselines.mjs';

const read = (file) => readFileSync(file, 'utf8');
const baseline = sectionBaselines['9A'].path;
const key = (r) => [r.osmId, ...r.start].join('/');
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
const round = (v) => Math.round(v * 1e4) / 1e4;
const width = ([w, sw]) => w + 2 * sw;
const median = (values) => values.sort((a, b) => a - b)[1];

// 舊版完整 roads 依原始順序序列化後的雜湊。新規則以外的路段仍須與 9A 一致。
const priorRoadsHash = 'f7ea02a620b5b81f61df187322f2ed978d8aa3550f9d4442427def5277a69082';
export function districtLayers(dir, roads) {
  const old = new Map(JSON.parse(read(join(baseline, 'sections.json'))).map((w) => [w.osmId, w.after]));
  const changes = new Map(
    JSON.parse(read(join(dir, 'sections.json')))
      .filter((w) => w.rules.some((p) => p.source))
      .map((w) => [w.osmId, w]),
  );
  const seen = new Set(),
    before = [],
    after = [],
    common = [],
    previous = [],
    expected = [];
  for (const r of roads) {
    const w = changes.get(r.osmId);
    if (!w) {
      previous.push(r);
      expected.push(r);
      common.push(r);
    } else if (!seen.has(r.osmId)) {
      seen.add(r.osmId);
      const original = old.get(r.osmId) ?? [w.before];
      previous.push(...original);
      expected.push(...w.after);
      before.push(...original);
      after.push(...w.after);
    }
  }
  assert.equal(seen.size, changes.size);
  assert.equal(roads.length, expected.length);
  for (const [i, r] of roads.entries()) assert.deepEqual(r, expected[i], '新圖與校正記錄不符 ' + r.osmId);
  assert.equal(createHash('sha256').update(JSON.stringify(previous)).digest('hex'), priorRoadsHash, '無法還原 9A 路網');
  return { common, before, after };
}

function newSections(dir) {
  const old = new Map(
    JSON.parse(read(join(baseline, 'sections.json'))).flatMap((w) => w.rules.map((p) => [key(p), p])),
  );
  assert.equal(old.size, sectionBaselines['9A'].profiles);
  const all = JSON.parse(read(join(dir, 'sections.json')));
  const current = new Map();
  for (const w of all) {
    for (const p of w.rules) {
      assert.equal(p.osmId, w.osmId);
      if (old.has(key(p))) {
        assert.deepEqual(p, old.get(key(p)), '歷史規則異動 ' + key(p));
        old.delete(key(p));
        continue;
      }
      const [id] = p.refs;
      assert.equal(p.refs.length, 1);
      assert(!current.has(id), '重複 R0002 參照 ' + id);
      const r = w.before;
      assert.deepEqual([p.name, !!p.oneway, ...p.before], [r.name, r.oneway, r.width, r.sidewalk]);
      assert.equal(r.highway, p.source.highway);
      assert.equal(r.widthFrom, p.source.widthFrom);
      assert.equal(r.lanes ?? null, p.source.lanes);
      const axis = [...p.start, ...p.source.via, ...p.end];
      const at = r.pts.findIndex((v, i) => i % 2 === 0 && v === p.start[0] && r.pts[i + 1] === p.start[1]);
      assert(at >= 0);
      assert.deepEqual(r.pts.slice(at, at + axis.length), axis);
      const piece = w.after.find((t) => same(t.pts, p.start));
      assert(piece && same(piece.pts.slice(-2), p.end));
      assert.deepEqual([piece.width, piece.sidewalk], p.after);
      if (!p.shift) assert.deepEqual(piece.pts, axis);
      current.set(id, { p, axis });
    }
  }
  assert.equal(old.size, 0);
  return [...current].sort(([a], [b]) => a - b);
}

// 每站從市府中軸沿法向切原路線。正偏移朝左，與 R0002 法向相同。
function project(axis, { dx, dz }, { x, z }) {
  const cuts = [];
  for (let i = 0; i + 3 < axis.length; i += 2) {
    const a = axis[i] / 10 - x,
      b = axis[i + 1] / 10 - z;
    const u = (axis[i + 2] - axis[i]) / 10,
      v = (axis[i + 3] - axis[i + 1]) / 10;
    const len = Math.hypot(u, v),
      dot = dx * u + dz * v;
    if (Math.abs(dot) < 0.95 * len || !len) continue;
    const t = -(a * dx + b * dz) / dot;
    if (t * len >= -0.01 && (t - 1) * len <= 0.01)
      cuts.push({ offset: (a + t * u) * dz - (b + t * v) * dx, facing: Math.abs(dot) / len });
  }
  assert(cuts.length && cuts.length <= 2);
  if (cuts.length === 2) assert(Math.abs(cuts[0].offset - cuts[1].offset) < 0.02);
  return cuts.at(-1);
}

function rows(dir, evidence) {
  const old = sections(read(join(baseline, 'current.csv'))),
    next = sections(read(join(dir, 'current.csv')));
  const changes = newSections(dir);
  assert.equal(evidence.length, changes.length);
  return changes.map(([id, { p, axis }], i) => {
    const a = old.get(id),
      b = next.get(id),
      { before, after } = evidence[i];
    assert(a && b && before.id === id && after.id === id);
    for (const [q, s] of [
      [a, before],
      [b, after],
    ]) {
      assert.equal(s.road, q.road);
      assert.equal(s.district, q.district);
      assert.equal(s.nominal, q.ref_width);
      assert.deepEqual(
        s.samples.map((v) => v.ds),
        [-6, 0, 6],
      );
      assert.equal(median(s.samples.map((v) => v.street[0])), q.street_span);
      assert.equal(median(s.samples.map((v) => v.ref[0])), q.gov_span);
    }
    const spatial = a.road !== p.name && a.road.replaceAll('之', '-') !== p.name.replaceAll('之', '-');
    const offsets = [];
    let len = 0;
    for (let j = 2; j < axis.length; j += 2) len += Math.hypot(axis[j] - axis[j - 2], axis[j + 1] - axis[j - 1]) / 10;
    for (const [j, s] of before.samples.entries()) {
      const t = after.samples[j];
      assert.deepEqual([s.x, s.z, s.ref], [t.x, t.z, t.ref]);
      const { offset, facing } = project(axis, before, s);
      assert(
        Math.abs(offset - s.street[1]) <= 1 && Math.abs(width(p.before) / facing - s.street[0]) <= 1.05,
        id + ' 不符原路幅',
      );
      offsets.push(offset - s.ref[1]);
      if (spatial) assert(facing >= 0.994 && Math.abs(offset - s.ref[1]) <= 1.95);
    }
    if (spatial) {
      assert(!p.oneway && !p.shift && a.ref_width <= 12 && len <= 125);
      assert(['unclassified', 'residential', 'service'].includes(p.source.highway));
    }
    const difference = width(p.after) - width(p.before);
    return {
      id,
      road: a.road,
      district: a.district,
      osmId: p.osmId,
      osmName: p.name,
      spatialOnly: +spatial,
      highway: p.source.highway,
      lengthM: round(len),
      lanes: p.source.lanes,
      oneway: +!!p.oneway,
      shared: +!!p.sharedLane,
      start: p.start.join(' '),
      end: p.end.join(' '),
      action: difference > 0 ? 'widen' : difference < 0 ? 'narrow' : 'shift',
      asphaltBefore: p.before[0],
      walkBefore: p.before[1],
      asphaltAfter: p.after[0],
      walkAfter: p.after[1],
      shiftRight: p.shift ?? 0,
      maxOffsetM: round(Math.max(...offsets.map(Math.abs))),
      nominal: a.ref_width,
      gov: a.gov_span,
      span9A: a.street_span,
      span10A: b.street_span,
      delta9A: a.delta,
      delta10A: b.delta,
      centre9A: a.centre_delta,
      centre10A: b.centre_delta,
      fixed: +(Math.abs(a.delta) > 2 && Math.abs(b.delta) <= 2),
    };
  });
}
function csv(data) {
  const cell = (v) => (typeof v === 'string' ? '"' + v.replaceAll('"', '""') + '"' : (v ?? ''));
  return (
    '\uFEFF' +
    [Object.keys(data[0]).join(','), ...data.map((r) => Object.values(r).map(cell).join(','))].join('\n') +
    '\n'
  );
}
export function verifyDistrict(dir) {
  const data = rows(dir, JSON.parse(read(join(dir, 'stations.json'))));
  assert.equal(read(join(dir, 'district.csv')), csv(data));
  return data;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir, oldFile, newFile] = process.argv.slice(2);
  const changes = newSections(dir);
  function profiles(file) {
    const items = new Map(
      read(file)
        .trim()
        .split(/\r?\n/)
        .map((s) => {
          const p = JSON.parse(s);
          return [p.id, p];
        }),
    );
    return changes.map(([id]) => {
      const { road, district, dx, dz, nominal, samples } = items.get(id);
      return {
        id,
        road,
        district,
        dx,
        dz,
        nominal,
        samples: samples.map(({ ds, x, z, street, ref }) => ({ ds, x, z, street, ref })),
      };
    });
  }
  const next = profiles(newFile);
  const evidence = profiles(oldFile).map((before, i) => ({ before, after: next[i] }));
  const data = rows(dir, evidence);
  writeFileSync(join(dir, 'district.csv'), csv(data));
  writeFileSync(join(dir, 'stations.json'), JSON.stringify(evidence) + '\n');
  console.log('三站覆核', verifyDistrict(dir).length);
}
