// 立面分格只調整材質座標。層高、輪廓、柱位、開間和碰撞仍由既有地圖幾何決定。
import { FLOOR_HEIGHT } from '../../config/buildings';
import { CODE_DISTRICT } from './mesh';

/** 立面樣式最多 32 種（district.ts 的 DISTRICT）。 */
export const STYLE_LIMIT = 32;
export const FACADE_STRIDE = CODE_DISTRICT * STYLE_LIMIT;
/** 樓層數上限。地圖最高 50 層。 */
export const STREET_FACE = 64;

/** aWall.y 的低 17 位留給樣式和建築代碼，另用 6 位記樓層及 1 位記臨街面，合計 24 位。
 * Float32 可精確儲存，僅限同一個三角形共享相同代碼的牆面。未標記面沿用原本規則。 */
export function facadeCode(code: number, top: number, front: boolean) {
  const floors = Math.floor(top / FLOOR_HEIGHT + 1e-6);
  if (floors < 1 || floors >= STREET_FACE) return code;
  return code + (floors + (front ? STREET_FACE : 0)) * FACADE_STRIDE;
}

/** 透天完整窗組以本圖住宅有效面寬中位數約 4.4m 估算。店面直接對齊實柱。 */
export function frontageBays(width: number, f: { shop: boolean; bays: number }) {
  return f.shop ? f.bays : Math.max(1, Math.round(width / 4.4));
}

export const JAMB = 0.24;
export const vestibuleWidth = (width: number) => Math.min(1.12, width * 0.35);
export const DOOR_FRAME = 0.12;

export function garagePanels(width: number) {
  const span = width - 2 * JAMB - vestibuleWidth(width) - DOOR_FRAME;
  return Math.max(1, Math.ceil(span / 4.3));
}
