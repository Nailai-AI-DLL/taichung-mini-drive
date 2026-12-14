// node --import tsx tools/research/ramp-drive.mjs <output.json>
// 每條路只在起點定位一次。使用正式 DTM、橋板、護欄、房屋與街道傢俱，含前後接續路段。
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import R from '@dimforge/rapier3d-compat';
import { decodeWorld, buildChunk, colliderMeshes, furnitureCollision } from '../../src/world/chunks.ts';
import { GridElevationSampler, sunkHolesOf } from '../../src/world/surface.ts';
import { applyWorldTile, distToTile, ensureTerrainChunks, parseTileKey } from '../../src/map/tiles.ts';
import {
  createPhysicsWorld,
  addStaticTrimesh,
  addStaticRoadDeck,
  addStaticFurniture,
  FIXED_DT,
} from '../../src/physics/world.ts';
import { Vehicle, NO_INPUT } from '../../src/vehicle/vehicle.ts';
import { RoadIndex } from '../../src/map/road-index.ts';
import { rampChains, groundLinks } from '../../src/map/elevated.ts';

const read = (k) => JSON.parse(readFileSync('public/map/range-a/' + k + '.json'));
const index = read('index'),
  grid = read('elevation');
const dtm = new GridElevationSampler({ ...grid, heights: grid.heights.map((y) => y / grid.quant) });
const world = decodeWorld(index, dtm);
world.elevation = dtm;
ensureTerrainChunks(world);
const holes = sunkHolesOf(index.landmarks);
await R.init();
const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const coords = (r) =>
  Array.from({ length: r.points.length / 2 }, (_, i) => ({
    x: r.points[2 * i],
    z: r.points[2 * i + 1],
    e: r.elev?.[i] ?? 0,
  }));
