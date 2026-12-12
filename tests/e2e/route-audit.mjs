// node --import tsx tests/e2e/route-audit.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { decodeWorld } from '../../src/world/chunks.ts';
import { WorldSurface, GridElevationSampler } from '../../src/world/surface.ts';
import { RoadIndex, wayPointY } from '../../src/map/road-index.ts';
import { mapDestinations } from '../../src/game/destinations.ts';
import { DirectedRoutes } from '../../src/game/routes.ts';
import { PickupSession } from '../../src/game/pickup-session.ts';
import { PICKUP } from '../../src/config/pickup.ts';
import { mulberry32 } from '../../src/traffic/traffic.ts';

const raw = readFileSync('public/map/range-a/world.json');
const world = decodeWorld(JSON.parse(raw.toString()));
const dem = JSON.parse(readFileSync('public/map/range-a/elevation.json', 'utf8'));
world.elevation = new GridElevationSampler({ ...dem, heights: Float32Array.from(dem.heights, (v) => v / dem.quant) });
const index = new RoadIndex(world.roads);
class HeadlessSurface extends WorldSurface {
  placeSignSpecs() {
    return [];
  }
}
const surface = new HeadlessSurface(world, index, world.elevation);
const { describePoint, highwayShortcuts } = mapDestinations(world, index);
const snap = (p) => surface.snapToRoad({ x: p.x, z: p.z, y: p.elevY ?? 0 }, [0, -1]);
const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const round = (n) => Math.round(n * 100) / 100;
const stats = (a) => {
  const b = a.slice().sort((a, b) => a - b),
    q = (p) => round(b[Math.max(0, Math.ceil(p * b.length) - 1)]);
  return { n: a.length, med: q(0.5), p95: q(0.95), max: q(1) };
};
const [minX, minZ, maxX, maxZ] = world.json.meta.bounds;
const okSnap = (s) => s?.onRoad && s.x >= minX && s.z >= minZ && s.x < maxX && s.z < maxZ;
function legacySnap(info) {
  for (let r = 20; r <= 400; r *= 2) {
    const hits = index.near(info.x, info.z, r);
    const score = (h) => Math.hypot(h.distance, 3 * h.y);
    if (hits.length) return hits.reduce((a, b) => (score(a) <= score(b) ? a : b));
  }
  return world.json.spawn;
}
const compare = (p) => {
  const target = { x: p.px, z: p.pz };
  const hits = index.near(p.px, p.pz, 120);
  const old = hits.find((h) => h.y <= 0.1 && h.distance <= hits[0].distance + 20) ?? hits[0] ?? target;
  const prev = legacySnap(old);
  const sorted = [...hits].sort((a, b) => a.distance - b.distance || a.way.osmId - b.way.osmId);
  const best = sorted.find((h) => Math.abs(h.y) <= 0.1 && h.distance <= sorted[0].distance + 20) ?? sorted[0] ?? target;
  const info = describePoint(p.x, p.z, 0);
  const dst = snap(info);
  const before = distance(prev, target),
    after = distance(dst, target),
    optimum = distance(best, target);
  return {
    name: p.name,
    label: info.label === p.name,
    ok: okSnap(dst),
    hits: hits.length,
    oldM: round(before),
    newM: round(after),
    oldExcessM: round(before - optimum),
    newExcessM: round(after - optimum),
    oldSelectorExcessM: round(distance(old, target) - optimum),
    deltaM: round(before - after),
    oldXZ: [round(prev.x), round(prev.z)],
    newXZ: [round(dst.x), round(dst.z)],
  };
};
const places = (world.json.places ?? []).map(compare);
const route = new DirectedRoutes(index);
const shortcuts = highwayShortcuts.map(({ target: p }) => {
  const s = snap(p),
    dy = s.y - surface.terrainY(s.x, s.z);
  const check = route.from({ x: s.x, z: s.z, relativeY: dy });
  return {
    label: p.label,
    ok: okSnap(s),
    deckM: round(dy),
    reachablePlaces: world.json.places.filter((pl) => isFinite(check({ x: pl.px, z: pl.pz }))).length,
  };
});

// 另一份有向可達性覆核：沿單行邊以 BFS 訪問可達節點，使用實際命中線段而非從路首回掃，無距離截斷。
const nodes = new Map(),
  adjacency = [],
  byRoad = new Map();
