// 立面分格只調整材質座標。層高、輪廓、柱位、開間和碰撞仍由既有地圖幾何決定。
import { FLOOR_HEIGHT } from '../../config/buildings';
import { CODE_DISTRICT } from './mesh';

export const FACADE_STRIDE = CODE_DISTRICT * 8;
export const STREET_FACE = 256;

/** aWall.y 的低 15 位留給地區和建築代碼，另用 8 位記樓層及 1 位記臨街面。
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
