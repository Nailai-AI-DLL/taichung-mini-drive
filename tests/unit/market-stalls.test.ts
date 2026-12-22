import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { SCOOTER_LEN, SCOOTER_SLOT, furnitureShow, setFurnitureShow } from '../../src/config/furniture';
import { buildFurniture, decodeWorld, furnitureCollision, type ChunkSrc } from '../../src/world/chunks';
import { pointInPolygon, type Pt } from '../../src/world/gen/geom';
import { MeshBuilder } from '../../src/world/gen/mesh';
import {
  addCart, AWNING_BACK_Y, AWNING_FRONT_Y, AWNING_OUT, CART_DEPTH, CART_H, CART_LEN, marketStalls, STALL_CURB_GAP, STALL_PITCH,
} from '../../src/world/gen/market-stalls';
import { MARKET_STREETS } from '../../src/world/gen/market-streets';

const world = decodeWorld(JSON.parse(readFileSync('public/map/range-a/world.json', 'utf8')));
const near = [...world.chunks.values()].filter(c => c.rect.maxX > -1650 && c.rect.minX < -1300 && c.rect.maxZ > -2150 && c.rect.minZ < -900);
const tile = (c: ChunkSrc) => near.filter(o => Math.floor(o.cx / 4) === Math.floor(c.cx / 4) && Math.floor(o.cz / 4) === Math.floor(c.cz / 4) && o.buildings.length);
const sets = near.map(c => ({ c, ...marketStalls(c, tile(c)) }));
const carts = sets.flatMap(s => s.carts);
const bikes = sets.flatMap(s => s.scooters.flatMap(r => Array.from({ length: r.n }, (_, i) => ({
  p: [r.p[0] + Math.cos(r.a) * i * SCOOTER_SLOT, r.p[1] + Math.sin(r.a) * i * SCOOTER_SLOT] as Pt, f: r.f }))));
const shown = { ...furnitureShow };
afterAll(() => setFurnitureShow(shown));

const corners = (p: Pt, n: Pt, ha: number, hb: number) => [[1, 1], [1, -1], [-1, 1], [-1, -1], [0, 0]].map(([i, j]): Pt =>
  [p[0] + n[1] * ha * i + n[0] * hb * j, p[1] - n[0] * ha * i + n[1] * hb * j]);
const boxes = [
  ...carts.map(c => corners(c.p, c.n, CART_LEN / 2, CART_DEPTH / 2)),
  ...bikes.map(b => corners(b.p, [Math.cos(b.f), Math.sin(b.f)], 0.3, SCOOTER_LEN / 2)),
];
const lineDist = (p: Pt, pts: readonly Pt[]) => Math.min(...pts.slice(1).map((b, i) => {
  const a = pts[i], dx = b[0] - a[0], dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
}));

// 先比範圍框再做精確判斷，否則數百個物件逐一比對數千棟建築，電腦忙碌時會逾時。
const boxed = (pts: Pt[], pad = 0) => {
  const xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
  return { pts, x0: Math.min(...xs) - pad, x1: Math.max(...xs) + pad, z0: Math.min(...zs) - pad, z1: Math.max(...zs) + pad };
};
const around = (p: Pt, b: ReturnType<typeof boxed>) => p[0] >= b.x0 && p[0] <= b.x1 && p[1] >= b.z0 && p[1] <= b.z1;
const rings = near.flatMap(c => c.buildings.map(b => boxed(b.rings[0])));
const inBuilding = (p: Pt) => rings.some(r => around(p, r) && pointInPolygon(p, r.pts));

