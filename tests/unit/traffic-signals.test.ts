import { beforeAll, describe, expect, it } from 'vitest';
import R from '@dimforge/rapier3d-compat';
import { BufferAttribute, Mesh, Scene } from 'three';
import { TRAFFIC } from '../../src/config/traffic';
import { RoadIndex } from '../../src/map/road-index';
import { applyWorldTile, unloadWorldTile, type WorldIndexJson, type WorldTileJson } from '../../src/map/tiles';
import { readMapJson } from '../helpers/load-map';
import type { RoadWay } from '../../src/map/types';
import { createPhysicsWorld, FIXED_DT } from '../../src/physics/world';
import { addChunkFurniture, addChunkMeshes, removeChunkMeshes } from '../../src/render/scene';
import { signalPainter } from '../../src/render/signal-lamps';
import { TrafficSignals, type SignalPole } from '../../src/traffic/signals';
import { carSize, mulberry32, Traffic, type TrafficCar } from '../../src/traffic/traffic';
import { TrafficSystem } from '../../src/traffic/traffic-system';
import { buildChunk, buildFurniture, decodeWorld, type ChunkSrc } from '../../src/world/chunks';
import { LENS_VERTICES } from '../../src/world/gen/furniture';
import { GLOW_CODE } from '../../src/world/gen/mesh';

const road: RoadWay = {
  osmId: 11, name: '甲', nameEn: '', points: [-300, 0, 0, 0, 300, 0], width: 8,
  highway: 'primary', oneway: false,
};
const cross = { ...road, osmId: 12, name: '乙', points: [0, -300, 0, 0, 0, 300] };
const poles: SignalPole[] = [
  { p: [-11, 4.7], a: -Math.PI / 2, arm: 2.8 }, { p: [11, -4.7], a: Math.PI / 2, arm: 2.8 },
  { p: [-4.7, -11], a: 0, arm: 2.8 }, { p: [4.7, 11], a: Math.PI, arm: 2.8 },
];
function stage() {
  const s = new TrafficSignals(new RoadIndex([road, cross]));
  s.setChunk('0,0', poles.slice(1));
  s.setChunk('-1,0', [poles[0]]);
  s.step(0);
  return s;
}
const first = (s: TrafficSignals) => s.snapshot().find((h) => h.p[0] === -11)!;
function toGreen(s: TrafficSignals) {
  while (first(s).color !== 'red') s.step(first(s).remaining);
  s.step(first(s).remaining);
}
const player = { x: 0, z: 50 };
function insert(t: Traffic, x: number, speed: number, kind: 'car' | 'bus' = 'car', way = 0) {
  const c: TrafficCar = {
    x, y: 0, z: 2, s: x + 300, speed, id: 1 + t.cars.length, way, dir: 1, from: 0,
    lane: 2, heading: 0, pitch: 0, cruise: speed, pace: 1, stuck: 0, color: 0, kind,
  };
  t.cars.push(c);
  return c;
}
function simulate(t: Traffic, seconds: number) {
  for (let n = 0; n < Math.round(seconds / FIXED_DT); n++) t.update(FIXED_DT, player);
}
const traffic = (s?: TrafficSignals, ways = [road]) => new Traffic(ways, mulberry32(4), { ...TRAFFIC, count: 0 }, undefined, s);

