// 離開道路就減速（decisions/0069）
import R from '@dimforge/rapier3d-compat';
import { existsSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { RoadIndex } from '../../src/map/road-index';
import { createPhysicsWorld, FIXED_DT } from '../../src/physics/world';
import { NO_INPUT, Vehicle, type DriveInput } from '../../src/vehicle/vehicle';
import { OffRoadWatch, WorldSurface } from '../../src/world/surface';
import { buildChunk, chunkKey } from '../../src/world/chunks';
import { hexToRgb, PALETTE } from '../../src/config/palette';
import { loadWorld, mapFilePath } from '../helpers/load-map';

beforeAll(async () => { await R.init(); });

describe('車輛', () => {
  function run(speed: number, test: (car: Vehicle, drive: (s: number, k?: Partial<DriveInput>) => void) => void) {
    const pw = createPhysicsWorld(R, undefined, true);
    pw.world.createCollider(R.ColliderDesc.cuboid(900, 1, 50).setTranslation(0, -1, 0).setFriction(1));
    const car = new Vehicle(pw, 0, 0, 90);
    const drive = (s: number, k: Partial<DriveInput> = {}) => {
      for (let i = 0; i < Math.round(s / FIXED_DT); i++) { car.update({ ...NO_INPUT, ...k }, FIXED_DT); pw.world.step(); }
    };
    drive(1.5);
    car.body.setLinvel({ x: speed / 3.6, y: 0, z: 0 }, true);
    try { test(car, drive); } finally { car.dispose(); pw.world.free(); }
  }

  it('120 km/h 離路，踩著油門約 5 秒內降到 20 並維持；回到路面可再加速', () => run(120, (car, drive) => {
    car.offRoad = true;
    drive(1, { throttle: 1 });
    expect(car.speedKmh()).toBeGreaterThan(80); // 不是急煞
    drive(5, { throttle: 1 });
    expect(car.speedKmh()).toBeGreaterThan(17);
    expect(car.speedKmh()).toBeLessThan(21.5);
    car.offRoad = false;
    drive(6, { throttle: 1 });
    expect(car.speedKmh()).toBeGreaterThan(50);
  }));

  it('離路仍可從靜止起步與倒車，不會卡住', () => run(0, (car, drive) => {
    car.offRoad = true;
    drive(5, { throttle: 1 });
    expect(car.speedKmh()).toBeGreaterThan(15);
    drive(8, { brake: 1 });
    expect(car.speedKmh()).toBeLessThan(-15);
    expect(car.speedKmh()).toBeGreaterThan(-21.5);
  }));
});

it('判定防抖：短暫離路不算，回路面立即解除，騰空維持原狀，短時間內不重複提示', () => {
  const w = new OffRoadWatch(0.3, 8);
  expect([w.update(false, 0.1), w.update(false, 0.1), w.update(true, 0.1)]).toEqual([false, false, false]);
  expect(w.active).toBe(false);
  expect([w.update(false, 0.1), w.update(false, 0.1), w.update(false, 0.1)]).toEqual([false, false, true]);
  w.update(undefined, 1);
  expect(w.active).toBe(true);
  w.update(true, 0.1);
  expect(w.active).toBe(false);
  for (let i = 0; i < 5; i++) expect(w.update(false, 0.1)).toBe(false);
  expect(w.active).toBe(true);
});

describe.skipIf(!existsSync(mapFilePath('range-a')))('全市判定', () => {
  const world = loadWorld('range-a');
  const index = new RoadIndex(world.roads), surface = new WorldSurface(world, index);

  it('所有道路（含橋面、匝道、地下道）的車道範圍都不算離路', () => {
    let n = 0;
    for (const w of world.roads) for (let i = 0; i + 3 < w.points.length; i += 2) {
      const [ax, az, bx, bz] = w.points.slice(i, i + 4), l = Math.hypot(bx - ax, bz - az);
      if (l < 1) continue;
      const y = ((w.elev?.[i / 2] ?? (w.layer ?? 0) * 8) + (w.elev?.[i / 2 + 1] ?? (w.layer ?? 0) * 8)) / 2;
      for (const side of [-1, 0, 1]) {
        const o = side * (w.width / 2 - 0.2), x = (ax + bx) / 2 - (bz - az) / l * o, z = (az + bz) / 2 + (bx - ax) / l * o;
        if (!surface.isPaved(x, z, y)) throw Error(`${w.osmId} ${w.name} ${x},${z},${y}`);
        n++;
      }
    }
    expect(n).toBeGreaterThan(100000);
  });

  it('實際人行道不算離路；公園草地、草悟道與市民廣場算離路', () => {
    const size = world.json.meta.chunkSize;
    for (const r of world.json.walks!.filter((_, i) => i % 50 === 0)) {
      const x = r[0] / 10, z = r[1] / 10, x2 = (r[2] / 10 + x) / 2, z2 = (r[3] / 10 + z) / 2;
      // 邊上中點往內 0.3 m
      for (const s of [1, -1]) {
        const l = Math.hypot(r[2] / 10 - x, r[3] / 10 - z) || 1, p: [number, number] = [x2 - (r[3] / 10 - z) / l * 0.3 * s, z2 + (r[2] / 10 - x) / l * 0.3 * s];
        const c = world.chunks.get(chunkKey(Math.floor(p[0] / size), Math.floor(p[1] / size)));
        if (c?.walks?.some(w => inside(p, w))) expect(surface.isPaved(p[0], p[1])).toBe(true);
      }
    }
    for (const [x, z] of [[366, 1318], [366, 1780], [480, 1950], [480, 2072], [480, 2205], [480, 2335]]) expect(surface.isPaved(x, z), `${x},${z}`).toBe(false);
  });

  it('判定跟著畫面：抽查畫出來的柏油與人行道，車子在上面不會被減速', () => {
    const colors = new Set([PALETTE.road, PALETTE.sidewalk].map(h => hexToRgb(h).join()));
    const chunks = [...world.chunks.values()].filter(c => c.roads.length > 3).filter((_, i) => i % 40 === 0);
    let n = 0;
    const bad: string[] = [];
    for (const c of chunks) {
      const m = buildChunk(c);
      for (const g of [m.ground, m.roadSurface!]) for (let i = 0; i < g.index.length; i += 3) {
        const t = [0, 1, 2].map(k => g.index[i + k]);
        if (!t.every(v => colors.has([...g.color.subarray(v * 3, v * 3 + 3)].join()) && Math.abs(g.position[v * 3 + 1]) < 0.6)) continue;
        const [a, b, d] = t.map(v => [g.position[v * 3], g.position[v * 3 + 2]]);
        const area = Math.abs((b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0])) / 2;
        const x = (a[0] + b[0] + d[0]) / 3, z = (a[1] + b[1] + d[1]) / 3;
        if (area < 0.5 || x < c.rect.minX || x > c.rect.maxX || z < c.rect.minZ || z > c.rect.maxZ) continue;
        n++;
        if (!surface.isPaved(x, z)) bad.push(`${x.toFixed(1)},${z.toFixed(1)}`);
      }
    }
    expect(n).toBeGreaterThan(5000);
    expect(bad.length / n, bad.slice(0, 5).join(' ')).toBeLessThan(0.005);
  });

  it('陡坡空地上車輪高過車身中心的地面，仍算離路；非綠地的分隔帶算路面', () => {
    for (const y of [0.7, 1.5, 3]) expect(surface.isPaved(480, 2072, y)).toBe(false);
    let n = 0;
    for (const c of world.chunks.values()) for (const v of c.verges ?? []) if (!v.green) {
      const x = v.ring.reduce((s, p) => s + p[0], 0) / v.ring.length, z = v.ring.reduce((s, p) => s + p[1], 0) / v.ring.length;
      if (x < c.rect.minX || x >= c.rect.maxX || z < c.rect.minZ || z >= c.rect.maxZ || !inside([x, z], v.ring)) continue;
      expect(surface.isPaved(x, z)).toBe(true); n++;
    }
    expect(n).toBeGreaterThan(20);
  });

  it('高架橋下方的地面不會因為上方有橋就算在路上', () => {
    let under = 0;
    for (const w of world.roads) {
      const y = w.elev?.[0] ?? 0;
      if (y < 6) continue;
      const others = index.near(w.points[0], w.points[1], 40).filter(h => Math.abs(h.y) < 2.5 && h.distance < h.way.width / 2 + 12);
      if (others.length) continue;
      const c = world.chunks.get(chunkKey(Math.floor(w.points[0] / 250), Math.floor(w.points[1] / 250)));
      if (c?.walks?.some(r => inside([w.points[0], w.points[1]], r)) || c?.street.junctions.some(r => inside([w.points[0], w.points[1]], r))) continue;
      expect(surface.isPaved(w.points[0], w.points[1], 0)).toBe(false);
      expect(surface.isPaved(w.points[0], w.points[1], y)).toBe(true);
      under++;
    }
    expect(under).toBeGreaterThan(5);
  });
});

function inside([x, z]: [number, number], r: ArrayLike<readonly [number, number]>) {
  let hit = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [ax, az] = r[i], [bx, bz] = r[j];
    if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) hit = !hit;
  }
  return hit;
}