describe('文華路攤位與機車', () => {
  it('整條街有足夠密度，不侵入建築，也不占任何車道', () => {
    expect(carts.length).toBeGreaterThan(80);
    expect(bikes.length).toBeGreaterThan(200);
    const roads = near.flatMap(c => c.roads.filter(r => !r.elev?.some(y => y > 2)))
      .map(r => ({ half: r.width / 2, ...boxed(r.pts, r.width / 2) }));
    const points = boxes.flat();
    expect(points.filter(inBuilding)).toEqual([]);
    expect(points.filter(p => roads.some(r => around(p, r) && lineDist(p, r.pts) <= r.half))).toEqual([]);
    expect(points.filter(p => MARKET_STREETS.some(s => lineDist(p, s.pts) <= s.curb))).toEqual([]);
  });

  it('攤車彼此、攤車與機車不重疊', () => {
    const inside = (p: Pt, c: (typeof carts)[number]) => {
      const x = p[0] - c.p[0], z = p[1] - c.p[1];
      return Math.abs(x * c.n[1] - z * c.n[0]) < CART_LEN / 2 && Math.abs(x * c.n[0] + z * c.n[1]) < CART_DEPTH / 2;
    };
    const hits = boxes.flatMap((box, i) => carts.filter((c, j) => i !== j && box.some(p => inside(p, c))));
    expect(hits).toEqual([]);
  });

  it('相鄰與隔街相對的攤位不是同一家', () => {
    const twins = carts.filter((c, i) => carts.some((o, j) => i !== j && o.shop === c.shop && Math.hypot(o.p[0] - c.p[0], o.p[1] - c.p[1]) < 7.5));
    expect(twins.length).toBeLessThanOrEqual(carts.length * 0.02);
  });

  it('全市機車開關關閉時，只有文華路有機車，畫面與碰撞數量一致', () => {
    setFurnitureShow({ trees: true, scooters: false });
    const { c } = sets.reduce((a, b) => (a.carts.length > b.carts.length ? a : b));
    const m = buildFurniture(c), hit = furnitureCollision(c);
    const count = m.scooters.length / 4;
    expect(count).toBeGreaterThan(0);
    const rows = hit.boxes.filter(b => b.hz === SCOOTER_LEN / 2);
    expect(Math.round(rows.reduce((n, b) => n + (b.hx * 2) / SCOOTER_SLOT, 0))).toBe(count);
    expect(hit.boxes.some(b => b.h === CART_H)).toBe(true);
    for (const o of world.chunks.values()) {
      if (near.includes(o) || !o.furniture.scooters.length) continue;
      expect(buildFurniture(o).scooters.length).toBe(0);
      break;
    }
  });

  it('最密的一格不逐點比對整區建築（曾需 1.5 秒，會卡住載入）', () => {
    const { c } = sets.reduce((a, b) => (a.carts.length > b.carts.length ? a : b));
    const cells = tile(c);
    const times = Array.from({ length: 5 }, () => {
      const t = performance.now();
      marketStalls(c, cells);
      return performance.now() - t;
    });
    expect(Math.min(...times)).toBeLessThan(60);
  });

  it('攤位多半連成長棚，棚面不插進建築，也不越過路緣', () => {
    const joined = carts.filter(c => carts.some(o => o !== c && Math.abs(Math.hypot(o.p[0] - c.p[0], o.p[1] - c.p[1]) - STALL_PITCH) < 0.15));
    expect(joined.length / carts.length).toBeGreaterThan(0.85);
    expect(AWNING_OUT).toBeLessThan(STALL_CURB_GAP);
    const rear = carts.flatMap(c => [-1, 0, 1].map((i): Pt => {
      const v = CART_DEPTH / 2 + c.back - 0.05;
      return [c.p[0] - c.n[0] * v + c.n[1] * i, c.p[1] - c.n[1] * v - c.n[0] * i];
    }));
    expect(rear.filter(inBuilding)).toEqual([]);
  });

  it('攤位網格落在長棚範圍內，結束後還原建築代碼，三角形有上限', () => {
    for (let seed = 0; seed < 5000; seed += 257) {
      const m = new MeshBuilder({ wall: true }), back = 1.6;
      m.code = 7;
      addCart(m, { p: [0, 0], n: [0, 1], shop: 0, seed, back, roof: 1 });
      expect(m.code).toBe(7);
      for (let i = 0; i < m.pos.length; i += 3) {
        expect(Math.abs(m.pos[i])).toBeLessThanOrEqual(STALL_PITCH / 2 + 1e-4);
        expect(m.pos[i + 2]).toBeLessThanOrEqual(CART_DEPTH / 2 + AWNING_OUT + 1e-4);
        expect(m.pos[i + 2]).toBeGreaterThanOrEqual(-CART_DEPTH / 2 - back - 1e-4);
        expect(m.pos[i + 1]).toBeGreaterThanOrEqual(0);
        expect(m.pos[i + 1]).toBeLessThanOrEqual(AWNING_BACK_Y + 1e-4);
      }
      expect(m.idx.length / 3).toBeLessThan(200);
    }
    expect(AWNING_FRONT_Y).toBeGreaterThan(CART_H);
  });
});
