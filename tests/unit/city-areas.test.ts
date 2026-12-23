// 全市一次更新（docs/decisions/0064）：分區、招牌密度、保留區、攤位、旱溪夜市
import { describe, expect, it } from 'vitest';
import { KIND } from '../../src/config/buildings';
import { MARKET_ARTS } from '../../src/render/market-art';
import { marketLook } from '../../src/render/market-atlas';
import { stallsOf, furnitureCollision, buildFurniture } from '../../src/world/chunks';
import { CAMPUS_SHOPS, CAMPUS_UPSTAIRS, FACTORY_NAMES, GROVE_SHOPS, LUX_SHOPS, LUX_UPSTAIRS } from '../../src/world/gen/area-catalog';
import { addFactoryName, addGroveDetails, GROVE_REACH } from '../../src/world/gen/area-details';
import { DISTRICT, districtAt, districtFacade, generalLook, nearOpera, onGongyi } from '../../src/world/gen/district';
import type { Pt } from '../../src/world/gen/geom';
import type { ShopFront } from '../../src/world/gen/frontage';
import { signLight, signSet } from '../../src/world/gen/market-catalog';
import { addMarketSigns, AREA_DENSITY, CITY_DENSITY, GONGYI_DENSITY, MARKET_DENSITY } from '../../src/world/gen/market-signs';
import { addTent, CART_DEPTH, CART_LEN, STALL_PITCH, TENT_BACK, TENT_FRONT } from '../../src/world/gen/market-stalls';
import { shopId } from '../../src/world/gen/shop-signs';
import { CODE_DISTRICT, GLOW_CODE, MeshBuilder } from '../../src/world/gen/mesh';
import { FLOOD_POLES, hasNightMarket, MARKET_POSTS, MARKET_SITE, NIGHT_STALLS } from '../../src/world/gen/night-market';
import { pointInPolygon } from '../../src/world/gen/geom';
import { addRoofProps, type RoofPropColors } from '../../src/world/gen/roof-props';
import { loadWorld } from '../helpers/load-map';

const OPERA: Pt = [-1980, 335];
const wall: [number, number, number] = [230, 220, 205];
const world = loadWorld('range-a');
/** 每個三角形的幾何法線都要和頂點法線同側，否則會被背面剔除。 */
function facesOutward(m: MeshBuilder) {
  for (let i = 0; i < m.idx.length; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => m.idx[i + k] * 3), p = m.pos, n = m.nor;
    const u = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], v = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    const g = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (Math.hypot(...g) < 1e-7) continue;
    if (g[0] * n[a] + g[1] * n[a + 1] + g[2] * n[a + 2] <= 0) return false;
  }
  return true;
}

describe('分區與保留區', () => {
  it('太平路、育才街歸一中街，中區老街屋留在南側', () => {
    expect(districtAt([2362, 1959])?.zone.id).toBe(DISTRICT.campus);
    expect(districtAt([390, 1900])?.zone.id).toBe(DISTRICT.grove);
    expect(districtAt([1930, 2650])?.zone.id).toBe(DISTRICT.central);
  });
  it('國家歌劇院周邊維持原本招牌與立面', () => {
    for (let a = 0; a < 12; a++) {
      const p: Pt = [OPERA[0] + Math.cos(a) * 300, OPERA[1] + Math.sin(a) * 300];
      expect(nearOpera(p)).toBe(true);
      for (let id = 0; id < 40; id++) expect(signSet(shopId(p, id), p)).toBeUndefined();
      for (let id = 0; id < 60; id++) {
        expect([DISTRICT.seventh, DISTRICT.neutral]).toContain(districtFacade(p, KIND.Apartment, 70, id, wall)?.style);
        expect([DISTRICT.seventh, DISTRICT.neutral]).toContain(districtFacade(p, KIND.House, 12, id, wall, true)?.style);
      }
    }
  });
  it('一般街區依建築類型套用樣式，學校、廟宇、公共建築不變', () => {
    const p: Pt = [5700, 2450], seen = new Set<number>();
    for (let id = 0; id < 400; id++) seen.add(generalLook([p[0] + id * 90, p[1]], KIND.House, 11, id)!.style);
    for (const s of [DISTRICT.grille, DISTRICT.pebble, DISTRICT.eave, DISTRICT.modern]) expect(seen).toContain(s);
    expect(generalLook(p, KIND.Apartment, 48, 7)?.style).toBe(DISTRICT.tower);
    expect(generalLook(p, KIND.Low, 5, 7)?.style).toBe(DISTRICT.metal);
    for (const k of [KIND.School, KIND.Temple, KIND.Public]) expect(generalLook(p, k, 12, 7)).toBeUndefined();
  });
});

