import { expect, it } from 'vitest';
import { KIND } from '../../src/config/buildings';
import { MARKET_LOOKS, marketLook, QUIET_STYLES } from '../../src/render/market-atlas';
import { MARKET_ARTS } from '../../src/render/market-art';
import { FrontageIndex, type ShopFront } from '../../src/world/gen/frontage';
import type { Pt } from '../../src/world/gen/geom';
import {
  MARKET_ATLAS, MARKET_SHOPS, MARKET_UPSTAIRS, marketRect, marketShop, usesMarket, type MarketPanel,
} from '../../src/world/gen/market-catalog';
import { addMarketSigns, MARKET_CLEARANCE, MARKET_REACH } from '../../src/world/gen/market-signs';
import { MeshBuilder, packBuildingCode } from '../../src/world/gen/mesh';
import { SHOPS } from '../../src/world/gen/shop-signs';

const front = (x: number, z: number, over: Partial<ShopFront> = {}): ShopFront => ({
  id: 27, a: [x, z], b: [x + 20, z], normal: [0, -1], baseY: 5, height: 16, depth: 0, bays: 5, code: 123, ...over,
});
const FENGJIA: Pt = [-1460, -1310];
const build = (fronts: ShopFront[], boards: { p: Pt }[] = []) => {
  const m = new MeshBuilder({ wall: true });
  addMarketSigns(m, fronts, boards);
  return m;
};
const panels = (m: MeshBuilder) => {
  const out: { v: number; u: number }[] = [];
  for (let i = 0; i < m.vertexCount; i++) if (m.wall![i * 3] < -2.5) out.push({ u: -3 - m.wall![i * 3], v: m.wall![i * 3 + 2] });
  return out;
};

it('圖集每格不重疊且不超界，著色器用高度就能分辨三種格子大小', () => {
  const seen = new Set<string>();
  const add = (n: number, panel: MarketPanel) => {
    for (let id = 0; id < n; id++) {
      const r = marketRect(id, panel);
      expect(r.x + r.w).toBeLessThanOrEqual(MARKET_ATLAS);
      expect(r.y + r.h).toBeLessThanOrEqual(MARKET_ATLAS);
      expect([r.x % r.w, r.y % r.h]).toEqual([0, 0]);
      const v = 1 - (r.y + r.h / 2) / MARKET_ATLAS;
      expect([r.w, r.h]).toEqual(v > 0.5 ? [128, 512] : v < 0.25 ? [512, 256] : [512, 128]);
      for (let x = r.x; x < r.x + r.w; x += 128) for (let y = r.y; y < r.y + r.h; y += 128) {
        expect(seen.has(x + ',' + y)).toBe(false);
        seen.add(x + ',' + y);
      }
    }
  };
  for (const panel of ['tall', 'item', 'wide'] as const) add(MARKET_SHOPS.length, panel);
  add(MARKET_UPSTAIRS.length, 'upstairs');
});

it('主字與底色對比足夠，店名不超過五個字', () => {
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map(i => {
      const s = parseInt(hex.slice(i, i + 2), 16) / 255;
      return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4;
    });
    return .2126 * r + .7152 * g + .0722 * b;
  };
  const ratio = (a: string, b: string) => (Math.max(lum(a), lum(b)) + .05) / (Math.min(lum(a), lum(b)) + .05);
  for (const [style, looks] of Object.entries(MARKET_LOOKS)) for (const l of looks) {
    // 帆布另有深色描邊，以描邊和字色計算。
    expect(ratio(l.ink, l.edge ?? l.back)).toBeGreaterThan(4.5);
    expect(ratio(l.bandInk, QUIET_STYLES.includes(style) ? l.back : l.band)).toBeGreaterThan(4.5);
  }
  MARKET_SHOPS.forEach((s, i) => {
    expect(s.name.length).toBeLessThanOrEqual(5);
    expect(marketLook(s, i)).toBeDefined();
    // 每家店都有自繪商品圖，彼此不同。
    expect(MARKET_ARTS).toContain(s.art);
    expect(MARKET_SHOPS.findIndex(o => o.art === s.art)).toBe(i);
  });
});

