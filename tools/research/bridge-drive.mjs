// Node 22: node --import tsx tools/research/bridge-drive.mjs <output-dir> [public/map/range-a]
// Full throttle from rest on short, fixed tangents. No steering, dynamic traffic or invisible test obstacles.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import R from '@dimforge/rapier3d-compat';
import { decodeWorld, buildChunk, colliderMeshes, furnitureCollision } from '../../src/world/chunks.ts';
import { GridElevationSampler, sunkHolesOf } from '../../src/world/surface.ts';
import { applyWorldTile, distToTile, ensureTerrainChunks, parseTileKey } from '../../src/map/tiles.ts';
import { RoadIndex } from '../../src/map/road-index.ts';
import { Traffic } from '../../src/traffic/traffic.ts';
import { ELEVATED_ROAD_CFG } from '../../src/world/gen/elevated-road.ts';
import { hexToRgb } from '../../src/config/palette.ts';
import {
  createPhysicsWorld,
  addStaticTrimesh,
  addStaticRoadDeck,
  addStaticFurniture,
  FIXED_DT,
} from '../../src/physics/world.ts';
import { Vehicle, NO_INPUT } from '../../src/vehicle/vehicle.ts';
import { DEFAULT_PARAMS } from '../../src/vehicle/params.ts';
import { VIADUCT } from '../../src/config/viaduct.ts';

const [out, root = 'public/map/range-a'] = process.argv.slice(2);
assert(out, 'Usage: node --import tsx tools/research/bridge-drive.mjs <output-dir> [map-dir]');
const read = (file) => JSON.parse(readFileSync(join(root, file), 'utf8'));
const index = read('index.json'),
  grid = read('elevation.json');
const dtm = new GridElevationSampler({ ...grid, heights: grid.heights.map((v) => v / (grid.quant ?? 1)) });
const world = decodeWorld(index, dtm);
world.elevation = dtm;
ensureTerrainChunks(world);
const roads = new RoadIndex(world.roads),
  traffic = new Traffic(world.roads);
const holes = sunkHolesOf(index.landmarks);
const halfCar = DEFAULT_PARAMS.halfExtents[2];
const pierColor = hexToRgb(ELEVATED_ROAD_CFG.colors.pier);
// Keep the original two anchors even if the offending pier has moved. Other sites use the nearest road axis.
const sites = [
  {
    id: 'guangfu',
    type: 'under',
    road: 400995435,
    x: -1217.974,
    z: -3830.026,
    heading: 52.79,
    offsets: [-4.25, -0.625, 0, 3, 5],
  },
  { id: 'guangfu-reverse', type: 'under', road: 369167998, x: -1213.666, z: -3852.539 },
  { id: 'liming', type: 'under', road: 289080997, x: -2370.329, z: -565.054 },
  { id: 'liming-reverse', type: 'under', road: 289080997, x: -2374.262, z: -555.054, reverse: true },
  { id: 'jingxian', type: 'under', road: 501677253, x: 6190.415, z: -92.51 },
  { id: 'taiyuan-road', type: 'under', road: 501677255, x: 6039.865, z: 328.541 },
  { id: 'guangming-up', type: 'grade', road: 1569911801, x: -2248.7, z: -464.914 },
  { id: 'guangming-down', type: 'grade', road: 1569911802, x: -2256.1, z: -459.7 },
  { id: 't74', type: 'grade', road: 205517886, x: -190.6, z: -3815.4 },
  { id: 'taiyuan-ramp', type: 'grade', road: 205602682, x: 6091, z: 253.4 },
  { id: 'mrt-original', type: 'mrt', road: 902150204, x: 3785.9, z: -515.5, extra: [3.5, 4, 4.8, 5.509] },
  { id: 'mrt-east', type: 'mrt', road: 902150213, x: 3669.8, z: -539.3, edge: [-5.31, -6.16], originalLs: -6.47 },
  { id: 'mrt-west', type: 'mrt', road: 902150204, x: 3639.7, z: -543.1, edge: [-5.305, -6.155], originalLs: -6.44 },
];
const radius = 85;
for (const key of index.tiles) {
  const [tx, tz] = parseTileKey(key);
  if (sites.some((s) => distToTile(tx, tz, s.x, s.z, index.tileSize) <= radius * Math.SQRT2))
    applyWorldTile(world, read('tiles/' + key + '.json'), index.tileSize);
}
const cache = new Map();
function localMeshes({ x, z }) {
  const list = [];
  for (const c of world.chunks.values()) {
    const r = c.rect;
    if (x < r.minX - radius || x > r.maxX + radius || z < r.minZ - radius || z > r.maxZ + radius) continue;
    if (!cache.has(c.key))
      cache.set(c.key, {
        m: buildChunk(c, true, dtm, holes, index.meta.bounds),
        f: furnitureCollision(c, dtm),
      });
    list.push(cache.get(c.key));
  }
  return list;
}

