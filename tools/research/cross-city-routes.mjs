// node --import tsx tools/research/cross-city-routes.mjs <out-dir> [public/map/range-a]
// 以單行路幅原始行向串接。每 5 m 取實際車道中心，依里程平滑短段折角及換寬。
// yOffset 為相對當地地形的公尺數。靜態檢查不涵蓋車流、操舵及懸吊反應。
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import R from '@dimforge/rapier3d-compat';
import {
  createPhysicsWorld,
  addStaticTrimesh,
  addStaticRoadDeck,
  addStaticFurniture,
} from '../../src/physics/world.ts';
import { applyWorldTile, distToTile, parseTileKey } from '../../src/map/tiles.ts';
import { DEFAULT_PARAMS } from '../../src/vehicle/params.ts';
import { buildChunk, colliderMeshes, furnitureCollision, decodeWorld } from '../../src/world/chunks.ts';
import { GridElevationSampler, sunkHolesOf } from '../../src/world/surface.ts';
import { RoadIndex, wayPointY } from '../../src/map/road-index.ts';
import { markedLanes } from '../../src/map/lane-layout.ts';
import { bridgeLaneOffset } from '../../src/map/bridge-profile.ts';
import { Traffic } from '../../src/traffic/traffic.ts';

const [out, root = 'public/map/range-a'] = process.argv.slice(2);
assert(out, '請指定輸出目錄');
const read = (name) => JSON.parse(readFileSync(join(root, name + '.json')));
const map = read('index'),
  grid = read('elevation');
