// 草悟道與市民廣場的石板步道、自行車道與白石椅（docs/decisions/0068）。資料由 tools/research/greenway.mts 產生。
// 只有外觀，沒有碰撞。© OpenStreetMap contributors (ODbL)
import data from './greenway.json';
import type { MapMeta } from '../../map/types';
import type { ElevationSampler } from '../surface';
import { PLAIN_CODE } from './extrude';
import { addBox } from './furniture';
import type { Pt, Rect } from './geom';
import type { MeshBuilder } from './mesh';

/** 步道石板的長邊方向（世界座標單位向量）。斜段與南北段各一。 */
export const GREENWAY_AXES = { stone: [-0.042, 0.9991], stoneNW: [-0.5145, 0.8575] } as const;
/** 著色器用顏色辨識石板方向，兩種石板色只差一階 */
export const GREENWAY_COLORS = {
  stone: [205, 205, 199],
  stoneNW: [204, 205, 199],
  bike: [118, 122, 128],
  dash: [232, 231, 224],
} satisfies Record<string, [number, number, number]>;
/** over = 畫在人行道上面（自行車道、市民廣場步道） */
export type GreenwayPatch = [kind: keyof typeof GREENWAY_COLORS, rings: Pt[][], over?: 1];
/** 中心 x、z、方向（弧度）、半長 */
export type GreenwayBench = [x: number, z: number, angle: number, half: number];
const BENCH: [number, number, number] = [236, 232, 220];

export function greenwayFor(meta: MapMeta) {
  return meta.area === 'range-a' && meta.builtAt === data.builtAt && meta.osmTimestamp === data.osmTimestamp
    ? { patches: data.patches as unknown as GreenwayPatch[], benches: data.benches as unknown as GreenwayBench[], trees: data.trees as unknown as Pt[] }
    : { patches: [], benches: [], trees: [] };
}

/** 兩側草地的樹（層狀樹形，位置為美術推估）。隨地圖磚載入，與行道樹走同一套外觀與碰撞。 */
export function plantGreenway(meta: MapMeta, at: (p: Pt) => { furniture: { trees: Pt[]; treeKinds: number[] } } | null | undefined) {
  for (const p of greenwayFor(meta).trees) {
    const f = at(p)?.furniture;
    if (f) { f.trees.push(p); f.treeKinds.push(1); }
  }
}

export function addGreenwayBenches(m: MeshBuilder, benches: readonly GreenwayBench[], rect: Rect, surface?: ElevationSampler) {
  const code = m.code;
  m.code = PLAIN_CODE;
  for (const [x, z, angle, half] of benches) {
    if (x < rect.minX || x >= rect.maxX || z < rect.minZ || z >= rect.maxZ) continue;
    const d: Pt = [Math.cos(angle), Math.sin(angle)], y = surface?.sampleY(x, z) ?? 0;
    const end = (s: number) => surface?.sampleY(x + d[0] * half * s, z + d[1] * half * s) ?? 0;
    const low = Math.min(y, end(-1), end(1)), top = Math.max(y, end(-1), end(1)) + 0.46;
    addBox(m, [x, z], d, half, 0.3, top - 0.2, top, BENCH);
    for (const s of [-1, 0, 1]) addBox(m, [x + d[0] * (half - 0.45) * s, z + d[1] * (half - 0.45) * s], d, 0.35, 0.24, low - 0.05, top - 0.2, BENCH, false);
  }
  m.code = code;
}