// Vertical intersection with real mesh triangles. A bridge can cross another bridge above the spawn.
function heights(meshes, key, x, z) {
  const ys = [];
  for (const { m } of meshes) {
    if (!m[key]) continue;
    const p = m[key].position,
      indices = key === 'roadDeck' ? m.roadDeckCollision : m[key].index;
    for (let i = 0; i < (indices?.length ?? 0); i += 3) {
      const a = indices[i] * 3,
        b = indices[i + 1] * 3,
        c = indices[i + 2] * 3;
      const u = p[b] - p[a],
        v = p[b + 2] - p[a + 2],
        q = p[c] - p[a],
        r = p[c + 2] - p[a + 2],
        det = u * r - v * q;
      if (Math.abs(det) < 1e-10) continue;
      const s = ((x - p[a]) * r - (z - p[a + 2]) * q) / det,
        t = (u * (z - p[a + 2]) - v * (x - p[a])) / det;
      if (s >= -1e-6 && t >= -1e-6 && s + t <= 1.000001)
        ys.push(p[a + 1] + s * (p[b + 1] - p[a + 1]) + t * (p[c + 1] - p[a + 1]));
    }
  }
  return ys;
}
function surface(meshes, road, x, z) {
  const h = roads.near(x, z, 20).find((t) => t.way.osmId === road);
  assert(h, 'No test road at launch ' + road);
  const expected = dtm.sampleY(x, z) + h.y;
  const options = heights(meshes, h.y > 0.1 ? 'roadDeck' : 'terrain', x, z);
  const y = options.sort((a, b) => Math.abs(a - expected) - Math.abs(b - expected))[0];
  assert(Math.abs(y - expected) < 1.25, 'Missing or wrong deck at launch ' + road);
  return y;
}

