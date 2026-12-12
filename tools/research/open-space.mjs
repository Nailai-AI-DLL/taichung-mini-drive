// Node 22: node --import tsx tools/research/open-space.mjs <out-dir> [public/map]
// Ground decoration only. A parking aisle is a centreline, never evidence of stalls or a parcel.
// Keep the input map and street graph immutable. No fetching or release step is involved.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Flatbush from 'flatbush';
import earcut from 'earcut';
import { difference, intersection, setPrecision, union } from 'polyclip-ts';
import { lonLatToWorld } from '../../src/map/projection.ts';
import { areaCentroid, pointInPolygon, signedArea } from '../../src/world/gen/geom.ts';
import { offsetLine, cumLength } from '../../src/world/gen/polyline.ts';
import { SCOOTER_SLOT, SCOOTER_LEN, TREE_HIT_R, SIGNAL_HIT_R, LIGHT_HIT_R } from '../../src/config/furniture.ts';
import { BAR_LEN } from '../../src/config/street.ts';

const [out, root = 'public/map'] = process.argv.slice(2);
assert(out, 'Usage: node --import tsx tools/research/open-space.mjs <out-dir> [public/map]');
const dir = existsSync(join(root, 'index.json')) ? root : join(root, 'range-a');
const hashes = {};
function read(path, name) {
  const data = readFileSync(path);
  hashes[name] = createHash('sha256').update(data).digest('hex');
  return JSON.parse(data);
}
const { meta } = read(join(dir, 'index.json'), 'index');
const map = read(join(dir, 'world.json'), 'world');
const { builtAt, osmTimestamp, origin, bounds } = meta;
const osm = read('data/osm/raw/range-a/range-a_area.json', 'osm');
assert.equal(meta.area, 'range-a');
assert.deepEqual(map.meta, meta);
assert.equal(osm.osm3s.timestamp_osm_base, osmTimestamp);
const [minX, minZ, maxX, maxZ] = bounds;
const limit = [
  [
    [minX, minZ],
    [maxX, minZ],
    [maxX, maxZ],
    [minX, maxZ],
  ],
];
const round = (n) => Math.round(n * 100) / 100;
const unpack = (q) => Array.from({ length: q.length / 2 }, (_, i) => [q[2 * i] / 10, q[2 * i + 1] / 10]);
const area = (rings) => rings.reduce((s, r, i) => s + (i ? -1 : 1) * Math.abs(signedArea(r)), 0);
const total = (polys) => polys.reduce((s, p) => s + area(p), 0);
const same = (a, b) => a[0] === b[0] && a[1] === b[1];
function box(r) {
  let x = Infinity,
    z = Infinity,
    X = -Infinity,
    Z = -Infinity;
  for (const [u, v] of r) {
    x = Math.min(x, u);
    z = Math.min(z, v);
    X = Math.max(X, u);
    Z = Math.max(Z, v);
  }
  return [x, z, X, Z];
}
const overlap = ([a, b, c, d], [x, y, u, v]) => a <= u && c >= x && b <= v && d >= y;
const side = ([x, z], [a, b], [c, d]) => (a - x) * (d - z) - (b - z) * (c - x);
// Cheap conservative rejection of disjoint shapes inside a long diagonal bounding box.
// All actual clipping (including holes) is done by polyclip, never by sampling.
function touches(a, b) {
  if (pointInPolygon(a[0], b) || pointInPolygon(b[0], a)) return true;
  for (let i = 0, k = a.length - 1; i < a.length; k = i++) {
    const p = a[k],
      q = a[i];
    for (let j = 0, h = b.length - 1; j < b.length; h = j++) {
      const u = b[h],
        v = b[j];
      if (
        Math.min(p[0], q[0]) > Math.max(u[0], v[0]) ||
        Math.max(p[0], q[0]) < Math.min(u[0], v[0]) ||
        Math.min(p[1], q[1]) > Math.max(u[1], v[1]) ||
        Math.max(p[1], q[1]) < Math.min(u[1], v[1])
      )
        continue;
      if (side(p, q, u) * side(p, q, v) <= 0 && side(u, v, p) * side(u, v, q) <= 0) return true;
    }
  }
  return false;
}

