import { expect, it } from 'vitest';
import { GLOW_CODE, MeshBuilder } from '../../src/world/gen/mesh';
import { shopBrightness } from '../../src/world/gen/night-shops';
import { ATLAS_SIZE, SHOPS, addShopHeaders, shopId, signFace, signRect } from '../../src/world/gen/shop-signs';

it('直橫兩套字圖的內容完整且沒有疊格', () => {
  const seen = new Set<number>();
  for (const h of [true, false]) for (let i = 0; i < SHOPS.length; i++) {
    const box = signRect(i, h);
    for (let x = box.x; x < box.x + box.w; x += 128) for (let y = box.y; y < box.y + box.h; y += 128) {
      expect(Math.max(x,y)).toBeLessThan(ATLAS_SIZE);
      const k = y * ATLAS_SIZE + x;
      expect(seen.has(k)).toBe(false);
      seen.add(k);
    }
  }
  expect(seen.size * 128 ** 2).toBe(ATLAS_SIZE ** 2);
});

it('由道路兩端看直招都清楚正向，保留網格原本的材質代碼', () => {
  for (const side of [-1, 1]) {
    const m = new MeshBuilder({wall:true});
    signFace(m, [0,0], [0,side], 1, 3, 6, 14, false);
    expect(m.code).toBe(0);
    expect(m.wall![1]).toBe(GLOW_CODE);
    expect(m.pos[3] - m.pos[0]).toBe(side);
    expect(-m.wall![3]).toBeGreaterThan(-m.wall![0]);
    expect(m.wall![8]).toBeGreaterThan(m.wall![2]);
  }
});

// 七期保留原圖集。一般街區的招牌見 city-signs.test.ts。
const X = -1700, Z = 540;

it('橫招跟隨一樓高度，同牆直招優先，忽略背向的店名', () => {
  const m = new MeshBuilder({wall:true});
  addShopHeaders(m, [{id:12, code: 123, a:[X,Z], b:[X+5,Z], depth:1.5, bays:1, normal:[0,-1], baseY:12}],
    [{p:[X+2.5,Z],a:Math.PI/2,c:2},{p:[X+3,Z],a:-Math.PI/2,c:4}]);
  expect(m.pos[1]).toBeCloseTo(14.35);
  expect(m.pos[2]).toBeCloseTo(Z-0.025);
  const b = signRect(shopId([X+3,Z],4), true);
  expect(-1-m.wall![0]).toBeCloseTo((b.x+5)/ATLAS_SIZE);
  expect(m.wall![2]).toBeCloseTo(1-(b.y+b.h-5)/ATLAS_SIZE);
});

it('斜街寬窄 1–5 個開間各一面，依柱距置中且不拉伸圖集，對應實際店格夜間亮度', () => {
  for (const [width, bays] of [[2.55, 1], [6.298, 2], [10.253, 3], [16.07, 4], [22.108, 5], [28, 5]]) {
    const m = new MeshBuilder({wall:true});
    const pitch = width / bays, code = 123;
    addShopHeaders(m, [{ id: 12, code, a: [X, Z], b: [X + 0.6 * width, Z + 0.8 * width],
      normal: [0.8, -0.6], depth: 1.05, bays, baseY: -10 }], []);
    expect(m.vertexCount).toBe(bays * 4);
    expect(m.idx).toHaveLength(bays * 6);
    const along = (i: number) => (m.pos[i] - X) * 0.6 + (m.pos[i + 2] - Z) * 0.8;
    for (let bay = 0; bay < bays; bay++) {
      const i = 12 * bay, left = along(i + 3), right = along(i);
      expect(left - pitch * bay).toBeGreaterThanOrEqual(0.30 - 1e-6);
      expect(pitch * (bay + 1) - right).toBeGreaterThanOrEqual(0.30 - 1e-6);
      expect((left + right) / 2).toBeCloseTo(pitch * (bay + 0.5));
      expect((m.pos[i] - X) * 0.8 - (m.pos[i + 2] - Z) * 0.6).toBeCloseTo(0.025);
      const low = m.pos[i + 1] + 10, high = m.pos[i + 7] + 10;
      expect(low).toBeGreaterThanOrEqual(2.35 - 1e-6);
      expect(high).toBeLessThanOrEqual(2.99 + 1e-6);
      expect((right - left) / (high - low)).toBeCloseTo(502 / 118, 6);
      expect(m.col[i]).toBe(Math.round(255 * shopBrightness(code, bay)));
    }
  }
});

it('直招在字面外但仍在本開間時配對，鄰格不借用其店名', () => {
  const m = new MeshBuilder({wall:true});
  addShopHeaders(m, [{id:12, code:123, a:[X,Z], b:[X+11,Z], depth:1.75, bays:2, normal:[0,-1], baseY:0}],
    [{p:[X+0.5,Z],a:-Math.PI/2,c:4}, {p:[X+6,Z],a:-Math.PI/2,c:1}]);
  for (const [i, title] of [[0,shopId([X+0.5,Z],4)], [12,shopId([X+6,Z],1)]]) {
    const rect = signRect(title, true);
    expect(-1 - m.wall![i]).toBeCloseTo((rect.x + 5) / ATLAS_SIZE);
    expect(m.wall![i + 2]).toBeCloseTo(1 - (rect.y + rect.h - 5) / ATLAS_SIZE);
  }
});