describe('交通號誌與跨格時相', () => {
  it('相向燈同步，交叉方向依序通行，兩次換向均有黃燈和全紅', () => {
    const s = stage();
    toGreen(s);
    const colors = () => s.snapshot().map((h) => h.color);
    const a = ['green', 'red', 'red', 'green'];
    const b = ['red', 'green', 'green', 'red'];
    const red = Array(4).fill('red');
    expect(colors()).toEqual(a);
    s.step(16); expect(colors()).toEqual(['yellow', 'red', 'red', 'yellow']);
    s.step(3); expect(colors()).toEqual(red);
    s.step(2); expect(colors()).toEqual(b);
    s.step(16); expect(colors()).toEqual(['red', 'yellow', 'yellow', 'red']);
    s.step(3); expect(colors()).toEqual(red);
    s.step(2); expect(colors()).toEqual(a);
  });

  it('跨格接合、重載和資料到達順序不改變同一時刻結果。暫停時同步畫面不推進時鐘', () => {
    const a = stage(), b = new TrafficSignals(new RoadIndex([road, cross]));
    const initial = a.snapshot();
    b.setChunk('one', [poles[0]]);
    b.setChunk('two', poles.slice(1).reverse());
    a.step(9.25);
    b.step(9.25);
    expect(a.snapshot()).toEqual(b.snapshot());
    for (let i = 0; i < 50; i++) b.step(0);
    expect(a.snapshot()).toEqual(b.snapshot());
    b.setChunk('two');
    expect(b.snapshot()).toHaveLength(1);
    b.setChunk('two', poles.slice(1));
    b.setChunk('two', poles.slice(1));
    expect(a.snapshot()).toEqual(b.snapshot());
    b.reset();
    expect(b.snapshot()).toEqual(initial);
    b.setChunk('one');
    b.setChunk('two');
    expect(b.snapshot()).toEqual([]);
    expect(b.room(road, -14, 2, 1, 0, 2, 1, 50, 5, 9, 0.25)).toBe(Infinity);
  });

  it('先載入縱向號誌，幾秒後才載入橫向，原本的倒數不會突然歸零或換色', () => {
    const s = new TrafficSignals(new RoadIndex([road, cross]));
    s.setChunk('vertical', poles.slice(2));
    s.step(7.5);
    const before = s.snapshot()[0];
    s.setChunk('horizontal', poles.slice(0, 2));
    const during = s.snapshot().find((h) => h.p === before.p)!;
    expect(during.color).toBe(before.color);
    expect(during.remaining).toBe(before.remaining);
    s.setChunk('horizontal');
    expect(s.snapshot()[0].remaining).toBe(before.remaining);
  });

  it('斜交三岔路不把交叉車向排入同個綠燈，隔壁街口有獨立時鐘', () => {
    const angle = Math.PI / 3;
    const diagonal: RoadWay = { ...road, osmId: 13, points: [-50, -50 * Math.sqrt(3), 50, 50 * Math.sqrt(3)] };
    const s = new TrafficSignals(new RoadIndex([road, cross, diagonal]));
    s.setChunk('junction', [...poles, {
      p: [-11 * Math.cos(angle) - 4.7 * Math.sin(angle), -11 * Math.sin(angle) + 4.7 * Math.cos(angle)],
      a: angle - Math.PI / 2, arm: 2.8,
    }, { ...poles[0], p: [110, 4.7] }]);
    const hs = s.snapshot();
    expect(new Set(hs.map((h) => h.junction)).size).toBe(2);
    expect(hs[0].axes).toBe(3);
    for (let t = 0; t < 64; t++) {
      s.step(1);
      const green = s.snapshot().filter((h) => h.junction === hs[0].junction && h.color === 'green');
      expect(new Set(green.map((h) => h.axis)).size).toBeLessThanOrEqual(1);
    }
  });

  it('號誌只約束有對應燈面、車向一致的地面車道，高架橋、相鄰道路與已過線的車不受影響', () => {
    const s = stage();
    toGreen(s);
    s.step(19);
    const room = (w: RoadWay, x: number, z: number, dx: number) => s.room(w, x, z, dx, 0, 2, 1, 80, 12, 9, 0.25);
    expect(room(road, -25, 2, 1)).toBeCloseTo(12.15);
    expect(room(road, -25, 8, 1)).toBe(Infinity);
    expect(room(road, -25, 2, -1)).toBe(Infinity);
    expect(room(road, -11.9, 2, 1)).toBe(Infinity);
    expect(room({ ...road, layer: 1 }, -25, 2, 1)).toBe(Infinity);
    expect(room({ ...road, elev: [8, 8, 8] }, -25, 2, 1)).toBe(Infinity);
    const orphan = new TrafficSignals(new RoadIndex([{ ...road, layer: 1 }]));
    orphan.setChunk('a', [poles[0]]);
    expect(orphan.snapshot()[0].way).toBeUndefined();
    expect(orphan.room(road, -25, 2, 1, 0, 2, 1, 80, 12, 9, 0.25)).toBe(Infinity);
  });

  it.each(['car', 'bus'] as const)('紅燈 30–100 km/h %s 煞停守線，隊尾不會被當成卡車刪掉，綠燈依序放行', (kind) => {
    for (const speed of [30, 50, 80, 100]) {
      const s = stage(), t = traffic(s);
      toGreen(s);
      s.step(19);
      const lead = insert(t, -110, speed / 3.6, kind);
      const second = insert(t, -138, speed / 3.6);
      const third = insert(t, -165, speed / 3.6);
      const half = carSize(kind).len / 2;
      let gap = Infinity;
      for (let i = 0; i < 22 / FIXED_DT; i++) {
        t.update(FIXED_DT, player);
        gap = Math.min(gap, -10 - lead.x - half, lead.x - second.x - half - 2.1, second.x - third.x - 4.2);
      }
      expect(gap).toBeGreaterThan(0.8);
      expect(t.cars.length).toBe(3);
      expect(lead.x + half).toBeCloseTo(-10.85, 1);
      expect(t.cars.every((c) => c.waitingSignal && c.speed < 0.1)).toBe(true);
      simulate(t, 8);
      expect(t.cars.length).toBe(3);
      expect(lead.x).toBeGreaterThan(15);
      expect(third.x).toBeGreaterThan(-15);
    }
  });

  it('黃燈時足距離煞停、兩難區內安全通過，未配置燈號沿用自由車流', () => {
    for (const x of [-16, -70]) {
      const s = stage(), t = traffic(s);
      toGreen(s); s.step(16);
      const car = insert(t, x, 12);
      simulate(t, 9);
      if (x === -16) expect(car.x).toBeGreaterThan(40);
      else expect(car.x).toBeCloseTo(-12.95, 1);
    }
    const t = traffic(), car = insert(t, -70, 12);
    simulate(t, 9);
    expect(car.x).toBeGreaterThan(20);
  });
});