const masks = [];
function obstacle(r, green = false) {
  if (r.length >= 3) masks.push({ r, green });
}
function square(x, z, h) {
  obstacle([
    [x - h, z - h],
    [x + h, z - h],
    [x + h, z + h],
    [x - h, z + h],
  ]);
}
function strip([x, z], [X, Z], half, cap = half) {
  const l = Math.hypot(X - x, Z - z);
  if (!l) return;
  const u = (X - x) / l,
    v = (Z - z) / l;
  obstacle([
    [x - u * cap - v * half, z - v * cap + u * half],
    [X + u * cap - v * half, Z + v * cap + u * half],
    [X + u * cap + v * half, Z + v * cap - u * half],
    [x - u * cap + v * half, z - v * cap - u * half],
  ]);
}
function corridor(q, h) {
  const p = unpack(q);
  for (let i = 1; i < p.length; i++) strip(p[i - 1], p[i], h + 0.12);
}
// Conservative ground masks. Reserve full sidewalks and both projected ends even for split roads.
// Do not use courtyards, sunken landmarks, service roads or bridge projections as available land.
for (const b of map.buildings) obstacle(unpack(b.rings[0]));
for (const l of map.landmarks) for (const r of l.rings) obstacle(unpack(r).map(([x, z]) => [x + l.x, z + l.z]));
for (const r of map.roads) corridor(r.pts, r.width / 2 + r.sidewalk);
for (const w of map.waterways) corridor(w.pts, w.w / 2);
for (const a of map.areas) obstacle(unpack(a.ring), a.k === 0);
for (const v of map.verges ?? []) obstacle(unpack(v.ring));
for (const j of map.street.junctions ?? []) obstacle(unpack(j));
for (const m of map.street.medians) corridor(m.pts, Math.max(...m.ws) / 20 + 0.4);
for (const c of map.street.crosswalks) {
  const [x, z] = c.p.map((v) => v / 10),
    d = c.h / 10,
    dx = Math.cos(c.v / 1000) * d,
    dz = Math.sin(c.v / 1000) * d;
  strip([x - dx, z - dz], [x + dx, z + dz], BAR_LEN / 2 + 0.2);
}
const f = map.furniture;
for (const [a, n, h] of [
  [f.trees, 3, TREE_HIT_R],
  [f.lights, 3, LIGHT_HIT_R],
  [f.signals, 4, SIGNAL_HIT_R],
  [f.busStops, 4, 2.15],
]) {
  for (let i = 0; i < a.length; i += n) square(a[i] / 10, a[i + 1] / 10, h + 0.12);
}
for (let i = 0; i < f.scooters.length; i += 5) {
  const a = f.scooters,
    x = a[i] / 10,
    z = a[i + 1] / 10,
    t = a[i + 2] / 1000,
    l = (a[i + 3] - 1) * SCOOTER_SLOT;
  strip([x, z], [x + l * Math.cos(t), z + l * Math.sin(t)], SCOOTER_LEN / 2 + 0.1, SCOOTER_SLOT / 2 + 0.1);
}
const tree = new Flatbush(masks.length);
for (const { r } of masks) tree.add(...box(r));
tree.finish();

const active = new Set(map.roads.map((r) => r.osmId)),
  activeNodes = new Set(),
  crossings = new Set(),
  relationMembers = new Set();
for (const e of osm.elements) {
  if (e.type === 'relation' && e.tags?.type === 'multipolygon') {
    for (const m of e.members ?? []) if (m.type === 'way') relationMembers.add(m.ref);
  }
  if (e.type !== 'way') continue;
  if (active.has(e.id)) for (const n of e.nodes) activeNodes.add(n);
  if (e.tags?.footway === 'crossing' || e.tags?.crossing) for (const n of e.nodes) crossings.add(n);
}
function candidate(e) {
  if (e.type !== 'way' || !e.geometry || !e.nodes || !e.tags || active.has(e.id) || relationMembers.has(e.id)) return;
  const t = e.tags;
  if (
    t.building ||
    t.construction ||
    t.indoor ||
    t.covered ||
    t.tunnel ||
    t.bridge ||
    (t.location && t.location !== 'surface') ||
    (t.layer && t.layer !== '0') ||
    (t.level && t.level !== '0') ||
    (t.access && !['yes', 'permissive'].includes(t.access))
  )
    return;
  const closed = e.nodes[0] === e.nodes.at(-1);
  if (t.landuse === 'greenfield' && t.natural === 'scrub' && closed) return 'scrub';
  if (
    t.highway === 'service' &&
    t.service === 'parking_aisle' &&
    t.area !== 'yes' &&
    [t.motor_vehicle, t.vehicle, t.motorcar].every((v) => !v || v === 'yes') &&
    e.nodes.some((n) => activeNodes.has(n))
  )
    return 'parking';
  if (
    !['pedestrian', 'footway'].includes(t.highway) ||
    t.crossing ||
    t.footway ||
    (t.foot && !['yes', 'designated', 'permissive'].includes(t.foot))
  )
    return;
  if (t.area === 'yes' && closed) return e.nodes.some((n) => crossings.has(n)) ? 'corner' : 'plaza';
  if (!t.area && !['wood', 'glass', 'rope', 'stepping_stones'].includes(t.surface)) return 'path';
}
const sources = [];
for (const e of osm.elements) {
  const kind = candidate(e);
  if (!kind) continue;
  const p = e.geometry
    .map((q) => lonLatToWorld(q.lon, q.lat, origin).map(round))
    .filter((a, i, v) => !i || !same(a, v[i - 1]));
  if (p.length < 2 || !overlap(box(p), bounds)) continue;
  const line = kind === 'path' || kind === 'parking';
  if (!line && same(p[0], p.at(-1))) p.pop();
  if (!line && p.length < 3) continue;
  const length = line ? cumLength(p).at(-1) : 0;
  const width = kind === 'path' ? 1.6 : kind === 'parking' ? 3.5 : 0;
  // Clip lower-priority paths at the boundaries of previously retained surfaces.
  const rank = !line ? 0 : e.tags.surface ? 1 : kind === 'parking' ? 2 : 3;
  sources.push({
    osmId: e.id,
    kind,
    surface: e.tags.surface ?? '',
    name: e.tags.name ?? '',
    line,
    width,
    length,
    p,
    rank,
  });
}
sources.sort((a, b) => a.rank - b.rank || b.length - a.length || a.osmId - b.osmId);

