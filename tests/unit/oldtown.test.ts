import { expect, it } from 'vitest';
import { KIND } from '../../src/config/buildings';
import { DISTRICT, HERITAGE_SHARE, MIYAHARA_KEEP, districtFacade } from '../../src/world/gen/district';
import { AWNING_OUT, addOldTownDetails } from '../../src/world/gen/oldtown';
import { OLD_SHOPS, OLD_UPSTAIRS } from '../../src/world/gen/oldtown-catalog';
import { CITY_SHOPS } from '../../src/world/gen/city-catalog';
import { upstairsShop } from '../../src/world/gen/market-catalog';
import { CODE_DISTRICT, MeshBuilder, packBuildingCode } from '../../src/world/gen/mesh';
import type { ShopFront } from '../../src/world/gen/frontage';
import type { Pt } from '../../src/world/gen/geom';

const look = (p: Pt, id: number, shop = true, h = 12.8) => districtFacade(p, KIND.House, h, id, [150, 150, 150], shop)?.style;
const front = (id: number, style: number, depth = 0, height = 12): ShopFront => ({ id, code: style * CODE_DISTRICT + packBuildingCode(KIND.House, true, id & 255),
  a: [0, 0], b: [12, 0], normal: [0, -1], baseY: 3, height, depth, bays: 3, roadWidth: 8 });
const ids = Array.from({ length: 600 }, (_, i) => i * 37 + 5);

it('中區約六成低矮店屋是老街屋，宮原眼科周邊、高樓、無店面與其他區域維持原樣', () => {
  const n = ids.filter(id => look([2070, 2730], id) === DISTRICT.heritage).length / ids.length;
  expect(Math.abs(n - HERITAGE_SHARE)).toBeLessThan(0.07);
  for (const id of ids) {
    expect(look([MIYAHARA_KEEP.x - 60, MIYAHARA_KEEP.z - 40], id)).not.toBe(DISTRICT.heritage);
    expect(look([2070, 2730], id, false)).not.toBe(DISTRICT.heritage);
    expect(look([2070, 2730], id, true, 25)).not.toBe(DISTRICT.heritage);
    expect(look([-3500, -1500], id)).not.toBe(DISTRICT.heritage);
  }
});

it('同一條街 24 m 內樓上招牌不重複，分屬不同棟也一樣', () => {
  for (let k = 0; k < 24; k++) {
    const a = k * Math.PI / 12 + 0.03, n: Pt = [Math.cos(a), Math.sin(a)], t: Pt = [-n[1], n[0]];
    for (let s = 0; s < 60; s += 4.5) {
      const near = [0, 4.5, 9, 13.5].map(d => upstairsShop([2000 + t[0] * (s + d), 2500 + t[1] * (s + d)], n));
      expect(new Set(near).size).toBe(4);
    }
  }
});

it('帆布棚與山牆不伸出範圍，只出現在中區，內縮騎樓不掛棚', () => {
  let cloth = 0;
  for (const id of ids.slice(0, 200)) {
    const m = new MeshBuilder({ wall: true });
    addOldTownDetails(m, [front(id, DISTRICT.neutral)], () => undefined);
    expect(m.vertexCount).toBe(0);
    addOldTownDetails(m, [front(id, DISTRICT.central, 2)], () => undefined);
    expect(m.vertexCount).toBe(0);
    addOldTownDetails(m, [front(id, DISTRICT.heritage)], () => [230, 225, 215]);
    expect(m.vertexCount).toBeGreaterThan(0);
    for (let i = 0; i < m.pos.length; i += 3) {
      const [x, y, z] = m.pos.slice(i, i + 3);
      expect(x).toBeGreaterThan(-0.1); expect(x).toBeLessThan(12.1);
      expect(z).toBeGreaterThanOrEqual(-AWNING_OUT - 1e-6);
      expect(y).toBeGreaterThan(3 + 1.8); expect(y).toBeLessThan(3 + 12 + 1.9);
      if (y < 6) cloth++;
    }
    // 三角形正面與法向量一致，單面材質才看得到。
    for (let i = 0; i < m.idx.length; i += 3) {
      const [a, b, c] = m.idx.slice(i, i + 3).map(v => m.pos.slice(v * 3, v * 3 + 3));
      const u = b.map((v, j) => v - a[j]), v = c.map((w, j) => w - a[j]);
      const g = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const nn = m.nor.slice(m.idx[i] * 3, m.idx[i] * 3 + 3);
      expect(g[0] * nn[0] + g[1] * nn[1] + g[2] * nn[2]).toBeGreaterThan(0);
    }
  }
  expect(cloth).toBeGreaterThan(0);
});

it('老行業目錄填滿圖集且不與全市店名重複', () => {
  expect(OLD_SHOPS).toHaveLength(16);
  expect(OLD_UPSTAIRS).toHaveLength(8);
  const names = [...OLD_SHOPS, ...OLD_UPSTAIRS].map(s => s.name);
  expect(new Set(names).size).toBe(24);
  for (const s of CITY_SHOPS) expect(names).not.toContain(s.name);
  for (const s of OLD_SHOPS) expect(s.name.length).toBeLessThanOrEqual(5);
});