it('同一地點直橫招取到同一家，同棟十六格內不重複', () => {
  expect(marketShop(FENGJIA, [0, -1])).toBe(marketShop([FENGJIA[0] + 0.01, FENGJIA[1] + 0.01], [0, -1]));
  let taken = 0;
  for (let i = 0; i < 16; i++) {
    const id = marketShop([FENGJIA[0] + i, FENGJIA[1]], [0, -1], taken);
    expect(taken & (1 << id)).toBe(0);
    taken |= 1 << id;
  }
  expect(usesMarket(SHOPS.indexOf('鹽酥雞'))).toBe(true);
  expect(usesMarket(SHOPS.indexOf('早餐店'))).toBe(false);
});

it('七期不掛新招牌，逢甲全部在淨高以上、屋頂線以下，伸出距離有上限', () => {
  const fronts = Array.from({ length: 24 }, (_, i) => front(-1700 + i * 21, -1310, { id: i * 97 }));
  const m = build(fronts);
  expect(panels(m).length).toBeGreaterThan(200);
  for (let i = 0; i < m.pos.length; i += 3) {
    expect(m.pos[i + 1]).toBeGreaterThanOrEqual(5 + Math.min(3.4, MARKET_CLEARANCE) - 1e-4);
    expect(m.pos[i + 1]).toBeLessThanOrEqual(5 + 16);
    expect(-1310 - m.pos[i + 2]).toBeLessThanOrEqual(MARKET_REACH + 0.1);
  }
  expect(m.code).toBe(0);
  expect(build([front(-1700, 540)]).vertexCount).toBe(0);
});

it('一層樓房子不掛側招，已有直招的柱位不疊第二支', () => {
  expect(build([front(...FENGJIA, { height: 3 })]).vertexCount).toBe(0);
  const f = front(...FENGJIA), full = build([f]).vertexCount;
  const boards = Array.from({ length: 5 }, (_, i) => ({ p: [f.a[0] + i * 4 + 0.4, f.a[1]] as Pt }));
  expect(build([f], boards).vertexCount).toBeLessThan(full);
});

it('同棟相鄰開間的二樓大招牌不重複', () => {
  for (let id = 0; id < 200; id++) {
    const m = build([front(...FENGJIA, { id })]);
    // 大招牌面朝道路（法線 z = -1）且位於圖集最下段。每面四個頂點。
    const wide: number[] = [];
    for (let i = 0; i < m.vertexCount; i++) {
      if (m.wall![i * 3] < -2.5 && m.nor[i * 3 + 2] < -0.9) wide.push(i);
    }
    const cells = wide.filter((_, k) => k % 4 === 0).map(i =>
      Math.floor((-3 - m.wall![i * 3]) * 4) + 4 * Math.floor((0.25 - m.wall![i * 3 + 2] - 1e-6) * 8));
    expect(new Set(cells).size).toBe(cells.length);
  }
});

it('招牌牆面不受每格 48 棟上限影響，略過已有店面的牆，也不改變門面清單', () => {
  const road = { pts: [[0, 0], [60, 0]] as Pt[], width: 10, sidewalk: 2 };
  const ring: Pt[] = [[10, 7.5], [50, 7.5], [50, 20], [10, 20]];
  const index = new FrontageIndex([road], [{ rings: [ring] }]);
  const code = packBuildingCode(KIND.Commercial, true, 7);
  const walls = index.signWalls([ring], code, 16, { id: 3, baseY: 2 });
  expect(walls).toHaveLength(1);
  expect(walls[0]).toMatchObject({ bays: 10, height: 16, baseY: 2, depth: 0 });
  expect(walls[0].normal[1]).toBeCloseTo(-1);
  expect(index.signWalls([ring], code, 16, { id: 3, baseY: 2 }, 0)).toHaveLength(0);
  expect(index.shopfronts).toHaveLength(0);
});