function ribbon(p, w) {
  const closed = same(p[0], p.at(-1));
  const points = closed ? [p.at(-2), ...p, p[1]] : p;
  const edge = (d) =>
    offsetLine(points, d)
      .slice(closed ? 1 : 0, closed ? -1 : undefined)
      .map((q) => q.map(round));
  const a = edge(w / 2),
    b = edge(-w / 2);
  const strips = a.slice(1).map((q, i) => [[a[i], q, b[i + 1], b[i]]]);
  return union(strips);
}
const patches = [],
  used = [],
  logs = [];
setPrecision(1e-8);
function generate(source, log) {
  const { p, kind, width, line, osmId } = source;
  if (line && source.length < 5) return 'short';
  let polys = line ? ribbon(p, width) : union([p]);
  log.inputM2 = round(total(polys));
  polys = intersection(polys, limit);
  if (!polys.length) return 'outside';
  const cuts = [],
    green = [];
  const boundsList = polys.map((r) => box(r[0]));
  const hits = new Set(boundsList.flatMap((b) => tree.search(...b)));
  for (const i of hits) {
    const { r, green: isGreen } = masks[i];
    if (isGreen && !['path', 'parking'].includes(kind)) continue;
    if (!polys.some((q) => touches(q[0], r))) continue;
    (isGreen ? green : cuts).push([r]);
  }
  if (kind === 'path') {
    if (!green.length) return 'outsideGreen';
    polys = intersection(polys, union(green));
  } else if (kind === 'parking') cuts.push(...green);
  for (const b of used)
    if (boundsList.some((r) => overlap(b.box, r)) && polys.some((q) => touches(q[0], b.rings[0]))) cuts.push(b.rings);
  if (!polys.length) return 'outsideGreen';
  if (cuts.length) polys = difference(polys, ...cuts);
  const threshold = kind === 'parking' ? 50 : kind === 'path' ? 10 : 20;
  const keep = polys.filter((q) => area(q) >= threshold).map((q) => q.map((r) => r.slice(0, -1)));
  if (!keep.length) return 'clipped';
  const parts = keep.map((r) => [osmId, kind, r]);
  const size = Buffer.byteLength(JSON.stringify(parts)) - 1;
  patches.push(...parts);
  for (const rings of keep) used.push({ rings, box: box(rings[0]) });
  const [x, z] = areaCentroid(keep[0][0]);
  Object.assign(log, {
    parts: keep.length,
    holes: keep.reduce((n, r) => n + r.length - 1, 0),
    keptM2: round(total(keep)),
    x: round(x),
    z: round(z),
    bytes: size,
  });
  return 'kept';
}
for (const s of sources) {
  const log = {
    osmId: s.osmId,
    kind: s.kind,
    surface: s.surface,
    name: s.name,
    status: '',
    widthM: s.width,
    lengthM: round(s.length),
    inputM2: null,
    parts: 0,
    holes: 0,
    keptM2: 0,
    x: null,
    z: null,
    bytes: 0,
  };
  logs.push(log);
  log.status = generate(s, log);
  if (logs.length % 300 === 0)
    console.error(logs.length + '/' + sources.length, 'candidates,', patches.length, 'patches');
}

const output = JSON.stringify({ builtAt, osmTimestamp, patches }) + '\n';
const outputBytes = Buffer.byteLength(output);
const byKind = {};
let vertices = 0,
  holes = 0,
  maxOverlap = 0,
  maxObstacle = 0,
  maxOffGreen = 0,
  maxTriangulationError = 0,
  triangles = 0;
