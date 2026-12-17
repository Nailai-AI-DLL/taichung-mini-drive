// 來源與裁切程序見 tools/research/open-space.mjs。只補地表，不加入導航或碰撞。
import patches from './open-space.json';
import type { MapMeta } from '../../map/types';
import type { Pt } from './geom';

export const BANK_RGB: [number, number, number] = [142, 154, 137];
export const SPACE_COLORS = {
  plaza: [205, 192, 173],
  corner: [194, 177, 158],
  parking: [133, 140, 144],
  path: [210, 196, 156],
  scrub: [157, 169, 110],
} satisfies Record<string, [number, number, number]>;

export type OpenPatch = [id: number, kind: keyof typeof SPACE_COLORS, rings: Pt[][]];
export const SPACE_LAYER = 0.016;

export function spacesFor(meta: MapMeta): OpenPatch[] {
  // 差集引用該版的建物與路緣。圖資切換必須重做裁切，避免舊廣場覆蓋新道路。
  return meta.area === 'range-a' && meta.builtAt === patches.builtAt && meta.osmTimestamp === patches.osmTimestamp
    ? (patches.patches as OpenPatch[])
    : [];
}
