import { expect, it } from 'vitest';
import { MARKET_ARTS } from '../../src/render/market-art';
import { marketLook } from '../../src/render/market-atlas';
import { FRAGMENT } from '../../src/render/building-material';
import { CITY_SHOPS, CITY_UPSTAIRS, signPick } from '../../src/world/gen/city-catalog';
import type { ShopFront } from '../../src/world/gen/frontage';
import { addSign } from '../../src/world/gen/furniture';
import type { Pt } from '../../src/world/gen/geom';
import { MARKET_SHOPS, marketShop } from '../../src/world/gen/market-catalog';
import { addMarketSigns, CITY_DENSITY, cityDensity } from '../../src/world/gen/market-signs';
import { MeshBuilder } from '../../src/world/gen/mesh';
import { addShopHeaders } from '../../src/world/gen/shop-signs';

const front = (id: number, roadWidth: number): ShopFront => {
  const x = 4600 + (id % 20) * 21, z = 1800 + Math.floor(id / 20) * 30;
  return { id: id * 97, a: [x, z], b: [x + 20, z], normal: [0, -1], baseY: 0, height: 13, roadWidth, depth: 0, bays: 5, code: 123 };
};

it('全市圖集的店家不重複、字數放得下，每家都有自己的商品圖，也不和逢甲同名', () => {
  expect(CITY_SHOPS).toHaveLength(MARKET_SHOPS.length);
  expect(CITY_UPSTAIRS).toHaveLength(8);
  expect(new Set([...CITY_SHOPS, ...MARKET_SHOPS].map(s => s.name)).size).toBe(32);
  CITY_SHOPS.forEach((s, i) => {
    expect(s.name.length).toBeLessThanOrEqual(5);
    expect(marketLook(s, i)).toBeDefined();
    expect(MARKET_ARTS).toContain(s.art);
    expect(CITY_SHOPS.findIndex(o => o.art === s.art)).toBe(i);
  });
});

it('任何方向、路寬的街道，正對面 9 m 內都不是同一家店，同側 30 m 內也不重複', () => {
  for (let deg = 0; deg < 360; deg += 7) {
    const r = deg * Math.PI / 180, d: Pt = [Math.cos(r), Math.sin(r)], n: Pt = [-d[1], d[0]];
    for (const width of [6, 12, 18, 26]) for (let s = 0; s < 120; s += 2.5) {
      const x = 3352 + d[0] * s, z = -209 + d[1] * s;
      const here = marketShop([x, z], n);
      for (let k = -9; k <= 9; k += 1.5) {
        expect(marketShop([x + d[0] * k - n[0] * -width, z + d[1] * k - n[1] * -width], [-n[0], -n[1]])).not.toBe(here);
      }
      for (let k = 3.5; k <= 30; k += 3.5) expect(marketShop([x + d[0] * k, z + d[1] * k], n)).not.toBe(here);
    }
  }
});

it('幹道的招牌最多，巷弄最少，全部使用全市圖集', () => {
  expect([12, 8, 4.5].map(cityDensity)).toEqual([CITY_DENSITY.arterial, CITY_DENSITY.street, CITY_DENSITY.lane]);
  const faces = [14, 8, 4.5].map(width => {
    const m = new MeshBuilder({ wall: true });
    addMarketSigns(m, Array.from({ length: 60 }, (_, i) => front(i, width)), []);
    const u = Array.from({ length: m.vertexCount }, (_, i) => m.wall![i * 3]).filter(v => v < -0.5);
    expect(u.every(v => v < -5 && v > -6)).toBe(true);
    return u.length;
  });
  expect(faces[0]).toBeGreaterThan(faces[1] * 1.4);
  expect(faces[1]).toBeGreaterThan(faces[2] * 1.8);
  expect(faces[2]).toBeGreaterThan(0);
});

it('一般街區每家店隨機掛直招或橫招，少數兩種都有，沒有店家漏掛', () => {
  const fronts = Array.from({ length: 200 }, (_, i) => front(i, 14));
  const hung = addMarketSigns(new MeshBuilder({ wall: true }), fronts, []);
  const m = new MeshBuilder({ wall: true });
  addShopHeaders(m, fronts, [], hung);
  const total = 1000, headers = m.vertexCount / 4, both = headers + hung.size - total;
  expect(hung.size / total).toBeGreaterThan(0.3);
  expect(hung.size / total).toBeLessThan(0.5);
  expect(both / hung.size).toBeGreaterThan(0.12);
  expect(both / hung.size).toBeLessThan(0.28);
});

it('原有直招的店抽籤後，直招與橫招至少掛一種，三種組合都有', () => {
  const count = { tall: 0, wide: 0, both: 0 };
  const colors = { signBoards: [[200, 0, 0]] } as unknown as Parameters<typeof addSign>[6];
  for (let i = 0; i < 600; i++) {
    const f = { ...front(i, 8), bays: 1 };
    f.b = [f.a[0] + 4, f.a[1]];
    const board = { p: [f.a[0] + 2, f.a[1]] as Pt, a: -Math.PI / 2, c: 0 };
    const tall = new MeshBuilder({ wall: true }), wide = new MeshBuilder({ wall: true });
    addSign(tall, board.p, board.a, 3.5, 7, 0, colors);
    addShopHeaders(wide, [f], [board]);
    const pick = tall.vertexCount ? wide.vertexCount ? 'both' : 'tall' : 'wide';
    expect(tall.vertexCount + wide.vertexCount).toBeGreaterThan(0);
    expect(pick).toBe(signPick(board.p));
    count[pick]++;
  }
  expect(count.tall / 600).toBeCloseTo(0.45, 1);
  expect(count.wide / 600).toBeCloseTo(0.4, 1);
  expect(count.both).toBeGreaterThan(50);
});

it('新招牌的白底夜裡壓低亮度，原店招不受影響', () => {
  expect(FRAGMENT).toMatch(/float glare = marketSign \? smoothstep/);
  expect(FRAGMENT).toMatch(/uNight \* boardLight \* \(1\.0 - 0\.42 \* glare\)/);
});