// Match WorldChunkManager collider registration. Controls subtract only the indicated real shaft or box.
function physics(meshes, site, column, control) {
  const pw = createPhysicsWorld(R, index.meta.bounds, true, dtm.range),
    labels = new Map();
  let removedTriangles = 0,
    removedBoxes = 0;
  const tag = (body, name) => {
    if (body) labels.set(body.handle, name);
  };
  for (const { m, f } of meshes) {
    for (const s of colliderMeshes(m)) {
      let indices = s.index;
      if (control && site.id === 'guangfu' && s === m.roadBarrier) {
        const keep = [];
        for (let i = 0; i < indices.length; i += 3) {
          const tri = [indices[i], indices[i + 1], indices[i + 2]];
          if (
            tri.every(
              (j) =>
                pierColor.every((value, k) => s.color[3 * j + k] === value) &&
                Math.hypot(s.position[3 * j] - site.x, s.position[3 * j + 2] - site.z) < 1.3,
            )
          )
            removedTriangles++;
          else keep.push(...tri);
        }
        indices = Uint32Array.from(keep);
      }
      tag(
        addStaticTrimesh(pw, s.position, indices),
        s === m.roadBarrier ? 'barrier' : s === m.buildings ? 'building' : 'landmark',
      );
    }
    if (m.terrain) tag(addStaticRoadDeck(pw, m.terrain.position, m.terrain.index), 'terrain');
    if (m.roadDeckCollision?.length) tag(addStaticRoadDeck(pw, m.roadDeck.position, m.roadDeckCollision), 'deck');
    const boxes = control && column ? f.boxes.filter((b) => b !== column) : f.boxes;
    removedBoxes += f.boxes.length - boxes.length;
    const body = addStaticFurniture(pw, { ...f, boxes });
    tag(body, 'furniture');
    if (column && boxes.includes(column)) body.collider(f.posts.length + boxes.indexOf(column)).userData = 'mrtPier';
  }
  return { pw, labels, removedTriangles, removedBoxes };
}
function drive(scene, start, steps) {
  const { pw, labels } = scene,
    { x, z, y, heading, dx, dz, x0, z0 } = start;
  const car = new Vehicle(pw, x, z, heading, {}, y);
  const hull = car.body.collider(0),
    contacts = {},
    frames = [];
  let airborne = 0,
    longestAirborne = 0,
    grounded = false;
  for (let i = 1; i <= steps; i++) {
    car.update({ ...NO_INPUT, throttle: 1 }, FIXED_DT);
    pw.world.step();
    const p = car.position(),
      v = car.body.linvel();
    const frame = {
      frame: i,
      x: p.x,
      z: p.z,
      y: p.y,
      forward: (p.x - x0) * dx + (p.z - z0) * dz,
      lat: -(p.x - x0) * dz + (p.z - z0) * dx,
      kmh: (v.x * dx + v.z * dz) * 3.6,
    };
    frames.push(frame);
    if (car.contactY(1) !== undefined) {
      grounded = true;
      airborne = 0;
    } else if (grounded) longestAirborne = Math.max(longestAirborne, ++airborne);
    // Contact pairs alone include speculative broad-phase overlap. Require a positive solver impulse.
    pw.world.contactPairsWith(hull, (other) => {
      const name = other.userData ?? labels.get(other.parent().handle) ?? 'boundary';
      pw.world.contactPair(hull, other, (m) => {
        let impulse = 0;
        for (let k = 0; k < m.numContacts(); k++) impulse += m.contactImpulse(k);
        if (impulse > 1e-5 && impulse > (contacts[name]?.impulse ?? 0)) contacts[name] = { impulse, ...frame };
      });
    });
  }
  const shock = frames
    .slice(1)
    .map((after, i) => ({ delta: frames[i].kmh - after.kmh, before: frames[i], after }))
    .sort((a, b) => b.delta - a.delta)[0];
  const last = frames.at(-1),
    passed = last.forward > 5 && Object.keys(contacts).length === 0;
  assert(grounded && Number.isFinite(last.kmh) && Math.hypot(last.forward, last.lat) < radius);
  car.dispose();
  return { x, z, y, contacts, shock, last, passed, longestAirborne };
}

await R.init();
const results = [],
  rows = [];
