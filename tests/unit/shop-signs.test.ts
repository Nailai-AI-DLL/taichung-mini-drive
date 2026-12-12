import { expect, it } from 'vitest';
import { GLOW_CODE, MeshBuilder } from '../../src/world/gen/mesh';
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

it('橫招跟隨一樓高度，同牆直招優先，忽略背向的店名', () => {
  const m = new MeshBuilder({wall:true});
  addShopHeaders(m, [{id:12, code: 123, a:[0,0], b:[5,0], depth:1.5, bays:1, normal:[0,-1], baseY:12}],
    [{p:[2.5,0],a:Math.PI/2,c:2},{p:[3,0],a:-Math.PI/2,c:4}]);
  expect(m.pos[1]).toBeCloseTo(14.35);
  expect(m.pos[2]).toBeCloseTo(-0.025);
  const b = signRect(shopId([3,0],4), true);
  expect(-1-m.wall![0]).toBeCloseTo((b.x+5)/ATLAS_SIZE);
  expect(m.wall![2]).toBeCloseTo(1-(b.y+b.h-5)/ATLAS_SIZE);
});
