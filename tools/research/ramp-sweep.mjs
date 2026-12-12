// node --import tsx tools/research/ramp-sweep.mjs <out-dir> [public/map/range-a]
// 固定 9A 未開放的 175 段。僅為新增開放段生成實際碰撞網格，沿道路軸逐站量測。
// 不模擬懸吊、方向盤或轉彎掃掠，接點兩側依各自切線分別檢查。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import R from '@dimforge/rapier3d-compat';
import { isInterchangeRampWay } from '../../src/map/elevated.ts';
import { wayPointY } from '../../src/map/road-index.ts';
import { applyWorldTile, parseTileKey, distToTile, ensureTerrainChunks } from '../../src/map/tiles.ts';
import { buildChunk, colliderMeshes, decodeWorld, furnitureCollision } from '../../src/world/chunks.ts';
import { GridElevationSampler, sunkHolesOf } from '../../src/world/surface.ts';
import {
  addStaticTrimesh,
  addStaticRoadDeck,
  addStaticFurniture,
  createPhysicsWorld,
} from '../../src/physics/world.ts';
import { DEFAULT_PARAMS } from '../../src/vehicle/params.ts';

const [out, root = 'public/map/range-a'] = process.argv.slice(2);
assert(out, '請提供輸出目錄');
const load = (name) => readFileSync(join(root, name + '.json'));
const raw = load('index'),
  index = JSON.parse(raw),
  grid = JSON.parse(load('elevation'));
const dtm = new GridElevationSampler({ ...grid, heights: grid.heights.map((v) => v / (grid.quant ?? 1)) });
const original = index.roads.filter((r) => isInterchangeRampWay(r.highway, r.name) && !r.name?.includes('太原交流道'));
assert.equal(original.length, 175, '請核對 9A 原有未開放匝道母體');
assert.equal(new Set(original.map((r) => r.osmId)).size, original.length);
const world = decodeWorld(index, dtm);
world.elevation = dtm;
ensureTerrainChunks(world);
// 使用真正解碼的可玩路網，避免以建圖時名稱開關代替執行期整組接點驗證。
const originalIDs = new Set(original.map((r) => r.osmId));
const ramps = world.roads.filter((r) => originalIDs.has(r.osmId));
const newIDs = new Set(ramps.map((r) => r.osmId));
assert.equal(ramps.length, newIDs.size);
const round = (x) => +x.toFixed(4);
const last = (r) => r.points.length / 2 - 1;
const point = (r, i) => ({ x: r.points[i * 2], z: r.points[i * 2 + 1], y: wayPointY(r, i) });
const distance = (a, b) => Math.hypot(b.x - a.x, b.z - a.z);
const lengths = new Map();
for (const r of original) {
  let len = 0;
  for (let i = 2; i < r.pts.length; i += 2)
    len += Math.hypot(r.pts[i] - r.pts[i - 2], r.pts[i + 1] - r.pts[i - 1]) / 10;
  lengths.set(r.osmId, round(len));
}

// 同 Traffic 的節點桶，再限制實際高度差及轉角。接入支路不略過可選出口。
const key = (p) => [Math.round(p.x * 10), Math.round(p.z * 10), Math.round(p.y / 2)].join(',');
const nodes = new Map();
for (const r of ramps) for (const i of [0, last(r)]) nodes.set(key(point(r, i)), []);
for (const r of world.roads) for (let i = 0; i <= last(r); i++) nodes.get(key(point(r, i)))?.push({ r, i });
function links(road, end) {
  const i = end ? last(road) : 0,
    sign = end ? 1 : -1;
  const a = point(road, i),
    b = point(road, i - sign),
    links = [];
  for (const { r, i: j } of nodes.get(key(a))) {
    if (r === road) continue;
    for (const direction of r.oneway ? [1] : [1, -1]) {
      const step = direction * sign,
        k = j + step;
      if (k < 0 || k > last(r)) continue;
      const c = point(r, j),
        d = point(r, k),
        dy = c.y - a.y;
      if (Math.abs(dy) > 0.1 || distance(c, d) < 0.01) continue;
      const turn =
        (Math.acos(
          Math.max(
            -1,
            Math.min(1, ((a.x - b.x) * (d.x - c.x) + (a.z - b.z) * (d.z - c.z)) / (distance(a, b) * distance(c, d))),
          ),
        ) *
          180) /
        Math.PI;
      if (turn < 145) links.push({ r, j, step, turn: round(turn), dy: round(dy) });
    }
  }
  return links.sort((a, b) => a.turn - b.turn || a.r.osmId - b.r.osmId);
}