for (const w of index.ways) {
  const ids = [];
  for (let i = 0; i < w.points.length; i += 2) {
    const k = Math.round(w.points[i] * 10) + ',' + Math.round(w.points[i + 1] * 10);
    const y = wayPointY(w, i / 2),
      list = nodes.get(k) ?? [];
    let item = list.find((n) => Math.abs(n.y - y) < 0.6);
    if (!item) {
      item = { id: adjacency.length, y };
      list.push(item);
      nodes.set(k, list);
      adjacency.push([]);
    }
    const prev = ids.at(-1);
    if (prev !== undefined && prev !== item.id) {
      adjacency[prev].push(item.id);
      if (!w.oneway) adjacency[item.id].push(prev);
    }
    ids.push(item.id);
  }
  byRoad.set(w, ids);
}
function endpoint(p) {
  const y = (p.surfaceY ?? surface.terrainY(p.x, p.z)) - surface.terrainY(p.x, p.z);
  const h = index
    .near(p.x, p.z, 40)
    .filter((h) => Math.abs(h.y - y) < 2.5)
    .sort((a, b) => a.distance - b.distance || a.way.osmId - b.way.osmId)[0];
  if (!h) return null;
  const ids = byRoad.get(h.way);
  return {
    a: ids[h.segment],
    b: ids[h.segment + 1],
    t: h.fraction,
    both: !h.way.oneway,
    gap: h.distance - h.way.width / 2,
  };
}
function bfs(start, end) {
  if (!start || !end) return false;
  if (start.a === end.a && start.b === end.b && (end.both || end.t >= start.t)) return true;
  const visited = new Uint8Array(adjacency.length),
    q = [start.b];
  if (start.both || start.t <= 1e-9) q.push(start.a);
  for (let j = 0; j < q.length; j++) {
    const v = q[j];
    if (visited[v]) continue;
    if (v === end.a || ((end.both || end.t >= 1 - 1e-9) && v === end.b)) return true;
    visited[v] = 1;
    for (const u of adjacency[v]) if (!visited[u]) q.push(u);
  }
  return false;
}
const elem = () => ({
  style: {},
  dataset: {},
  append() {},
  classList: { add() {}, remove() {} },
  replaceChildren() {},
});
Object.assign(globalThis, { document: { createElement: elem }, window: { setTimeout: () => 0 } });
const session = new PickupSession(surface, { add() {} }, elem(), {}, {}, {});
const seed = 20261212,
  rng = mulberry32(seed),
  realRandom = Math.random;
const spawn = world.json.spawn;
let start = { x: spawn.x, z: spawn.z, layer: 0, surfaceY: surface.terrainY(spawn.x, spawn.z) };
const legs = [],
  failures = [];
const game = session.game;
let successes = 0;
try {
  Math.random = rng;
  for (let i = 1; i <= 30; i++) {
    game.start(start);
    for (const phase of ['pickup', 'dropoff']) {
      const t = game.target;
      if (!t || game.phase !== phase) {
        failures.push({ i, phase, why: 'missing or unexpected phase', from: start });
        break;
      }
      const origin = { x: start.x, z: start.z, relativeY: start.surfaceY - surface.terrainY(start.x, start.z) };
      const network = route.from(origin)(t),
        line = distance(start, t),
        dest = endpoint(t);
      const graphPath = bfs(endpoint(start), dest);
      const rec = {
        i,
        phase,
        label: t.label,
        straightM: round(line),
        routeM: round(network),
        detour: round(network / line),
        gapM: round(dest?.gap ?? Infinity),
        graphPath,
        ok: isFinite(network) && graphPath,
      };
      legs.push(rec);
      if (!rec.ok) failures.push(rec);
      game.update(1 / 60, { ...t, speedKmh: 0 });
      start = { x: t.x, z: t.z, surfaceY: t.surfaceY, layer: t.layer };
    }
    if (game.phase === 'success') successes++;
  }
} finally {
  Math.random = realRandom;
}
const bridgeStarts = highwayShortcuts.map(({ target: p }, i) => {
  const s = snap(p);
  const pos = { x: s.x, z: s.z, surfaceY: s.y, layer: 1, speedKmh: 0 };
  let firstAt = null;
  try {
    Math.random = mulberry32(seed + 1 + i);
    game.start(pos);
    if (game.target) firstAt = 0;
    for (let j = 1; j <= 1800 && firstAt === null; j++) {
      game.update(1 / 60, pos);
      if (game.target) firstAt = round(j / 60);
    }
  } finally {
    Math.random = realRandom;
  }
  return { label: p.label, firstAt, target: game.target?.label ?? null };
});
const summary = {
  worldHash: createHash('sha256').update(raw).digest('hex'),
  activeRoads: world.roads.length,
  seed,
  places: {
    n: places.length,
    valid: places.filter((p) => p.ok && p.label).length,
    noCandidates: places.filter((p) => !p.hits).length,
    oldSelectorOver20: places.filter((p) => p.oldSelectorExcessM > 20).length,
    oldOver20: places.filter((p) => p.oldExcessM > 20).length,
    newOver20: places.filter((p) => p.newExcessM > 20).length,
    newNotNearest: places.filter((p) => p.newExcessM > 0.01).length,
    oldM: stats(places.map((p) => p.oldM)),
    newM: stats(places.map((p) => p.newM)),
    improved: places.filter((p) => p.deltaM > 0.01).length,
    worse: places.filter((p) => p.deltaM < -0.01).length,
    council: places.find((p) => p.name.includes('議會')),
  },
  orders: {
    attempted: 30,
    successes,
    legs: legs.length,
    reachable: legs.filter((p) => p.ok).length,
    validRadius: legs.filter((p) => p.gapM <= PICKUP.arriveDist).length,
    straightM: stats(legs.map((p) => p.straightM)),
    routeM: stats(legs.map((p) => p.routeM)),
    detour: stats(legs.map((p) => p.detour)),
    over3x: legs.filter((p) => p.detour >= 3).length,
    failures,
  },
  shortcuts,
  bridgeStarts,
  notes:
    'Same map, exact place centers. Legacy hit-order and second snap replayed on current index. Seeded PickupSession.game with real world data, simulated stops, directed reachability double checked by independent BFS on identical topology. No driving, collision or browser verification.',
};
console.log(JSON.stringify({ summary, places, legs }, null, 2));

assert.equal(summary.places.valid, 82);
assert.equal(summary.places.newNotNearest, 0);
assert.equal(successes, 30);
assert.equal(summary.orders.reachable, 60);
assert.equal(summary.orders.validRadius, 60);
