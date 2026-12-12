// 兩種招牌共用一張 2048² 圖集。上半部 16×2 直招，下半部 4×8 橫招。
import { hash32, type Pt } from './geom';
import type { ShopFront } from './frontage';
import { shopBrightness } from './night-shops';
import { GLOW_CODE, type MeshBuilder } from './mesh';

export const ATLAS_SIZE = 2048;
export const SHOPS = [
  '山城茶行', '手作豆花', '酥皮餅舖', '小巷書店', '日和咖啡', '新鮮果汁', '鹽酥雞', '古早味',
  '巷口藥局', '五金行', '美髮沙龍', '機車行', '自助洗衣', '花藝坊', '眼鏡行', '自行車',
  '爌肉飯', '米糕', '綠豆沙', '豆漿店', '手工麵', '涼圓', '木瓜牛奶', '燒仙草',
  '蛋糕坊', '早餐店', '小食堂', '雜貨店', '文具行', '照相館', '麵包屋', '牛肉麵',
] as const;

export function signRect(id: number, horizontal: boolean) {
  return horizontal
    ? { x: id % 4 * 512, y: 1024 + Math.floor(id / 4) * 128, w: 512, h: 128 }
    : { x: id % 16 * 128, y: Math.floor(id / 16) * 512, w: 128, h: 512 };
}

export function shopId([x, z]: Pt, seed: number) {
  return hash32(Math.round(x * 10) * 73856093 + Math.round(z * 10) * 19349663 + seed) % SHOPS.length;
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
    const u = (cell.x + (right ? cell.w - 5 : 5)) / ATLAS_SIZE;
    const v = 1 - (cell.y + (top ? 5 : cell.h - 5)) / ATLAS_SIZE;
    const i = m.vertex(x + d * nz, top ? high : low, z - d * nx, nx, 0, nz, [level, 1, 1], -1 - u);
    if (m.wall) m.wall[i * 3 + 2] = v;
    return i;
  };
  const a = corner(false, false), b = corner(true, false), c = corner(true, true), d = corner(false, true);
  m.tri(a, b, c);
  m.tri(a, c, d);
  m.code = code;
}

/** 僅在已退縮的店面上方掛橫招，不延伸到建物轉角或鄰棟。 */
export function addShopHeaders(m: MeshBuilder, fronts: ShopFront[], boards: {p: Pt; a: number; c: number}[]) {
  for (const { a, b, normal, baseY, id, code, bays } of fronts) {
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const length = Math.hypot(dx, dz);
    const count = Math.min(bays, Math.max(1, Math.round(length / 5)));
    const width = Math.min(4.3, length / count - 0.36);
    if (width < 1.4) continue;
    for (let j = 0; j < count; j++) {
      const t = (j + 0.5) / count;
      const p: Pt = [a[0] + dx * t + normal[0] * 0.025, a[1] + dz * t + normal[1] * 0.025];
      // 原圖直招由獨立批次生成。取同牆同一店格最靠近中心的一支來配對店名。
      let nearest = width / 2 + 0.15, title = shopId(p, id);
      for (const sign of boards) {
        const u = sign.p[0] - p[0], v = sign.p[1] - p[1];
        if (Math.abs(u) > nearest || Math.abs(v) > nearest || Math.abs(u * normal[0] + v * normal[1]) > 0.25) continue;
        const d = Math.hypot(u, v);
        if (d >= nearest || normal[0] * Math.cos(sign.a) + normal[1] * Math.sin(sign.a) < 0.97) continue;
        nearest = d;
        title = shopId(sign.p, sign.c);
      }
      const bay = Math.floor(t * bays);
      signFace(m, p, normal, width, baseY + 2.35, baseY + 2.99, title, true, shopBrightness(code, bay));
    }
  }
}