function continuation(p, q, sign) {
  const candidates = [];
  for (const way of world.roads) {
    if (way.highway === 'trunk_link') continue;
    const pts = coords(way);
    for (let i = 0; i < pts.length; i++) {
      if (gap(p, pts[i]) > 0.01 || Math.abs(p.e - pts[i].e) > 0.05) continue;
      for (const dir of way.oneway ? [sign] : [sign, -sign]) {
        const b = pts[i + dir];
        if (!b || gap(p, b) < 0.01) continue;
        const cos = ((p.x - q.x) * (b.x - p.x) + (p.z - q.z) * (b.z - p.z)) / (gap(p, q) * gap(p, b));
        const path = [p];
        let length = 0;
        for (let j = i + dir; pts[j] && length < 24; j += dir) {
          const h = path.at(-1),
            t = pts[j],
            d = gap(h, t);
          if (d < 0.001) continue;
          const u = Math.min(1, (24 - length) / d);
          path.push({ x: h.x + (t.x - h.x) * u, z: h.z + (t.z - h.z) * u, e: h.e + (t.e - h.e) * u });
          length += d * u;
        }
        if (length > 5) candidates.push({ cos, path: path.slice(1), length, road: way.osmId });
      }
    }
  }
  const c = candidates.sort((a, b) => b.cos - a.cos)[0];
  assert(c, 'no continuation ' + JSON.stringify(p));
  return c;
}
function trace(ids) {
  const rows = ids.map((id) => world.roads.find((r) => r.osmId === id));
  const points = coords(rows[0]);
  for (const r of rows.slice(1)) {
    const add = coords(r);
    assert(gap(points.at(-1), add[0]) < 0.01);
    points.push(...add.slice(1));
  }
  const from = continuation(points[0], points[1], -1),
    to = continuation(points.at(-1), points.at(-2), 1);
  points.unshift(...from.path.reverse());
  points.push(...to.path);
  // 平面迴轉以兩端中點向入口退回 70% 半徑為圓心，沿兩條承接道之間的半圓轉向。
  if (ground) {
    const i = from.path.length, j = points.length - to.path.length - 1;
    const a = points[i], b = points[j], dx = (a.x-b.x)/2, dz = (a.z-b.z)/2;
    const arc = Array.from({length: 33}, (_, k) => {
      const t = Math.PI*k/32, c = Math.cos(t), s = Math.sin(t);
      return {x:a.x-dx+dx*c+dz*(s-0.7),z:a.z-dz+dz*c-dx*(s-0.7),e:0};
    });
    points.splice(i, j-i+1, ...arc);
    const paved = new RoadIndex(world.roads.filter(r => [from.road, ...ids, to.road].includes(r.osmId)));
    for (const p of arc) {
      assert(paved.near(p.x, p.z).some(h => h.distance + 1.4 <= h.way.width / 2), '迴轉路徑超出路面');
    }
  }
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    if (i) s += gap(points[i - 1], points[i]);
    points[i].s = s;
  }
  return {
    ids,
    name: rows[0].name,
    points,
    from: from.road,
    to: to.road,
    start: points[from.path.length].s,
    end: points[points.length - to.path.length - 1].s,
    length: s,
  };
}
const ground = process.argv.includes("--ground");
const traces = (ground ? groundLinks : rampChains).map(({ ids, from, to }) => {
  const t = trace(ids);
  assert.equal(t.from, from);
  assert.equal(t.to, to);
  return t;
});
const loaded = new Set();
function physical(route) {
  const { points } = route;
  for (const k of index.tiles) {
    if (loaded.has(k)) continue;
    const [tx, tz] = parseTileKey(k);
    if (points.some((p) => distToTile(tx, tz, p.x, p.z, index.tileSize) < 65)) {
      applyWorldTile(world, read('tiles/' + k), index.tileSize);
      loaded.add(k);
    }
  }
  const pw = createPhysicsWorld(R, index.meta.bounds, true, dtm.range),
    labels = new Map();
  const tag = (body, name) => {
    if (body) labels.set(body.handle, name);
  };
  for (const c of world.chunks.values()) {
    const r = c.rect;
    if (!points.some(({ x, z }) => x >= r.minX - 40 && x <= r.maxX + 40 && z >= r.minZ - 40 && z <= r.maxZ + 40))
      continue;
    const m = buildChunk(c, true, dtm, holes, index.meta.bounds);
    for (const mesh of colliderMeshes(m))
      tag(
        addStaticTrimesh(pw, mesh.position, mesh.index),
        mesh === m.roadBarrier ? 'barrier' : mesh === m.buildings ? 'building' : 'landmark',
      );
    if (m.terrain) tag(addStaticRoadDeck(pw, m.terrain.position, m.terrain.index), 'ground');
    if (m.roadDeckCollision?.length) tag(addStaticRoadDeck(pw, m.roadDeck.position, m.roadDeckCollision), 'deck');
    tag(addStaticFurniture(pw, furnitureCollision(c, dtm)), 'furniture');
  }
  return { pw, labels };
}
function drive(t, scene, speed) {
  const { pw, labels } = scene;
  const { points, length } = t;
  function at(s) {
    const j = points.findIndex((p) => p.s > s),
      k = j < 0 ? points.length - 1 : j,
      a = points[k - 1],
      b = points[k];
    const u = (s - a.s) / (b.s - a.s);
    return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, e: a.e + (b.e - a.e) * u };
  }
  const a = at(0),
    b = at(3);
  const car = new Vehicle(
    pw,
    a.x,
    a.z,
    (Math.atan2(b.x - a.x, a.z - b.z) * 180) / Math.PI,
    {},
    dtm.sampleY(a.x, a.z) + a.e,
  );
  const hull = car.body.collider(0),
    contacts = {};
  let s = 0,
    err = 0,
    air = 0,
    maxAir = 0,
    frames = 0,
    maxDrop = 0,
    grounded = false,
    worst;
  for (; frames < 60 * (12 + (length * 5) / speed); frames++) {
    const p = car.position(),
      kmh = car.speedKmh();
    let d = Infinity,
      nearest = s;
    for (let j = 1; j < points.length; j++) {
      const a = points[j - 1],
        b = points[j];
      if (a.s > s + 5 || b.s < s - 3) continue;
      const u = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / (b.s - a.s) ** 2));
      const dist = Math.hypot(p.x - a.x - u * (b.x - a.x), p.z - a.z - u * (b.z - a.z));
      if (dist < d) {
        d = dist;
        nearest = a.s + u * (b.s - a.s);
      }
    }
    s = nearest;
    if (d > err) {
      err = d;
      worst = { x: p.x, z: p.z, s, kmh };
    }
    const target = at(s);
    maxDrop = Math.max(maxDrop, dtm.sampleY(target.x, target.z) + target.e - p.y);
    if (s >= length - 1 || err > 3 || maxDrop > 1 || Object.keys(contacts).length) break;
    const aim = at(s + (ground ? 3 : Math.max(5, kmh * 0.235)));
    const diff = Math.atan2(aim.x - p.x, p.z - aim.z) - (car.headingDeg() * Math.PI) / 180;
    const clamp = (x) => Math.min(1, Math.max(0, x));
    car.update(
      {
        ...NO_INPUT,
        throttle: clamp((speed - kmh) / 4),
        brake: clamp((kmh - speed - 1) / 6),
        steer: Math.max(-1, Math.min(1, (ground ? 3 : 1.55) * Math.atan2(Math.sin(diff), Math.cos(diff)))),
      },
      FIXED_DT,
    );
    pw.world.step();
    if (car.contactY(1) !== undefined) {
      air = 0;
      grounded = true;
    } else if (grounded) maxAir = Math.max(maxAir, ++air);
    pw.world.contactPairsWith(hull, (other) =>
      pw.world.contactPair(hull, other, (m) => {
        for (let k = 0; k < m.numContacts(); k++)
          if (m.contactImpulse(k) > 1e-5)
            contacts[labels.get(other.parent().handle) ?? 'edge'] = { s, x: p.x, z: p.z, kmh };
      }),
    );
  }
  car.dispose();
  return {
    speed,
    s,
    err,
    frames,
    maxAir,
    maxDrop,
    worst,
    contacts,
    passed: s >= length - 1 && err < 1.35 && maxDrop < 0.3 && maxAir < 12 && grounded && !Object.keys(contacts).length,
  };
}
const results = [];
for (const t of traces) {
  const scene = physical(t);
  const { points, ...route } = t;
  try {
    const runs = (ground ? [12, 20] : [35, 52]).map((speed) => drive(t, scene, speed));
    results.push({ ...route, runs });
    console.log(
      t.name,
      t.ids,
      runs.map((r) => [
        r.passed,
        ...[r.s, t.length, r.err, r.maxDrop].map((x) => x.toFixed(2)),
        r.maxAir,
        Object.keys(r.contacts),
      ]),
    );
  } finally {
    scene.pw.world.free();
  }
}
const hash = createHash('sha256').update(readFileSync('public/map/range-a/index.json')).digest('hex');
writeFileSync(
  process.argv[2],
  JSON.stringify({ hash, results }, (_, n) => (typeof n === 'number' ? +n.toFixed(4) : n), 2) + '\n',
);
assert(results.length && results.every((t) => t.runs.every((r) => r.passed)));