describe('招牌目錄', () => {
  const sets = { campus: [CAMPUS_SHOPS, CAMPUS_UPSTAIRS], lux: [LUX_SHOPS, LUX_UPSTAIRS], grove: [GROVE_SHOPS, FACTORY_NAMES] } as const;
  it('每套 16 家店、8 面樓上招牌，都有自繪圖與配色，店名不超過五個字', () => {
    for (const [shops, upstairs] of Object.values(sets)) {
      expect(shops).toHaveLength(16);
      expect(upstairs).toHaveLength(8);
      expect(new Set(shops.map(s => s.name)).size).toBe(16);
      [...shops, ...upstairs].forEach((s, i) => { expect([...s.name].length).toBeLessThanOrEqual(5); expect(marketLook(s, i)).toBeDefined(); });
      for (const s of shops) expect(MARKET_ARTS).toContain(s.art);
    }
  });
  it('疏密順序：逢甲 > 一中街 > 中區與一般街區 > 七期 > 草悟道', () => {
    // 中區和一般街區同一組密度（0063 已上線，外觀不變）。
    const order = [MARKET_DENSITY, AREA_DENSITY.campus, CITY_DENSITY.arterial, CITY_DENSITY.street, AREA_DENSITY.lux, AREA_DENSITY.grove].map(d => d.big + d.tall);
    for (let i = 1; i < order.length; i++) expect(order[i]).toBeLessThan(order[i - 1]);
  });
});

describe('攤位', () => {
  it('機車只停文華路：一中街三條路旁有攤位但沒有機車', () => {
    let campus = 0;
    for (const c of world.chunks.values()) {
      const s = stallsOf(c);
      const tents = s.carts.filter(k => k.tent);
      campus += tents.length;
      if (tents.length) for (const [x, z] of s.scooters.map(q => q.p)) expect(Math.hypot(x - 2480, z - 1650)).toBeGreaterThan(1500);
    }
    expect(campus).toBeGreaterThan(20);
  });
  it('四個方向的尖頂帆布都朝外，柱子不發光', () => {
    for (const n of [[0, 1], [1, 0], [0, -1], [-0.6, 0.8]] as Pt[]) {
      const m = new MeshBuilder({ wall: true });
      addTent(m, [0, 0], n, 1);
      expect(facesOutward(m)).toBe(true);
      m.wall!.forEach((v, i) => { if (i % 3 === 1 && v === GLOW_CODE) expect(m.pos[i]).toBeGreaterThan(2.3); });
    }
  });
});

it('一中街帆布四角都不插進建築', () => {
  for (const c of world.chunks.values()) for (const { p, n } of stallsOf(c).carts.filter(k => k.set === 'campus')) {
    const h = STALL_PITCH / 2 - 0.02;
    for (const u of [-h, h]) for (const v of [CART_DEPTH / 2 + TENT_FRONT, -CART_DEPTH / 2 - TENT_BACK]) {
      const q: Pt = [p[0] + n[1] * u + n[0] * v, p[1] - n[0] * u + n[1] * v];
      for (const b of c.buildings) expect(pointInPolygon(q, b.rings[0])).toBe(false);
    }
  }
});

it('逢甲與中區南側不混入一般街區的樣式', () => {
  const extra = [DISTRICT.grille, DISTRICT.pebble, DISTRICT.eave, DISTRICT.modern, DISTRICT.tower] as number[];
  for (const c of world.chunks.values()) for (const b of c.buildings) {
    const p = b.rings[0][0], area = districtAt(p);
    if (!area || (area.zone.id !== DISTRICT.fengjia && !(area.zone.id === DISTRICT.central && p[1] > 2110))) continue;
    expect(extra).not.toContain(districtFacade(p, b.t, b.h, b.id, wall, b.s)?.style);
  }
});

it('公益路沿線用七期招牌，且比七期其他街道大', () => {
  expect(onGongyi([-1700, 1648])).toBe(true);
  expect(onGongyi([-1700, 1560])).toBe(false);
  expect(GONGYI_DENSITY.tall).toBeGreaterThan(AREA_DENSITY.lux.tall);
  expect(GONGYI_DENSITY.size[0]).toBeGreaterThan(AREA_DENSITY.lux.size[0]);
});

it('轉角看板只掛在兩面垂直臨街的大樓，前後臨街的不掛', () => {
  const face = (normal: Pt): ShopFront => ({ a: [2480, 1900], b: [2490, 1900], normal, baseY: 0, id: 7, code: 0, bays: 1, height: 24, roadWidth: 8, depth: 0 }) as unknown as ShopFront;
  const count = (all: ShopFront[]) => { const m = new MeshBuilder({ wall: true }); addMarketSigns(m, [all[0]], [], all); return m.vertexCount; };
  expect(signSet(0, [2485, 1900])).toBe('campus');
  const one = count([face([0, -1])]);
  expect(count([face([0, -1]), face([0, 1])])).toBe(one);
  expect(count([face([0, -1]), face([1, 0])])).toBeGreaterThan(one);
});

it('公益路的招牌夜裡都亮著，其他街道照原本亮度', () => {
  expect(signLight([-1700, 1648], 0)).toBe(0.8);
  expect(signLight([-1700, 1500], 0)).toBe(0);
});