const reach = 20,
  offsets = [0, -0.35, 0.35];
const space = ramps.flatMap((r) => Array.from({ length: last(r) + 1 }, (_, i) => point(r, i)));
const margin = reach + 16;
for (const k of index.tiles) {
  const [tx, tz] = parseTileKey(k);
  if (space.some((p) => distToTile(tx, tz, p.x, p.z, index.tileSize) <= margin * Math.SQRT2))
    applyWorldTile(world, JSON.parse(load('tiles/' + k)), index.tileSize);
}
await R.init();
const pw = createPhysicsWorld(R, index.meta.bounds, true, dtm.range),
  labels = new Map();
function tag(body, name) {
  if (body) labels.set(body.handle, name);
}
const label = (collider) => labels.get(collider.parent()?.handle) ?? 'boundary';
const holes = sunkHolesOf(index.landmarks);
for (const c of world.chunks.values()) {
  const r = c.rect;
  if (
    !space.some(
      (p) => p.x >= r.minX - margin && p.x <= r.maxX + margin && p.z >= r.minZ - margin && p.z <= r.maxZ + margin,
    )
  )
    continue;
  const m = buildChunk(c, true, dtm, holes, index.meta.bounds);
  for (const s of colliderMeshes(m))
    tag(
      addStaticTrimesh(pw, s.position, s.index),
      s === m.roadBarrier ? 'barrier' : s === m.buildings ? 'building' : 'landmark',
    );
  if (m.terrain) tag(addStaticRoadDeck(pw, m.terrain.position, m.terrain.index), 'terrain');
  if (m.roadDeckCollision?.length) tag(addStaticRoadDeck(pw, m.roadDeck.position, m.roadDeckCollision), 'deck');
  tag(addStaticFurniture(pw, furnitureCollision(c, dtm)), 'furniture');
}
pw.world.step();
const [halfLen, , halfWidth] = DEFAULT_PARAMS.halfExtents;
const halfHeight = 0.55,
  lift = 0.92;
const box = new R.Cuboid(halfWidth, halfHeight, halfLen);
const hits = [],
  scans = [];
// 射線僅接受橋板與地形。找最接近設計高程的面，避免取上層橋面來遮蔽侵入車身的板。
function support(x, z, expected) {
  const ray = new R.Ray({ x, y: expected + 1.25, z }, { x: 0, y: -1, z: 0 });
  let best;
  pw.world.intersectionsWithRay(
    ray,
    2.5,
    false,
    (hit) => {
      const y = expected + 1.25 - hit.timeOfImpact;
      if (best === undefined || Math.abs(y - expected) < Math.abs(best - expected)) best = y;
      return true;
    },
    undefined,
    undefined,
    undefined,
    undefined,
    (c) => ['deck', 'terrain'].includes(label(c)),
  );
  return best;
}

function scan(owner, part, r, i, step, signed, limit, offset) {
  let length = 0,
    samples = 0,
    blocked = 0,
    missing = 0,
    maxHeightError = 0;
  for (let j = i + step; j >= 0 && j <= last(r) && length < limit; j += step) {
    const a = point(r, j - step),
      b = point(r, j),
      d = distance(a, b);
    if (!d) continue;
    const dx = (signed * (b.x - a.x)) / d,
      dz = (signed * (b.z - a.z)) / d;
    const angle = Math.atan2(dx, dz) / 2;
    const rot = { x: 0, y: Math.sin(angle), z: 0, w: Math.cos(angle) };
    const span = Math.min(d, limit - length),
      n = Math.ceil(span);
    const final = span < d || length + span >= limit || j === 0 || j === last(r);
    for (let k = 0; k < n + Number(final); k++) {
      const s = (k * span) / n,
        t = s / d;
      const x = a.x + (b.x - a.x) * t - dz * offset,
        z = a.z + (b.z - a.z) * t + dx * offset;
      const expected = dtm.sampleY(x, z) + a.y + t * (b.y - a.y);
      const y = support(x, z, expected);
      samples++;
      if (y === undefined) missing++;
      else maxHeightError = Math.max(maxHeightError, Math.abs(y - expected));
      const kinds = new Set();
      pw.world.intersectionsWithShape({ x, y: (y ?? expected) + lift, z }, rot, box, (c) => {
        kinds.add(label(c));
        return true;
      });
      if (kinds.size) blocked++;
      if (kinds.size || y === undefined)
        hits.push([
          owner.osmId,
          part,
          r.osmId,
          offset,
          round(length + s),
          round(x),
          round(z),
          round(expected),
          y === undefined ? '' : round(y),
          [...kinds].sort().join('|'),
        ]);
    }
    length += span;
  }
  scans.push({
    ramp: owner.osmId,
    part,
    road: r.osmId,
    offset,
    length: round(length),
    samples,
    blocked,
    missing,
    maxHeightError: round(maxHeightError),
  });
}