describe('號誌畫面、開關與生命週期', () => {
  beforeAll(async () => { await R.init(); });

  it('雙面燈片直接改合併網格的局部區間，燈色未變不更新，不影響建物與燈桿', () => {
    const c: ChunkSrc = {
      key: '0,0', cx: 0, cz: 0, rect: { minX: -125, minZ: -125, maxX: 125, maxZ: 125 },
      roads: [], areas: [], waterways: [], landmarks: [],
      buildings: [{ id: 7, h: 8, t: 1, s: false, rings: [[[40, 40], [50, 40], [50, 50], [40, 50]]] }],
      street: { strips: [], medians: [], crosswalks: [], junctions: [] },
      furniture: { trees: [], treeKinds: [], signals: poles, lights: [], scooters: [], signs: [], busStops: [] },
    };
    const scene = new Scene(), objects = addChunkMeshes(scene, buildChunk(c, false));
    const f = buildFurniture(c);
    addChunkFurniture(scene, objects, f);
    const mesh = objects.find((o) => o.userData.solid) as Mesh;
    const color = mesh.geometry.getAttribute('color') as BufferAttribute;
    const wall = mesh.geometry.getAttribute('aWall') as BufferAttribute;
    const base = color.count - f.furniture.position.length / 3;
    const firstLens = base + f.signalStarts![0];
    const before = color.array.slice(0, firstLens * 3);
    const s = new TrafficSignals(new RoadIndex([road, cross]));
    s.setChunk(c.key, poles, signalPainter(objects, f));
    toGreen(s);
    const version = color.version;
    s.step(1);
    expect(color.version).toBe(version);
    for (const [light, dt] of [[2, 0], [1, 15], [0, 3]]) {
      s.step(dt);
      for (let i = 0; i < 6; i++) {
        const v = firstLens + i * LENS_VERTICES;
        expect(wall.getY(v) === GLOW_CODE).toBe(i % 3 === light);
        expect(Math.max(color.getX(v), color.getY(v), color.getZ(v)) > 0.1).toBe(i % 3 === light);
      }
    }
    expect(color.updateRanges.length).toBe(4);
    expect(color.array.slice(0, firstLens * 3)).toEqual(before);
    expect(objects.filter((o) => o.userData.solid)).toHaveLength(1);
    s.setChunk(c.key);
    removeChunkMeshes(scene, objects);
    expect(scene.children.length).toBe(0);
  });

  it('關閉 AI 仍走時相，單純渲染保持暫停，回標題清空剛體並重設時計', () => {
    const s = stage(), start = s.snapshot(), pw = createPhysicsWorld(R);
    const sys = new TrafficSystem([road], new Scene(), pw, false, undefined, s);
    sys.stepPhysics(2, player);
    const current = s.snapshot();
    expect(current).not.toEqual(start);
    sys.syncRender();
    expect(s.snapshot()).toEqual(current);
    sys.setEnabled(true);
    insert(sys.traffic, -110, 10);
    sys.stepPhysics(FIXED_DT, player);
    expect(sys.physics.bodies.size).toBeGreaterThan(0);
    sys.reset();
    expect(sys.cars).toHaveLength(0);
    expect(sys.physics.bodies.size).toBe(0);
    expect(s.snapshot()).toEqual(start);
    pw.world.free();
  });
});

