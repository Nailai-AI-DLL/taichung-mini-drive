// 逢甲商圈的密集招牌：側掛直招、二樓大招牌。位置依現有店面開間推算，店家與排列皆為美術推估。
import { PLAIN_CODE } from './extrude';
import type { ShopFront } from './frontage';
import { addBox } from './furniture';
import { hash32, type Pt } from './geom';
import { marketFace, marketShop, usesMarket, type MarketPanel } from './market-catalog';
import type { MeshBuilder } from './mesh';
import { shopBrightness } from './night-shops';
import { shopId } from './shop-signs';

/** 側掛招牌最低點（公尺），高於公車與路人。 */
export const MARKET_CLEARANCE = 3.5;
/** 側掛招牌最多伸出外牆（公尺） */
export const MARKET_REACH = 1.45;
const FRAME: [number, number, number] = [122, 126, 128];
const EDGE = 0.3;

export function addMarketSigns(m: MeshBuilder, fronts: readonly ShopFront[], boards: readonly { p: Pt }[]) {
  const code0 = m.code;
  m.code = PLAIN_CODE;
  for (const { a, b, normal: n, baseY, id, code, bays, height = 0 } of fronts) {
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    const t: Pt = [dx / len, dz / len];
    const pitch = len / bays;
    const roof = baseY + height - EDGE;
    const at = (u: number, out: number): Pt => [a[0] + t[0] * u + n[0] * out, a[1] + t[1] * u + n[1] * out];
    // 側掛燈箱：灰色鐵框夾兩面字。寬 : 高固定 1:4 或 2:1，不拉伸文字。
    const hang = (u: number, gap: number, w: number, low: number, h: number, shop: number, panel: MarketPanel, light: number) => {
      const c = at(u, gap + w / 2);
      addBox(m, c, n, w / 2, 0.09, low, low + h, FRAME);
      const arm = at(u, gap / 2);
      for (const y of [low + h * 0.2, low + h * 0.8]) addBox(m, arm, n, gap / 2, 0.03, y - 0.03, y + 0.03, FRAME, false);
      for (const side of [1, -1]) {
        marketFace(m, [c[0] + t[0] * 0.1 * side, c[1] + t[1] * 0.1 * side], [t[0] * side, t[1] * side],
          w - 0.05, low + 0.03, low + h - 0.03, shop, panel, light);
      }
    };
    let taken = 0;
    // 步幅與 8 互質，同棟八個開間內的樓上店家不重複。小燈箱取另一半的偏移。
    const upstairs = (bay: number, small = 0) => (hash32(id) + bay * 3 + small * 4) & 7;
    for (let bay = 0; bay < bays; bay++) {
      const mid = at((bay + 0.5) * pitch, 0.025);
      if (!usesMarket(shopId(mid, id))) continue;
      const seed = hash32(id * 31 + bay * 1013);
      const roll = (shift: number) => ((seed >>> shift) & 255) / 256;
      const lit = shopBrightness(code, bay) || 0.12;
      const shop = marketShop(mid, taken);
      taken |= 1 << shop;

      // 二樓大招牌：遮住整個開間的二樓窗，約半數店家有。
      let wallTop = baseY + 3.2;
      const wide = Math.min(4.6, pitch - 0.24), tall = wide / 2;
      if (wide > 2.2 && roof - tall > baseY + 3.45 && roll(0) < 0.52) {
        const low = baseY + 3.4, c = at((bay + 0.5) * pitch, 0.1);
        addBox(m, c, t, wide / 2, 0.08, low, low + tall, FRAME);
        const face = at((bay + 0.5) * pitch, 0.19);
        marketFace(m, face, n, wide - 0.06, low + 0.03, low + tall - 0.03, upstairs(bay), 'upstairs', lit * 0.9);
        wallTop = low + tall;
      }

      // 側掛直招掛在開間左緣柱線。高低、大小、伸出距離都由店家種子決定。
      const u = bay * pitch + EDGE + 0.12, anchor = at(u, 0);
      if (boards.some(s => Math.hypot(s.p[0] - anchor[0], s.p[1] - anchor[1]) < 1)) continue;
      let y = baseY + MARKET_CLEARANCE + roll(8) * 0.9;
      const room = roof - y;
      if (room > 2 && roll(16) < 0.86) {
        const h = Math.min(room, 2.2 + roll(20) * 2.7), w = h / 4;
        hang(u, 0.18 + roll(4) * 0.14, w, y, h, shop, roll(12) < 0.68 ? 'tall' : 'item', lit);
        y += h + 0.18;
        // 上方再疊一塊樓上店家的小燈箱。
        if (roof - y > 0.65 && roll(24) < 0.6) hang(u, 0.2, 1.2, y, 0.6, upstairs(bay, 1), 'upstairs', lit);
      }
      // 開間夠寬時，在另一側掛一支較小、較高的直招，形成前後交錯。
      const v = u + pitch * 0.5, high = Math.max(wallTop + 0.25, baseY + 4.6 + roll(6));
      if (pitch > 3.3 && roof - high > 1.9 && roll(10) < 0.5) {
        const h = Math.min(roof - high, 1.9 + roll(14) * 1.1);
        hang(v, 0.2, h / 4, high, h, marketShop(at(v, 0), taken), 'item', lit * 0.92);
      }
    }
  }
  m.code = code0;
}