describe('旱溪夜市', () => {
  const cell = [...world.chunks.values()].filter(hasNightMarket);
  it('只在一格內，攤位都在場地裡，避開建築、樹與道路', () => {
    expect(cell).toHaveLength(1);
    expect(NIGHT_STALLS.length).toBeGreaterThan(100);
    const c = cell[0], trees = c.furniture.trees as unknown as Pt[];
    for (const { p } of NIGHT_STALLS) {
      expect(p[0]).toBeGreaterThan(MARKET_SITE.x0); expect(p[0]).toBeLessThan(MARKET_SITE.x1);
      expect(p[1]).toBeGreaterThan(MARKET_SITE.z0); expect(p[1]).toBeLessThan(MARKET_SITE.z1);
      for (const b of c.buildings) expect(pointInPolygon(p, b.rings[0])).toBe(false);
    }
    for (const p of MARKET_POSTS) for (const t of trees) expect(Math.hypot(p[0] - t[0], p[1] - t[1])).toBeGreaterThan(1.5);
  });
  it('背對背攤位不重疊，面對面走道夠車子通過', () => {
    const rows = [...new Set(NIGHT_STALLS.map(s => s.p[1]))].sort((a, b) => a - b);
    // 背對背兩排的棚架與帆布不能越過中線互相穿插。
    for (let i = 1; i < rows.length; i += 2) expect(rows[i] - rows[i - 1]).toBeGreaterThan(2 * (2 * 1.34 - CART_DEPTH / 2 - TENT_FRONT));
    const aisles = rows.filter((_, i) => i % 2).slice(0, -1).map((z, i) => rows[2 * i + 2] - z - CART_DEPTH);
    for (const w of aisles) expect(w).toBeGreaterThan(6);
    for (const p of FLOOD_POLES) for (const s of NIGHT_STALLS) expect(Math.abs(s.p[0] - p[0]) > CART_LEN / 2 + 0.2 || Math.abs(s.p[1] - p[1]) > CART_DEPTH / 2 + 0.2).toBe(true);
  });
  it('攤車和帆布在只供夜間顯示的網格，碰撞日夜相同', () => {
    const f = buildFurniture(cell[0]);
    expect(f.nightOnly!.index.length).toBeGreaterThan(1000);
    expect(furnitureCollision(cell[0]).boxes.length).toBeGreaterThanOrEqual(NIGHT_STALLS.length);
    const other = [...world.chunks.values()].find(c => !hasNightMarket(c))!;
    expect(buildFurniture(other).nightOnly).toBeUndefined();
  });
});

it('草悟道物件不發光的部分貼牆，物件都在伸出上限內', () => {
  const m = new MeshBuilder({ wall: true });
  for (let id = 0; id < 80; id++) addGroveDetails(m, [{ id, code: 0, a: [390, 1900], b: [402, 1900], normal: [0, -1], baseY: 0, height: 10, roadId: 1, roadWidth: 8, depth: 0, bays: 3 }]);
  expect(m.pos.length).toBeGreaterThan(0);
  m.pos.forEach((v, i) => { if (i % 3 === 2) { expect(v).toBeLessThanOrEqual(1900.01); expect(v).toBeGreaterThan(1900 - GROVE_REACH - 0.05); } });
});

it('廠名只掛在工業區大廠房的長邊，順逆時針外框都朝外', () => {
  const ring: Pt[] = [[0, 0], [60, 0], [60, 40], [0, 40]], code = DISTRICT.industrial * CODE_DISTRICT;
  for (const r of [ring, [...ring].reverse()]) {
    const m = new MeshBuilder({ wall: true });
    expect(addFactoryName(m, r, 9.6, 3, code)).toBe(2);
    expect(facesOutward(m)).toBe(true);
    for (let i = 0; i < m.pos.length; i += 3) expect(pointInPolygon([m.pos[i], m.pos[i + 2]], ring)).toBe(false);
  }
  expect(addFactoryName(new MeshBuilder({ wall: true }), ring, 9.6, 3, 0)).toBe(0);
});

it('仿古典高樓有圓塔，老宿舍有斜屋頂，面都朝外；窄屋頂不硬塞圓塔', () => {
  const colors = { wall, shed: [[180, 188, 190]], roof: [167, 171, 178], tank: [235, 235, 232] } as RoofPropColors;
  const draw = (w: number, d: number, style: number, kind: 1 | 2, floors: number) => {
    const m = new MeshBuilder({ wall: true });
    addRoofProps(m, { ring: [[0, 0], [w, 0], [w, d], [0, d]], y: floors * 3.2 }, kind, floors, 11, colors, style);
    return m;
  };
  const dome = draw(30, 20, DISTRICT.classic, KIND.Apartment, 20);
  expect(Math.max(...dome.pos.filter((_, i) => i % 3 === 1))).toBeGreaterThan(64 + 9);
  expect(facesOutward(dome)).toBe(true);
  expect(Math.max(...draw(30, 5, DISTRICT.classic, KIND.Apartment, 20).pos.filter((_, i) => i % 3 === 1), 64)).toBeLessThan(64 + 9);
  const gable = draw(12, 8, DISTRICT.dorm, KIND.House, 2);
  expect(gable.pos.length).toBeGreaterThan(0);
  expect(facesOutward(gable)).toBe(true);
});