const dtm = new GridElevationSampler({ ...grid, heights: grid.heights.map((h) => h / grid.quant) });
const world = decodeWorld(map, dtm);
world.elevation = dtm;
const traffic = new Traffic(world.roads, undefined, undefined, (x, z) => dtm.sampleY(x, z));
const plans = [
  {
    id: 'wenxin',
    name: '文心路三段至四段東行',
    lane: 1,
    start: 35,
    end: 45,
    ways: [
      1050828247, 877360576, 1051060874, 340040463, 1308630638, 340040467, 41444888, 398722423, 398722424,
      1050627221, 388905988,
    ],
  },
  {
    id: 'chongde',
    name: '崇德路一段至三段北上',
    lane: 1,
    start: 90,
    end: 100,
    ways: [
      619757386, 1049377331, 339729885, 1050627219, 643567485, 1050018541, 1121036145, 218023010, 1049983581,
      1049983600,
    ],
  },
  {
    id: 't74',
    name: '台 74 線北段東行',
    lane: 1,
    start: 50,
    end: 65,
    ways: [905876528, 667428332, 974392895, 1046223981, 225251882],
  },
];
const round = (n) => +n.toFixed(3);
const length = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
function route({ id, name, lane, start, end, ways }) {
  const spans = [];
  let total = 0,
    previous,
    previousY;
  for (const osmId of ways) {
    // 同一 OSM way 可因實際斷面換寬而分成數筆，依共端點銜接。
    const pieces = world.roads.filter((r) => r.osmId === osmId);
    assert(pieces.length, '找不到 ' + osmId);
    while (pieces.length) {
      const k = pieces.findIndex((r) =>
        !previous
          ? !pieces.some((t) => t !== r && length(t.points.slice(-2), r.points) < 0.01)
          : length(previous, r.points) < 0.01,
      );
      assert(k >= 0, '無連續接點 ' + osmId);
      const r = pieces.splice(k, 1)[0],
        way = world.roads.indexOf(r);
      assert(r.oneway && !!r.bridge === (id === 't74'));
      if (previousY !== undefined) assert(Math.abs(previousY - wayPointY(r, 0)) < 0.1, '接縫落差 ' + osmId);
      previousY = wayPointY(r, r.points.length / 2 - 1);
      const layout = markedLanes(r);
      assert(lane < layout.count);
      const offset = r.bridge ? bridgeLaneOffset(r, lane + 0.5) : layout.start + (lane + 0.5) * layout.width;
      previous = r.points.slice(-2);
      for (let i = 0; i + 3 < r.points.length; i += 2) {
        const d = Math.hypot(r.points[i + 2] - r.points[i], r.points[i + 3] - r.points[i + 1]);
        if (d < 0.01) continue;
        spans.push({ way, from: i / 2, lane: offset, dir: 1, at: total });
        total += d;
      }
    }
  }
  const points = [];
  let cursor = 0;
  function sample(d) {
    while (cursor && spans[cursor].at > d) cursor--;
    while (cursor + 1 < spans.length && spans[cursor + 1].at <= d) cursor++;
    const span = spans[cursor];
    return traffic.target({ ...span, s: d - span.at });
  }
  // 以 7 m 標準差取前後 20 m 的車道目標。只平滑 XZ，橋面垂直位置沿實際共構橋軸取樣。
  const steps = Math.round((total - start - end) / 5);
  for (let i = 0; i <= steps; i++) {
    const d = start + ((total - start - end) * i) / steps;
    let x = 0,
      z = 0,
      sum = 0;
    for (let j = -20; j <= 20; j++) {
      const h = sample(d + j),
        weight = Math.exp((-j * j) / 98);
      x += h.x * weight;
      z += h.z * weight;
      sum += weight;
    }
    x = round(x / sum);
    z = round(z / sum);
    const rel = id === 't74' ? round(sample(d).y - dtm.sampleY(x, z)) : 0;
    points.push([x, z, rel]);
  }
  return { id, name, points, ways, speed: 50 };
}
// 只載入路線走廊經過的瓦片。對照玩家車廂的實際平面尺寸，不納入其他移動車輛。
const routes = plans.map(route);
const points = routes.flatMap((r) => r.points);
const margin = 16;
for (const k of map.tiles) {
  const [tx, tz] = parseTileKey(k);
  if (points.some(([x, z]) => distToTile(tx, tz, x, z, map.tileSize) <= margin * Math.SQRT2))
    applyWorldTile(world, read('tiles/' + k), map.tileSize);
}
await R.init();
const pw = createPhysicsWorld(R, map.meta.bounds, true, dtm.range);
const holes = sunkHolesOf(map.landmarks);
const labels = new Map();
function tag(body, name) {
  if (body) labels.set(body.handle, name);
}
const label = (c) => labels.get(c.parent()?.handle) ?? 'boundary';
for (const c of world.chunks.values()) {
  const r = c.rect;
  if (
    !points.some(
      ([x, z]) => x >= r.minX - margin && x <= r.maxX + margin && z >= r.minZ - margin && z <= r.maxZ + margin,
    )
  )
    continue;
  const m = buildChunk(c, true, dtm, holes, map.meta.bounds);
  for (const a of colliderMeshes(m))
    tag(
      addStaticTrimesh(pw, a.position, a.index),
      a === m.roadBarrier ? 'barrier' : a === m.buildings ? 'building' : 'landmark',
    );
  if (m.terrain) tag(addStaticRoadDeck(pw, m.terrain.position, m.terrain.index), 'terrain');
  if (m.roadDeckCollision?.length) tag(addStaticRoadDeck(pw, m.roadDeck.position, m.roadDeckCollision), 'deck');
  tag(addStaticFurniture(pw, furnitureCollision(c, dtm)), 'furniture');
}
pw.world.step();

