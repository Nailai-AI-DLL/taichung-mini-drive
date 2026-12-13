// node --import tsx tools/research/land-cover.mjs <out> [data/osm/raw/range-a/range-a_surfaces.json] [public/map]
// © OpenStreetMap contributors (ODbL). Source data stay outside Git. Rebuild instructions in 10D.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { difference, intersection, union, setPrecision } from 'polyclip-ts';
import Flatbush from 'flatbush';
import earcut from 'earcut';
import { signedArea, areaCentroid } from '../../src/world/gen/geom.ts';
import { lonLatToWorld } from '../../src/map/projection.ts';
import { groundUse, boundaries, order } from './land-cover-source.mjs';
const [out, input = 'data/osm/raw/range-a/range-a_surfaces.json', map = 'public/map'] = process.argv.slice(2);
assert(out);
mkdirSync(out, { recursive: true });
const read = (f) => JSON.parse(readFileSync(f));
const sha = (data) => createHash('sha256').update(data).digest('hex');
const query = readFileSync('tools/map-build/queries/range_a_surfaces.overpassql', 'utf8');
const index = readFileSync(join(map, 'range-a/index.json'));
const { meta, landmarks } = JSON.parse(index);
const { bounds, origin, osmTimestamp, builtAt } = meta;
const [x, z, X, Z] = bounds;
const limit = [
  [
    [x, z],
    [X, z],
    [X, Z],
    [x, Z],
  ],
];
assert.equal(query.match(/\[date:"([^"]+)"\]/)?.[1], osmTimestamp, '請同步指定 OSM 快照時間');
const src = read(input);
assert(!src.remark && src.elements.length > 0 && src.osm3s.timestamp_osm_base >= osmTimestamp);
const original = read('data/osm/raw/range-a/range-a_area.json');
assert.equal(original.osm3s.timestamp_osm_base, osmTimestamp);
const idOf = (e) => e.type[0] + e.id;
const ref = new Map(original.elements.map((e) => [idOf(e), e]));
const common = src.elements.filter((e) => e.type === 'way' && ref.has(idOf(e)));
for (const e of common)
  assert.deepEqual(e.geometry, ref.get(idOf(e)).geometry, '兩次資料中相同 way 的座標不同 ' + e.id);
const round = (n) => Math.round(n * 1000) / 1000;
const point = (p) => lonLatToWorld(p.lon, p.lat, origin).map(round);
const area = (rs) => rs.reduce((sum, r, i) => sum + (i ? -1 : 1) * Math.abs(signedArea(r)), 0);
const size = (ps) => ps.reduce((s, p) => s + area(p), 0);
function box(poly) {
  const xs = poly[0].map((p) => p[0]),
    zs = poly[0].map((p) => p[1]);
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
}
const reserved = (landmarks ?? []).flatMap((l) =>
  l.rings.map((r) => [Array.from({ length: r.length / 2 }, (_, i) => [l.x + r[2 * i] / 10, l.z + r[2 * i + 1] / 10])]),
);
const summary = {
  attribution: '© OpenStreetMap contributors, ODbL',
  osmTimestamp,
  builtAt,
  bounds,
  origin,
  servedBase: src.osm3s.timestamp_osm_base,
  sha256: {
    query: sha(query),
    raw: sha(readFileSync(input)),
    elements: sha(JSON.stringify(src.elements)),
    index: sha(index),
  },
  commonWays: common.length,
  source: src.elements.length,
  excluded: {},
  landmarkRings: reserved.length,
  sources: 0,
  ways: 0,
  relations: 0,
  polygons: 0,
  holes: 0,
  coveredM2: 0,
  categories: {},
};
const skip = (reason) => {
  summary.excluded[reason] = (summary.excluded[reason] ?? 0) + 1;
};
const pending = [];
setPrecision(1e-8);
for (const e of src.elements) {
  const kind = groundUse(e.tags);
  if (!kind) {
    skip('tags');
    continue;
  }
  const rings = boundaries(e);
  if (!rings) {
    skip('open');
    continue;
  }
  const id = idOf(e);
  let shapes = union(rings.outer.map((r) => [r.map(point)]));
  if (rings.inner.length) shapes = difference(shapes, ...rings.inner.map((r) => [r.map(point)]));
  shapes = intersection(shapes, limit);
  if (!shapes.length) {
    skip('outside');
    continue;
  }
  for (const poly of shapes) pending.push({ id, kind, poly, box: box(poly), area: area(poly) });
}
pending.sort(
  (a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.area - b.area || a.id.localeCompare(b.id, 'en'),
);
const masks = reserved.map((poly) => ({ poly, box: box(poly) })).concat(pending);
const indexTree = new Flatbush(masks.length);
for (const m of masks) indexTree.add(...m.box);
indexTree.finish();
const patches = [],
  audit = [],
  seen = new Set();
for (const [i, entry] of pending.entries()) {
  const { id, kind, poly } = entry;
  // 先承認明確的停車場、工地等小區，才填校園及工業區等大外框。保留地標及所有內環。
  const cuts = indexTree
    .search(...entry.box)
    .filter((j) => j < reserved.length + i)
    .sort((a, b) => a - b)
    .map((j) => masks[j].poly);
  const parts = cuts.length ? difference(poly, ...cuts) : [poly];
  for (const part of parts) {
    if (area(part) < 8) continue;
    const rings = part.map((r) => r.slice(0, -1).map((q) => q.map(round)));
    const holes = [];
    const flat = [];
    for (const ring of rings) {
      if (flat.length) holes.push(flat.length / 2);
      flat.push(...ring.flat());
    }
    const tri = earcut(flat, holes);
    let sum = 0;
    for (let j = 0; j < tri.length; j += 3) {
      const r = tri.slice(j, j + 3).map((k) => [flat[k * 2], flat[k * 2 + 1]]);
      sum += Math.abs(signedArea(r));
    }
    const a = area(rings);
    assert(Math.abs(a - sum) < 0.05, '面積不符 ' + id + ' ' + a + ' ' + sum);
    patches.push([id, kind, rings]);
    const g = (summary.categories[kind] ??= { sources: 0, polygons: 0, m2: 0 });
    if (!seen.has(id)) {
      seen.add(id);
      g.sources++;
      summary.sources++;
      if (id[0] === 'w') summary.ways++;
      else summary.relations++;
    }
    summary.polygons++;
    summary.holes += rings.length - 1;
    summary.coveredM2 += a;
    g.polygons++;
    g.m2 += a;
    audit.push({ id, kind, m2: round(a), point: areaCentroid(rings[0]).map(round), bounds: box(rings) });
  }
}
summary.excluded.occludedOrTiny = new Set(pending.filter((p) => !seen.has(p.id)).map((p) => p.id)).size;
assert.equal(summary.sources + Object.values(summary.excluded).reduce((a, b) => a + b, 0), summary.source);
summary.coveredM2 = round(summary.coveredM2);
for (const g of Object.values(summary.categories)) g.m2 = round(g.m2);
const data = JSON.stringify({ builtAt, osmTimestamp, origin, bounds, patches }) + '\n';
summary.sha256.derived = sha(data);
writeFileSync(join(out, 'land-cover.json'), data);
writeFileSync(join(out, 'land-inventory.json'), JSON.stringify(summary, null, 2) + '\n');
writeFileSync(join(out, 'sources.json'), JSON.stringify(audit) + '\n');
console.log(summary);