// 固定路徑維持與 6C-2 逐筆可比。另查兩個引道端，進入側從 9.6 m 寬的中清地下道起步。
const contactSites = [
  { id: 't74-exit', type: 'grade', road: 667428330, x: -522.5, z: -3682.3, extra: [-5.2, 5.2] },
  { id: 't74-entry', type: 'grade', road: 667428331, approach: 103304801, x: -529.9, z: -3698.0, offsets: [-3.2, 0, 3.2] },
];
for (const site of process.argv.includes('--contacts') ? contactSites : sites) {
  const { id, type, road, x, z } = site;
  const hit = roads.near(x, z, 16).find((t) => t.way.osmId === road);
  assert(hit && (!site.reverse || !hit.way.oneway), 'Missing route ' + id);
  const { way } = hit,
    wi = world.roads.indexOf(way),
    dir = site.reverse ? -1 : 1;
  const heading = site.heading ?? (360 + (Math.atan2(hit.dirX * dir, -hit.dirZ * dir) * 180) / Math.PI) % 360;
  const dx = Math.sin((heading * Math.PI) / 180),
    dz = -Math.cos((heading * Math.PI) / 180);
  const x0 = site.heading === undefined ? hit.x : x,
    z0 = site.heading === undefined ? hit.z : z;
  const meshes = localMeshes(site),
    distance = (b) => Math.hypot(x - b.x, z - b.z);
  // A central pier can shift 12 m along the railway. Never remove roadside gate supports in a control.
  const column =
    type === 'mrt'
      ? meshes
          .flatMap(({ f }) => f.boxes)
          .filter((b) => b.h === VIADUCT.pierHitH && distance(b) < 15 && Math.abs(-(b.x - x) * dz + (b.z - z) * dx) < 8)
          .sort((a, b) => distance(a) - distance(b))[0]
      : undefined;
  const signedOffset = column ? -(column.x - x0) * dz + (column.z - z0) * dx : null;
  const extent = column
    ? Math.abs(-dz * Math.cos(column.a) + dx * Math.sin(column.a)) * column.hx +
      Math.abs(dx * Math.cos(column.a) + dz * Math.sin(column.a)) * column.hz
    : null;
  const n = way.lanes ?? 1;
  const lanes = [...new Set(Array.from({ length: n }, (_, k) => traffic.laneOf(wi, (k + 0.5) / n)))];
  const lines = (site.offsets ?? lanes).map((offset) => ({ offset, kind: site.offsets ? 'legacy' : 'lane' }));
  for (const offset of site.extra ?? []) lines.push({ offset, kind: 'legacy' });
  // Fixed historical trajectories must stay in the cohort even if a pier moves. Also test just inside ls.
  if (site.edge) {
    for (const offset of site.edge) lines.push({ offset, kind: 'edge' });
    lines.push({ offset: site.originalLs + halfCar + 0.05, kind: 'ls' });
  }
  const report = {
    id,
    type,
    road,
    x,
    z,
    heading,
    x0,
    z0,
    roadWidth: way.width,
    ...(site.approach && { approach: site.approach }),
    lanes,
    relativeY: hit.y,
    ...(type === 'mrt' && {
      column: column ?? null,
      signedOffset,
      extent,
      ls: way.ls,
      originalLs: site.originalLs,
      terrain: heights(meshes, 'terrain', x, z),
      paintedAsphalt: heights(meshes, 'roadSurface', x, z),
      furniture: heights(meshes, 'furniture', x, z),
    }),
    runs: [],
  };
  const back = type === 'mrt' ? 20 : 26,
    steps = type === 'mrt' ? 225 : 270;
  for (const control of type === 'mrt' || id === 'guangfu' ? [false, true] : [false]) {
    const scene = physics(meshes, site, column, control);
    try {
      for (const { offset, kind } of lines) {
        const sx = x0 - dx * back - dz * offset,
          sz = z0 - dz * back + dx * offset;
        const y = surface(meshes, site.approach ?? road, sx, sz);
        const run = drive(scene, { x: sx, z: sz, y, heading, dx, dz, x0, z0 }, steps);
        const { removedTriangles, removedBoxes } = scene;
        report.runs.push({ kind, control, removedTriangles, removedBoxes, offset, ...run });
        rows.push({
          id,
          type,
          road,
          kind,
          control: +control,
          offset,
          removedTriangles,
          removedBoxes,
          passed: +run.passed,
          forward: run.last.forward,
          lat: run.last.lat,
          kmh: run.last.kmh,
          peakDropKmh: run.shock.delta,
          hit: Object.keys(run.contacts).join(' '),
          airFrames: run.longestAirborne,
        });
      }
    } finally {
      scene.pw.world.free();
    }
  }
  results.push(report);
}
const summarize = (list) => ({
  runs: list.length,
  passed: list.filter((r) => r.passed).length,
  chassisContacts: list.filter((r) => r.hit).length,
  worstDropKmh: Math.max(0, ...list.map((r) => r.peakDropKmh)),
});
const summary = Object.fromEntries(
  ['under', 'grade', 'mrt', 'edge', 'ls', 'control'].map((group) => [
    group,
    summarize(
      rows.filter((r) =>
        r.control ? group === 'control' : (['edge', 'ls'].includes(r.kind) ? r.kind : r.type) === group,
      ),
    ),
  ]),
);
const output = {
  builtAt: index.meta.builtAt,
  dt: FIXED_DT,
  method: {
    passed: '車身通過原測點 5 m 以上且全程無車身碰撞衝量。輪胎落地不算碰撞。',
    ls: '固定 6C-2 的 ls 右移半車寬加 0.05 m。edge 為原路幅的固定偏移，皆不隨柱位變動。',
    control: '只移除目標柱體。removedBoxes 與 removedTriangles 均為零時為同條件重跑。',
  },
  controlsWithRemoval: rows.filter((r) => r.removedBoxes || r.removedTriangles).length,
  summary,
  results,
};
const format = (v) => (typeof v === 'number' ? Number(v.toFixed(5)) : v);
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'bridge-drive.json'), JSON.stringify(output, (_, v) => format(v), 2) + '\n');
writeFileSync(
  join(out, 'bridge-drive.csv'),
  '\ufeff' +
    [Object.keys(rows[0]).join(','), ...rows.map((r) => Object.values(r).map(format).join(','))].join('\n') +
    '\n',
);
console.table(summary);
console.table(rows.filter((r) => !r.control && (!r.passed || r.hit)));