it('實圖市政北二路 × 惠民路：依分區號誌停在停止線前，卸載重載後維持倒數，綠燈通過', () => {
  const index = readMapJson<WorldIndexJson>('range-a', 'index.json');
  const tile = readMapJson<WorldTileJson>('range-a', 'tiles/-3_0.json');
  const world = decodeWorld(index);
  const roads = new RoadIndex(world.roads);
  const s = new TrafficSignals(roads);
  const key = '-9,1';
  const displayed = new Map<string, string>();
  const load = () => {
    applyWorldTile(world, tile);
    const poles = world.chunks.get(key)!.furniture.signals;
    s.setChunk(key, poles, (i, color) => displayed.set(String(poles[i].p), color));
    s.step(0);
  };
  load();
  const head = () => s.snapshot().find((h) => h.way === 666399029 && h.dx > 0 && Math.abs(h.x + 2126) < 5)!;
  expect(head()).toBeDefined();
  // 直接用實圖停止線和折線段建立單車，避免假定分區內其他街道的車流位置。
  const h = head();
  const hit = roads.near(h.x, h.z, 1).find((r) => r.way.osmId === h.way)!;
  expect(hit.way.name).toBe('市政北二路');
  const t = traffic(s, [hit.way]);
  const c = insert(t, 0, 50 / 3.6);
  const pts = hit.way.points, j = hit.segment * 2;
  c.from = hit.segment;
  c.s = Math.hypot(h.x - pts[j], h.z - pts[j + 1]) - 50;
  expect(c.s).toBeGreaterThan(0);
  const start = t.target(c);
  c.x = start.x; c.y = start.y; c.z = start.z; c.heading = Math.atan2(start.dz, start.dx);
  if (h.color === 'red') s.step(h.remaining);
  if (head().color === 'green') s.step(head().remaining);
  s.step(head().remaining);
  const run = (duration: number) => {
    for (let j = 0; j < Math.round(duration / FIXED_DT); j++) {
      t.update(FIXED_DT, { x: h.x, y: 20, z: h.z });
    }
  };
  run(12);
  expect(displayed.get(String(h.p))).toBe('red');
  const distance = () => (h.x - c.x) * h.dx + (h.z - c.z) * h.dz - carSize(c.kind).len / 2;
  expect(distance()).toBeCloseTo(0.85, 1);
  expect(c.speed).toBeLessThan(0.1);
  const countdown = head().remaining;
  s.setChunk(key);
  unloadWorldTile(world, tile.tx, tile.tz);
  expect(s.snapshot()).toHaveLength(0);
  displayed.clear();
  load();
  expect(displayed.get(String(h.p))).toBe('red');
  expect(head().remaining).toBeCloseTo(countdown);
  run(countdown + 5);
  expect(displayed.get(String(h.p))).toBe('green');
  expect(t.cars).toContain(c);
  expect(distance()).toBeLessThan(-10);
  expect(c.speed).toBeGreaterThan(5);
});
