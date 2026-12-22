// 側掛直招與二樓大招牌。逢甲最密；其他街區依路寬分級（docs/decisions/0058、0062）。
// 位置依現有店面開間推算，店家與排列皆為美術推估。
import { PLAIN_CODE } from './extrude';
import type { ShopFront } from './frontage';
import { addBox } from './furniture';
import { hash32, type Pt } from './geom';
import { marketFace, marketShop, upstairsShop, signSet, type MarketPanel, type SignSet } from './market-catalog';
import type { MeshBuilder } from './mesh';
import { shopBrightness } from './night-shops';
import { shopId } from './shop-signs';

/** 側掛招牌最低點（公尺），高於公車與路人。 */
export const MARKET_CLEARANCE = 3.5;
/** 側掛招牌最多伸出外牆（公尺） */
export const MARKET_REACH = 1.45;
const FRAME: [number, number, number] = [122, 126, 128];
const EDGE = 0.3;

/** 招牌密度。big = 二樓大招牌、tall = 側掛直招、extra = 上方加掛或第二支的比例；size 為直招高度範圍（公尺）。 */
interface Density { big: number; tall: number; extra: number; size: readonly [number, number] }
const MARKET_DENSITY: Density = { big: 0.52, tall: 0.86, extra: 1, size: [2.2, 4.9] };
/** 一般街區：幹道、街道、巷弄。 */
export const CITY_DENSITY = {
  arterial: { big: 0.3, tall: 0.56, extra: 0.25, size: [2.2, 4.2] },
  street: { big: 0.14, tall: 0.36, extra: 0, size: [1.9, 3.2] },
  lane: { big: 0.03, tall: 0.14, extra: 0, size: [1.7, 2.3] },
} as const satisfies Record<string, Density>;
export const cityDensity = (roadWidth = 8): Density =>
  roadWidth >= 12 ? CITY_DENSITY.arterial : roadWidth >= 7 ? CITY_DENSITY.street : CITY_DENSITY.lane;

/** 回傳有掛直招的開間（門面序號:開間），供一般街區的橫招決定要不要省略。 */
export function addMarketSigns(m: MeshBuilder, fronts: readonly ShopFront[], boards: readonly { p: Pt }[]) {
  const hung = new Set<string>();
  const code0 = m.code;
  m.code = PLAIN_CODE;
  for (const [index, { a, b, normal: n, baseY, id, code, bays, height = 0, roadWidth }] of fronts.entries()) {
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    const t: Pt = [dx / len, dz / len];
    const pitch = len / bays;
    const roof = baseY + height - EDGE;
    const at = (u: number, out: number): Pt => [a[0] + t[0] * u + n[0] * out, a[1] + t[1] * u + n[1] * out];
    // 側掛燈箱：灰色鐵框夾兩面字。寬 : 高固定 1:4 或 2:1，不拉伸文字。
    const hang = (u: number, gap: number, w: number, low: number, h: number, shop: number, panel: MarketPanel, light: number, set: SignSet) => {
      const c = at(u, gap + w / 2);
      addBox(m, c, n, w / 2, 0.09, low, low + h, FRAME);
      const arm = at(u, gap / 2);
      // 一般街區只畫一支固定架，節省全市的三角形。
      for (const y of set !== 'market' ? [low + h * 0.5] : [low + h * 0.2, low + h * 0.8]) addBox(m, arm, n, gap / 2, 0.03, y - 0.03, y + 0.03, FRAME, false);
      for (const side of [1, -1]) {
        marketFace(m, [c[0] + t[0] * 0.1 * side, c[1] + t[1] * 0.1 * side], [t[0] * side, t[1] * side],
          w - 0.05, low + 0.03, low + h - 0.03, shop, panel, light, set);
      }
    };
    let taken = 0;
    // 步幅與 8 互質，同棟八個開間內的樓上店家不重複。小燈箱取另一半的偏移。
    const upstairs = (bay: number, set: SignSet, small = 0) => set !== 'market'
      ? (upstairsShop(at((bay + 0.5) * pitch, 0), n) + small * 4) & 7 : (hash32(id) + bay * 3 + small * 4) & 7;
    for (let bay = 0; bay < bays; bay++) {
      const mid = at((bay + 0.5) * pitch, 0.025);
      const set = signSet(shopId(mid, id), mid);
      if (!set) continue;
      const rate = set === 'market' ? MARKET_DENSITY : cityDensity(roadWidth);
      const seed = hash32(id * 31 + bay * 1013);
      const roll = (shift: number) => ((seed >>> shift) & 255) / 256;
      const lit = shopBrightness(code, bay) || 0.12;
      const shop = marketShop(mid, n, taken);
      taken |= 1 << shop;

      // 二樓大招牌：遮住整個開間的二樓窗，約半數店家有。
      let wallTop = baseY + 3.2;
      const wide = Math.min(4.6, pitch - 0.24), tall = wide / 2;
      if (wide > 2.2 && roof - tall > baseY + 3.45 && roll(0) < rate.big) {
        const low = baseY + 3.4, c = at((bay + 0.5) * pitch, 0.1);
        addBox(m, c, t, wide / 2, 0.08, low, low + tall, FRAME);
        const face = at((bay + 0.5) * pitch, 0.19);
        marketFace(m, face, n, wide - 0.06, low + 0.03, low + tall - 0.03, upstairs(bay, set), 'upstairs', lit * 0.9, set);
        wallTop = low + tall;
        // 一般街區每個開間只選一種：有二樓大招牌就不再側掛直招。
        if (set !== 'market') continue;
      }

      // 側掛直招掛在開間左緣柱線。高低、大小、伸出距離都由店家種子決定。
      const u = bay * pitch + EDGE + 0.12, anchor = at(u, 0);
      if (boards.some(s => Math.hypot(s.p[0] - anchor[0], s.p[1] - anchor[1]) < 1)) continue;
      let y = baseY + MARKET_CLEARANCE + roll(8) * 0.9;
      const room = roof - y;
      if (room > 2 && roll(16) < rate.tall) {
        const h = Math.min(room, rate.size[0] + roll(20) * (rate.size[1] - rate.size[0])), w = h / 4;
        hang(u, 0.18 + roll(4) * 0.14, w, y, h, shop, roll(12) < 0.68 ? 'tall' : 'item', lit, set);
        hung.add(index + ':' + bay);
        y += h + 0.18;
        // 上方再疊一塊樓上店家的小燈箱。
        if (roof - y > 0.65 && roll(24) < 0.6 * rate.extra) hang(u, 0.2, 1.2, y, 0.6, upstairs(bay, set, 1), 'upstairs', lit, set);
      }
      // 開間夠寬時，在另一側掛一支較小、較高的直招，形成前後交錯。
      const v = u + pitch * 0.5, high = Math.max(wallTop + 0.25, baseY + 4.6 + roll(6));
      if (pitch > 3.3 && roof - high > 1.9 && roll(10) < 0.5 * rate.extra) {
        const h = Math.min(roof - high, 1.9 + roll(14) * 1.1);
        hang(v, 0.2, h / 4, high, h, marketShop(at(v, 0), n, taken), 'item', lit * 0.92, set);
      }
    }
  }
  m.code = code0;
  return hung;
}