const [halfLength, , halfWidth] = DEFAULT_PARAMS.halfExtents;
// 半高放寬至 55 cm，固定在支撐面上方 92 cm 做水平盒體測試。
const body = new R.Cuboid(halfWidth, 0.55, halfLength);
function sweep(route, offset) {
  const surface = route.id === 't74' ? 'deck' : 'terrain';
  let samples = 0,
    blocked = 0,
    missing = 0,
    maxDelta = 0,
    first;
  for (let i = 1; i < route.points.length; i++) {
    const a = route.points[i - 1],
      b = route.points[i],
      d = length(a, b);
    const dx = (b[0] - a[0]) / d,
      dz = (b[1] - a[1]) / d;
    const angle = Math.atan2(dx, dz) / 2;
    const rot = { x: 0, y: Math.sin(angle), z: 0, w: Math.cos(angle) };
    const n = Math.ceil(d);
    for (let j = 0; j < n + Number(i === route.points.length - 1); j++) {
      const x = a[0] + (dx * d * j) / n - dz * offset,
        z = a[1] + (dz * d * j) / n + dx * offset;
      const expected = dtm.sampleY(x, z) + a[2] + ((b[2] - a[2]) * j) / n;
      const ray = new R.Ray({ x, y: expected + 1, z }, { x: 0, y: -1, z: 0 });
      const hit = pw.world.castRay(
        ray,
        2,
        false,
        undefined,
        undefined,
        undefined,
        undefined,
        (c) => label(c) === surface,
      );
      samples++;
      if (!hit) {
        missing++;
        first ??= [x, z, 'no support'];
        continue;
      }
      const y = expected + 1 - hit.timeOfImpact;
      maxDelta = Math.max(maxDelta, Math.abs(y - expected));
      const obstacle = pw.world.intersectionWithShape({ x, y: y + 0.92, z }, rot, body);
      if (obstacle) {
        blocked++;
        first ??= [x, z, label(obstacle)];
      }
    }
  }
  return { offset, samples, missing, blocked, maxDelta: round(maxDelta), first };
}

const summary = [];
for (const r of routes) {
  const p = r.points;
  const corridor = new RoadIndex(world.roads.filter((way) => r.ways.includes(way.osmId)));
  let minMargin = Infinity;
  let meters = 0,
    maxTurn = 0,
    maxGrade = 0;
  for (let i = 1; i < p.length; i++) {
    const [x, z, h] = p[i],
      [a, b, c] = p[i - 1],
      d = length(p[i], p[i - 1]);
    assert(d > 4 && d < 6);
    meters += d;
    // 路口也要維持原行向，不能因平滑或跳段跑出柏油或借用對向路幅。
    for (const [u, v] of i === 1
      ? [
          [a, b],
          [x, z],
        ]
      : [[x, z]]) {
      const hit = corridor
        .near(u, v, 12)
        .filter((t) => t.dirX * (x - a) + t.dirZ * (z - b) > 0.95 * d)
        .sort((m, n) => m.distance - n.distance)[0];
      assert(hit, r.id + ' 路幅或行向不符 ' + i);
      minMargin = Math.min(minMargin, hit.way.width / 2 - hit.distance - halfWidth);
    }
    maxGrade = Math.max(maxGrade, Math.abs(dtm.sampleY(x, z) + h - dtm.sampleY(a, b) - c) / d);
    if (i < 2) continue;
    const [u, v] = p[i - 2];
    const dot = (a - u) * (x - a) + (b - v) * (z - b),
      cross = (a - u) * (z - b) - (b - v) * (x - a);
    maxTurn = Math.max(maxTurn, (Math.abs(Math.atan2(cross, dot)) * 180) / Math.PI);
  }
  const scans = [0, -0.5, 0.5].map((offset) => sweep(r, offset));
  summary.push({
    id: r.id,
    meters: round(meters),
    maxTurn: round(maxTurn),
    gradePercent: round(maxGrade * 100),
    minMargin: round(minMargin),
    start: p[0],
    end: p.at(-1),
    scans,
  });
  assert(meters >= 3000 && meters <= (r.id === 't74' ? 5000 : 4000));
  assert(maxTurn < 5 && maxGrade < 0.05 && minMargin > 0.5, r.id + ' 道路幾何超出預期');
  for (const scan of scans)
    assert(!scan.missing && !scan.blocked && scan.maxDelta < 0.1, r.id + ' 路面或障礙 ' + JSON.stringify(scan));
}
pw.world.free();
console.log(JSON.stringify(summary, null, 2));
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'routes.json'), JSON.stringify(routes) + '\n');
