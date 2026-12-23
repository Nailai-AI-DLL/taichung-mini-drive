// 兩種招牌共用一張 2048² 圖集。上半部 16×2 直招，下半部 4×8 橫招。
import { signPick } from './city-catalog';
import { hash32, type Pt } from './geom';
import { DISTRICT, districtAt } from './district';
import type { ShopFront } from './frontage';
import { shopBrightness } from './night-shops';
import { GLOW_CODE, type MeshBuilder } from './mesh';
import { marketFace, marketShop, signLight, signSet } from './market-catalog';

export const ATLAS_SIZE = 2048;
const BLEED = 5;
// 全部用業種與品項通稱。保留材質的 32 格直橫圖集與 mip 邊界，不取代具名地標招牌。
const groups = [
  { district: DISTRICT.neutral, names: ['早餐店', '五金行', '機車行', '自助洗衣', '便當店', '理髮店', '水電行', '眼鏡行', '藥局'] },
  { district: DISTRICT.seventh, names: ['藝廊', '花藝設計', '法式甜點', '手沖咖啡', '訂製西服', '餐酒館'] },
  { district: DISTRICT.fengjia, names: ['鹽酥雞', '烤魷魚', '木瓜牛奶', '蔥油餅', '地瓜球', '滷味', '章魚燒'] },
  { district: DISTRICT.shuinan, names: ['設計工坊', '植栽室', '獨立書店', '選物店'] },
  { district: DISTRICT.central, names: ['糕餅舖', '茶莊', '中藥行', '布莊', '爌肉飯', '刻印行'] },
] as const;
export const SHOPS = groups.flatMap(g => [...g.names]);
export const SHOP_DISTRICTS = groups.flatMap(g => g.names.map(() => g.district));
/** 索引為分區編號。一中街與草悟道沒有自己的業種，取一般店家後由 signSet 換成該區招牌。 */
const pools: number[][] = groups.map(g => SHOPS.map((_, i) => i).filter(i => SHOP_DISTRICTS[i] === g.district));

export function signRect(id: number, horizontal: boolean) {
  return horizontal
    ? { x: id % 4 * 512, y: 1024 + Math.floor(id / 4) * 128, w: 512, h: 128 }
    : { x: id % 16 * 128, y: Math.floor(id / 16) * 512, w: 128, h: 512 };
}

// 同一店格兩個方向共用牆腳座標。分區越接近邊界，混入一般住宅店面的機率越高。
export function shopId(p: Pt, seed: number, taken = 0) {
  const hash = hash32(Math.round(p[0] * 10) * 73856093 + Math.round(p[1] * 10) * 19349663 + seed);
  const area = districtAt(p);
  const local = area && hash / 4294967296 < 0.84 * area.weight;
  const pool = (local && pools[area.zone.id]) || pools[DISTRICT.neutral];
  // 以 32 位元記錄已用圖格。最多五個開間，水湳四種業態都用過時改取住宅常見店面。
  // 直招常相隔 4–5 m。每 3 m 換一格，兩個方向以不同步幅取詞，避免相鄰店面都抽到同名。
  // 每 60 m 換一組排列，完全依世界座標決定，不依賴瓦片載入順序。
  const ix = Math.floor(p[0] / 3), iz = Math.floor(p[1] / 3);
  const phase = hash32(Math.floor(ix / 20) * 73856093 + Math.floor(iz / 20) * 19349663);
  const slot = (ix + iz * 3 + phase) % 9;
  const start = (slot + 9) % 9 + (phase >>> 8);
  for (let i = 0; i < pool.length; i++) {
    const title = pool[(start + i) % pool.length];
    if (!(taken & (1 << title))) return title;
  }
  return pools[DISTRICT.neutral].find(i => !(taken & (1 << i))) ?? pool[0];
}

/** 從路人朝招牌看的方向決定左右。GLOW_CODE 且 u < -0.5 才以 [-1-u, code, v] 編碼。 */
export function signFace(m: MeshBuilder, [x, z]: Pt, [nx, nz]: Pt, width: number, low: number, high: number,
                         id: number, horizontal: boolean, brightness = 0.65 + (id * 7 % 8) * 0.05) {
  const cell = signRect(id, horizontal);
  // 招牌原色由圖集決定。頂點紅色通道以 sRGB 位元組傳遞夜間亮度，不增材質或屬性。
  const level = Math.round(255 * brightness);
  const code = m.code;
  m.code = GLOW_CODE;
  const corner = (right: boolean, top: boolean) => {
    const d = (right ? 0.5 : -0.5) * width;
    const u = (cell.x + (right ? cell.w - BLEED : BLEED)) / ATLAS_SIZE;
    const v = 1 - (cell.y + (top ? BLEED : cell.h - BLEED)) / ATLAS_SIZE;
    const i = m.vertex(x + d * nz, top ? high : low, z - d * nx, nx, 0, nz, [level, 1, 1], -1 - u);
    if (m.wall) m.wall[i * 3 + 2] = v;
    return i;
  };
  const a = corner(false, false), b = corner(true, false), c = corner(true, true), d = corner(false, true);
  m.tri(a, b, c);
  m.tri(a, c, d);
  m.code = code;
}

