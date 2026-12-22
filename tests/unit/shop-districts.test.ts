import { expect, it } from 'vitest';
import { signInk, signLayout } from '../../src/render/shop-atlas';
import { DISTRICT } from '../../src/world/gen/district';
import type { Pt } from '../../src/world/gen/geom';
import { marketRect, marketShop, signSet } from '../../src/world/gen/market-catalog';
import { MeshBuilder } from '../../src/world/gen/mesh';
import { addShopHeaders, ATLAS_SIZE, shopId, SHOPS, SHOP_DISTRICTS, signRect } from '../../src/world/gen/shop-signs';

const examples: [Pt,number][] = [
  [[-1700,540],DISTRICT.seventh], [[-1460,-1310],DISTRICT.fengjia],
  [[-405,-2580],DISTRICT.shuinan], [[2070,2730],DISTRICT.central], [[4600,1800],DISTRICT.neutral],
];

it('街區核心用各地業種，外圈過渡到住宅，共用同一座標與牆腳的直橫招牌穩定取字', () => {
  for (const [[x,z],district] of examples) {
    const ids = Array.from({length:256}, (_,i) => shopId([x + i%16*3, z + Math.floor(i/16)*3],i));
    expect(ids.filter(id => SHOP_DISTRICTS[id] === district).length).toBeGreaterThan(180);
    expect(ids.every(id => [district, DISTRICT.neutral].includes(SHOP_DISTRICTS[id]))).toBe(true);
    expect(new Set(ids).size).toBeGreaterThanOrEqual(8);
    expect(shopId([x,z],3)).toBe(shopId([x+0.01,z+0.01],3));
  }
  const edge = Array.from({length:256}, (_,i) => shopId([3065,2730],i));
  expect(edge.filter(id => SHOP_DISTRICTS[id] === DISTRICT.central).length).toBeLessThan(20);
});

it('五格街屋先保留末格既有直招，再安排前四格，不改高度、位置或三角形數', () => {
  // 一般街區改為抽籤掛直招或橫招，見 city-signs.test.ts。
  for (const [[x,z]] of examples.filter(([, d]) => d !== DISTRICT.neutral)) {
    const m = new MeshBuilder({wall:true});
    const board = { p:[x+18,z] as Pt, a:-Math.PI/2, c:4 };
    addShopHeaders(m, [{id:27, a:[x,z], b:[x+20,z], normal:[0,-1], baseY:0, depth:1.5, bays:5, code:123}], [board]);
    const titles = new Set<string>();
    for (let i=0;i<5;i++) {
      const k=i*12;
      titles.add([m.wall![k],m.wall![k+2]].join(','));
      expect(m.pos[k+1]).toBeCloseTo(2.35);
      expect(m.pos[k+2]).toBeCloseTo(z-0.025);
    }
    const title = shopId(board.p,board.c);
    // 逢甲業種與一般街區改用專用圖集，直招與橫招仍須是同一家店。
    const market = signSet(title, board.p);
    const last = market ? marketRect(marketShop(board.p,[0,-1]),'wide') : signRect(title,true);
    const inset = market ? 4 : 5;
    expect((market === 'market' ? -3 : market ? -5 : -1)-m.wall![48]).toBeCloseTo((last.x+inset)/ATLAS_SIZE);
    expect(m.wall![50]).toBeCloseTo(1-(last.y+last.h-inset)/ATLAS_SIZE);
    expect(titles.size).toBe(5);
    expect(m.idx).toHaveLength(30);
  }
});

it('32 格店招均保留字距及高對比，含不同分區的深淺底', () => {
  function luminance(hex: string) {
    const [r,g,b] = [1,3,5].map(n => {
      const s = parseInt(hex.slice(n,n+2),16)/255;
      return s <= .04045 ? s/12.92 : ((s+.055)/1.055)**2.4;
    });
    return .2126*r + .7152*g + .0722*b;
  }
  expect(new Set(SHOPS).size).toBe(32);
  SHOPS.forEach((name,id) => {
    expect(name.length).toBeLessThanOrEqual(4);
    const [back,ink] = signInk(id).map(luminance);
    expect((Math.max(back,ink)+.05)/(Math.min(back,ink)+.05)).toBeGreaterThan(7);
  });
});

it('地區字距適合直橫招牌且不侵入邊飾', () => {
  SHOPS.forEach((name,id)=>{
    const {size,step} = signLayout(id);
    expect(size + step*(name.length-1)).toBeLessThanOrEqual(378);
    expect(step).toBeGreaterThan(size);
  });
});