const connections = [];
for (const r of ramps) {
  for (const offset of offsets) scan(r, 'ramp', r, 0, 1, 1, Infinity, offset);
  for (const end of [false, true]) {
    const part = end ? 'after' : 'before',
      options = links(r, end);
    connections.push({
      ramp: r.osmId,
      part,
      options: options.map((o) => ({ road: o.r.osmId, turn: o.turn, dy: o.dy })),
    });
    for (const o of options) {
      if (newIDs.has(o.r.osmId)) continue; // 內部接段已整段量測
      for (const offset of offsets) scan(r, part, o.r, o.j, o.step, end ? 1 : -1, reach, offset);
    }
  }
}
pw.world.free();

mkdirSync(out, { recursive: true });
function csv(file, header, records) {
  const lines = records.map((row) => row.map((cell) => '"' + String(cell).replaceAll('"', '""') + '"').join(','));
  writeFileSync(join(out, file), '\uFEFF' + [header, ...lines].join('\n') + '\n');
}
function sum(rows, key) {
  return rows.reduce((a, b) => a + b[key], 0);
}
function totals(rows) {
  return {
    runs: rows.length,
    samples: sum(rows, 'samples'),
    blocked: sum(rows, 'blocked'),
    missing: sum(rows, 'missing'),
  };
}
csv(
  'ramp-sweep.csv',
  'osmId,name,highway,length,status,from,to,samples,blocked,missing',
  original.map((r) => {
    const id = r.osmId,
      open = newIDs.has(id);
    const base = [id, r.name, r.highway, lengths.get(id), open ? 'opened' : 'inactive'];
    if (!open) return [...base, '', '', '', '', ''];
    const peers = connections.filter((c) => c.ramp === id).map((c) => c.options.map((o) => o.road).join('|'));
    const result = totals(scans.filter((s) => s.ramp === id && s.part === 'ramp'));
    return [...base, ...peers, result.samples, result.blocked, result.missing];
  }),
);
csv('ramp-hits.csv', 'ramp,part,road,rightOffset,distance,x,z,expectedY,supportY,obstacles', hits);
const summary = {
  builtAt: index.meta.builtAt,
  indexSha256: createHash('sha256').update(raw).digest('hex'),
  baseline: original.length,
  inactive: original.length - ramps.length,
  opened: ramps.length,
  groups: Object.fromEntries(
    Object.entries(Object.groupBy(ramps, (r) => r.name)).map(([name, roads]) => {
      const own = scans.filter((s) => roads.some((r) => r.osmId === s.ramp));
      return [
        name,
        {
          ways: roads.length,
          ramp: totals(own.filter((s) => s.part === 'ramp')),
          connection: totals(own.filter((s) => s.part !== 'ramp')),
        },
      ];
    }),
  ),
  disconnected: connections.filter((c) => !c.options.length),
  shortApproaches: scans.filter((s) => s.part !== 'ramp' && s.length < 10),
  method: {
    rightOffsets: offsets,
    maxStep: 1,
    reach,
    halfWidth,
    halfHeight,
    halfLen,
    lift,
    alignment: 'road axis, horizontal box, each incident tangent separately; no dynamic steering',
  },
  total: totals(scans),
  connections,
  scans,
};
writeFileSync(join(out, 'ramp-sweep.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify({ ...summary, connections: undefined, scans: undefined }, null, 2));
