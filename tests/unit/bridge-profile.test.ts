import R from '@dimforge/rapier3d-compat';
import { beforeAll, expect, it } from 'vitest';
import { bridgeLaneOffset } from '../../src/map/bridge-profile';
import { RoadIndex } from '../../src/map/road-index';
import type { WorldJson, WorldRoad } from '../../src/map/types';
import { addStaticFurniture, addStaticRoadDeck, addStaticTrimesh, createPhysicsWorld, FIXED_DT } from '../../src/physics/world';
import { Traffic } from '../../src/traffic/traffic';
import { NO_INPUT, Vehicle } from '../../src/vehicle/vehicle';
import { buildChunk, decodeWorld, furnitureCollision } from '../../src/world/chunks';
import { FLAT_ELEVATION, GridElevationSampler, type ElevationGridSpec } from '../../src/world/surface';
import { readMapJson } from '../helpers/load-map';

const index = readMapJson<WorldJson>('range-a', 'index.json');
const world = decodeWorld(index);
const raw = readMapJson<ElevationGridSpec & { quant: number; heights: number[] }>('range-a', 'elevation.json');
const dtm = new GridElevationSampler({ ...raw, heights: raw.heights.map((h) => h / (raw.quant ?? 1)) });
const road: WorldRoad = {
  osmId: 1, name: '快速公路', nameEn: '', highway: 'trunk', oneway: true, lanes: 2, width: 7.05,
  sidewalk: 0, widthFrom: 'default', pts: [100, 100, 900, 100], elev: [85, 85],
};
const fixture = (roads: WorldRoad[]) => decodeWorld({
  version: 2, meta: index.meta, spawn: index.spawn, roads, buildings: [], landmarks: [], waterways: [], areas: [],
});

beforeAll(async () => { await R.init(); });

it('高架橫斷面不繼承 15% 橫坡，標線離柏油 3.5 cm，輪胎射線只命中柏油', () => {
  const w = fixture([road]);
  const terrain = { ...FLAT_ELEVATION, sampleY: (_x: number, z: number) => z * 0.15 };
  const m = buildChunk(w.chunks.get('0,0')!, false, terrain);
  const deck = m.roadDeck!, collision = m.roadDeckCollision!;
  expect(w.roads[0]).toMatchObject({ width: 9.6, lanes: 3 });
  expect(road).toMatchObject({ width: 7.05, lanes: 2 });
  expect(collision.length).toBeLessThan(deck.index.length);
  expect(deck.position[1]).toBeCloseTo(deck.position[4], 5);
  const traffic = new Traffic(w.roads, undefined, undefined, terrain.sampleY);
  const target = traffic.target({ way: 0, from: 0, dir: 1, s: 2, lane: bridgeLaneOffset(w.roads[0], 0.5) });
  expect(target.y).toBeCloseTo(10);
  const pw = createPhysicsWorld(R);
  addStaticRoadDeck(pw, deck.position, collision);
  pw.world.step();
  const z = 10 + bridgeLaneOffset(w.roads[0], 1);
  // 第一段虛線範圍 x = 10–14，在線上及兩側各射一條輪胎射線。
  for (const dz of [-0.15, 0, 0.15]) {
    const hit = pw.world.castRay(new R.Ray({ x: 12, y: 15, z: z + dz }, { x: 0, y: -1, z: 0 }), 10, true)!;
    expect(15 - hit.timeOfImpact).toBeCloseTo(10.03, 4);
  }
  const heights = Array.from(deck.position).filter((_, i) => i % 3 === 1);
  expect(Math.max(...heights)).toBeCloseTo(10.065, 4);
  pw.world.free();
});

it('分隔帶收束時，車流依實際內緣跟著車道中心移動', () => {
  const w = fixture([road, { ...road, osmId: 2, pts: [900, 20, 100, 20] }]);
  const t = new Traffic(w.roads);
  const r = w.roads[0];
  expect(r.bridge![0].innerHalfWidth).toBeCloseTo(4);
  for (const k of [0.5, 1.5, 2.5]) {
    const target = t.target({ way: 0, from: 0, dir: 1, s: 2, lane: bridgeLaneOffset(r, k) });
    expect(target.z).toBeCloseTo(10 + bridgeLaneOffset(r, k, 4));
  }
});

it('具名河橋護欄延續到沒有水面網格的相鄰格，普通道路不加欄', () => {
  const base = { ...road, highway: 'secondary', elev: undefined, pts: [2200, 100, 2800, 100] };
  for (const name of ['一江橋', '一般道路']) {
    const w = fixture([{ ...base, name }]);
    for (const key of ['0,0', '1,0']) {
      expect(!!buildChunk(w.chunks.get(key)!, false).roadBarrier?.index.length).toBe(name === '一江橋');
    }
  }
});

it('廣福陸橋在國一雙向車道上方保留跨層高差，兩端維持接地', () => {
  const roads = new RoadIndex(world.roads);
  const hits = roads.near(-1245.426, -3827.855, 1);
  const bridge = hits.find((h) => h.way.name === '廣福陸橋')!;
  const lower = hits.find((h) => h.way.highway === 'motorway')!;
  expect(bridge.y - lower.y).toBeGreaterThanOrEqual(5.49);
  expect(bridge.way.elev![0]).toBe(0);
  expect(bridge.way.elev!.at(-1)).toBe(0);
});

// 使用遊戲的車身和固定步長。index.json 保留道路、高架和捷運骨架，不載入一般街道傢俱及建物。
it.each([
  { name: '國一穿過廣福陸橋', x: -1217.974, z: -3830.026, heading: 52.79, y: 6.03, offsets: [-4.25, -0.625, 0, 3, 5] },
  { name: '文心路四段靠右通過捷運柱', x: 3783.83964, z: -510.39073, heading: 291.96, y: 0, offsets: [-4.565, -0.815, 2.935, 4, 4.8, 5.509] },
])('$name，主角車在各車道全油門通過', ({ x, z, heading, y, offsets }) => {
  const pw = createPhysicsWorld(R, index.meta.bounds, true);
  for (const c of world.chunks.values()) {
    if (x < c.rect.minX - 60 || x > c.rect.maxX + 60 || z < c.rect.minZ - 60 || z > c.rect.maxZ + 60) continue;
    const m = buildChunk(c, false, dtm, [], index.meta.bounds);
    addStaticRoadDeck(pw, m.terrain!.position, m.terrain!.index);
    if (m.roadDeckCollision) addStaticRoadDeck(pw, m.roadDeck!.position, m.roadDeckCollision);
    if (m.roadBarrier) addStaticTrimesh(pw, m.roadBarrier.position, m.roadBarrier.index);
    addStaticFurniture(pw, furnitureCollision(c, dtm));
  }
  const dx = Math.sin(heading * Math.PI / 180), dz = -Math.cos(heading * Math.PI / 180);
  const car = new Vehicle(pw, x, z, heading);
  for (const offset of offsets) {
    const start = y ? 26 : 20;
    const px = x - dx * start - dz * offset, pz = z - dz * start + dx * offset;
    car.reset(px, pz, heading, dtm.sampleY(px, pz) + y);
    for (let i = 0; i < (y ? 270 : 225); i++) {
      car.update({ ...NO_INPUT, throttle: 1 }, FIXED_DT);
      pw.world.step();
    }
    const p = car.position();
    expect((p.x - x) * dx + (p.z - z) * dz, '橫向偏移 ' + offset).toBeGreaterThan(15);
  }
  pw.world.free();
});