// 圖集扣掉防滲色邊界後的字面比例。窄開間連高度一起縮小，不壓扁文字。
const header = signRect(0, true);
const ASPECT = (header.w - 2 * BLEED) / (header.h - 2 * BLEED);

/** 一般街區新掛直招的店，仍保留橫招的比例。地圖原有直招的店由 signPick 決定。 */
export const BOTH_SIGNS = 0.2;

/** 每個實際開間一面。退讓 30 cm，避開 24 cm 邊框及中柱兩側各 17 cm。 */
export function addShopHeaders(m: MeshBuilder, fronts: ShopFront[], boards: {p: Pt; a: number; c: number}[],
  hung?: ReadonlySet<string>) {
  const paired: number[] = [];
  const spots: ({ p: Pt; a: number } | undefined)[] = [];
  for (const [index, { a, b, normal, baseY, id, code, bays, passageHeaders }] of fronts.entries()) {
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const pitch = Math.hypot(dx, dz) / bays;
    const width = Math.min(0.64 * ASPECT, pitch - 0.60);
    if (width < 1.4) continue;
    const halfHeight = width / (2 * ASPECT);
    const mid = baseY + 2.67;
    let taken = 0, market = 0;
    const center = (bay: number): Pt => {
      const t = (bay + 0.5) / bays;
      return [a[0] + dx * t + normal[0] * 0.025, a[1] + dz * t + normal[1] * 0.025];
    };
    // 先保留全牆已有的直招。無直招的開間才補詞，不借用左、右鄰店的品項。
    for (let bay = 0; bay < bays; bay++) {
      paired[bay] = -1;
      spots[bay] = undefined;
      if (!boards.length) continue;
      const p = center(bay);
      let nearest = pitch / 2;
      for (const sign of boards) {
        const u = sign.p[0] - p[0], v = sign.p[1] - p[1];
        if (Math.abs(u) > nearest || Math.abs(v) > nearest || Math.abs(u * normal[0] + v * normal[1]) > 0.25) continue;
        const d = Math.hypot(u, v);
        if (d >= nearest || normal[0] * Math.cos(sign.a) + normal[1] * Math.sin(sign.a) < 0.97) continue;
        nearest = d;
        paired[bay] = shopId(sign.p, sign.c);
        spots[bay] = sign;
      }
      if (paired[bay] >= 0) taken |= 1 << paired[bay];
    }
    for (let bay = 0; bay < bays; bay++) {
      const p = center(bay);
      const title = paired[bay] >= 0 ? paired[bay] : shopId(p, id, taken);
      taken |= 1 << title;
      const set = signSet(title, p);
      const header = passageHeaders?.[bay];
      if (set) {
        // 逢甲與全市橫招做滿整個開間。同牆有直招時取同一家店。
        const spot = spots[bay];
        const shop = spot ? marketShop(spot.p, [Math.cos(spot.a), Math.sin(spot.a)]) : marketShop(p, normal, market);
        market |= 1 << shop;
        if (set !== 'market' && !header && (spot ? signPick(spot.p) === 'tall'
          : hung?.has(index + ':' + bay) && hash32(id * 53 + bay * 677) / 4294967296 >= BOTH_SIGNS)) continue;
        // 通道口的橫招沿用原本的寬度與位置，只換店名。
        const w = header ? Math.min(1.52, width) : Math.min(set === 'grove' ? 2.1 : set === 'lux' ? 2.9 : 3.7, pitch - 0.34), h = w * 120 / 504;
        const low = header ? header.y - h / 2 : baseY + (set === 'grove' || set === 'lux' ? 2.67 - h / 2 : 2.35);
        marketFace(m, header?.center ?? p, header?.normal ?? normal, w, low, low + h,
          shop, 'wide', signLight(p, shopBrightness(code, bay)), set);
        continue;
      }
      if (header) {
        const w = Math.min(1.52, width), h = w / (2 * ASPECT);
        signFace(m, header.center, header.normal, w, header.y - h, header.y + h, title, true, shopBrightness(code, bay));
      } else signFace(m, p, normal, width, mid - halfHeight, mid + halfHeight, title, true, shopBrightness(code, bay));
    }
  }
}