for (const kind of ['plaza', 'corner', 'scrub', 'parking', 'path']) {
  const rows = logs.filter((r) => r.kind === kind),
    retained = rows.filter((r) => r.status === 'kept');
  assert(retained.length, 'missing class ' + kind);
  const pieces = patches.filter((p) => p[1] === kind).map((p) => p[2]);
  byKind[kind] = {
    candidates: rows.length,
    sources: retained.length,
    taggedSurface: retained.filter((r) => r.surface).length,
    parts: pieces.length,
    netM2: round(total(pieces)),
    holes: pieces.reduce((n, p) => n + p.length - 1, 0),
    status: Object.fromEntries(Object.entries(Object.groupBy(rows, (r) => r.status)).map(([k, v]) => [k, v.length])),
  };
}
for (let i = 0; i < used.length; i++) {
  const { rings, box: b } = used[i];
  assert(area(rings) > 0);
  const flat = [],
    starts = [];
  for (const r of rings) {
    assert(
      r.length >= 3 && !same(r[0], r.at(-1)) && r.every(([x, z]) => x >= minX && x <= maxX && z >= minZ && z <= maxZ),
    );
    if (flat.length) starts.push(flat.length);
    flat.push(...r);
    vertices += r.length;
  }
  const ix = earcut(flat.flat(), starts);
  let meshArea = 0;
  for (let j = 0; j < ix.length; j += 3)
    meshArea += Math.abs(signedArea([flat[ix[j]], flat[ix[j + 1]], flat[ix[j + 2]]]));
  triangles += ix.length / 3;
  maxTriangulationError = Math.max(maxTriangulationError, Math.abs(area(rings) - meshArea));
  holes += rings.length - 1;
  const prior = used.slice(0, i).filter((v) => overlap(b, v.box) && touches(rings[0], v.rings[0]));
  for (const v of prior) maxOverlap = Math.max(maxOverlap, total(intersection(rings, v.rings)));
  // Requery final boundaries and check the opposite boolean operation on the retained polygons.
  const kind = patches[i][1],
    cuts = [],
    green = [];
  for (const id of tree.search(...b)) {
    const { r, green: g } = masks[id];
    if (g && kind !== 'parking' && kind !== 'path') continue;
    if (touches(rings[0], r)) (g && kind === 'path' ? green : cuts).push([r]);
  }
  if (cuts.length) maxObstacle = Math.max(maxObstacle, total(intersection(rings, union(cuts))));
  if (kind === 'path') maxOffGreen = Math.max(maxOffGreen, total(difference(rings, ...green)));
}
assert(maxOverlap < 1e-5, 'intersecting patches ' + maxOverlap);
assert(maxObstacle < 1e-5, 'overlap with obstacle ' + maxObstacle);
assert(maxOffGreen < 1e-5, 'path outside green area ' + maxOffGreen);
assert(maxTriangulationError < 1e-5, 'triangulation error ' + maxTriangulationError);
const summary = {
  builtAt,
  osmTimestamp,
  hashes,
  outputBytes,
  sha256: createHash('sha256').update(output).digest('hex'),
  sources: logs.filter((r) => r.status === 'kept').length,
  patches: patches.length,
  vertices,
  holes,
  maxOverlapM2: maxOverlap,
  maxObstacleM2: maxObstacle,
  maxOffGreenM2: maxOffGreen,
  maxTriangulationErrorM2: maxTriangulationError,
  triangles,
  netM2: round(total(used.map((b) => b.rings))),
  byKind,
  method: {
    source:
      'OpenStreetMap contributors (ODbL), range-a_area.json。只使用有幾何的 way，排除多邊形關係成員、限制進入、非地面及室內物件。',
    surfaces:
      'plaza 是標示 area=yes 的步行面，與穿越道共節點者列為 corner。scrub 同時需有 greenfield 與 scrub。停車通道需與遊戲原有道路共節點。步道限於遊戲綠地內。',
    units: '世界公尺。線狀停車通道及步道以 3.5、1.6 m 示意。座標為首片面積重心，可能落在凹口或孔內。面積扣除孔洞。',
    exclusions:
      '裁去建物外環、地標、水、球場、道路含步道及端部、路口、分隔、穿越道、沿街家具及已收面。停車通道另排除綠地。未納入動態車流或執行期門廊。',
    limits:
      '僅供地表分材，不表示地籍、實際可通行權、車格數、鋪面材質或現場測量。全數評估合格候選，重疊處優先保留面、有材質標記的線、停車通道和長線。',
  },
};
mkdirSync(out, { recursive: true });
const cell = (v) => (/[",\r\n]/.test(v ?? '') ? '"' + String(v).replaceAll('"', '""') + '"' : (v ?? ''));
writeFileSync(join(out, 'open-space.json'), output);
writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
writeFileSync(
  join(out, 'sources.csv'),
  '\ufeff' +
    [Object.keys(logs[0]).join(','), ...logs.map((r) => Object.values(r).map(cell).join(','))].join('\n') +
    '\n',
);
console.table(byKind);
console.log({ outputBytes, vertices, holes, maxOverlap });
