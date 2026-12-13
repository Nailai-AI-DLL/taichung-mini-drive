// 底色只表達 OSM 註記的用途，並非現場材質或車輛可達性。© OpenStreetMap contributors (ODbL)
// 對應工具 tools/research/land-cover.mjs。地標與重合範圍已裁切，未分類空地仍用灰色。
import cover from './land-cover.json';
import type { MapMeta } from '../../map/types';
import type { ElevationSampler } from '../surface';
import { MeshBuilder } from './mesh';
import { addGroundPatch } from './ground-patches';
import type { Pt, Rect } from './geom';

export const LAND_COLORS = {
  parking: [143, 150, 155],
  campus: [202, 193, 172],
  industrial: [158, 167, 176],
  works: [184, 165, 144],
  orchard: [106, 143, 86],
  rice: [150, 176, 99],
  field: [144, 166, 93],
} satisfies Record<string, [number, number, number]>;

export type LandPatch = [source: string, kind: keyof typeof LAND_COLORS, rings: Pt[][]];

export function coverFor(meta: MapMeta): LandPatch[] {
  if (
    meta.area !== 'range-a' ||
    meta.builtAt !== cover.builtAt ||
    meta.osmTimestamp !== cover.osmTimestamp ||
    meta.origin?.e !== cover.origin.e ||
    meta.origin?.n !== cover.origin.n ||
    meta.chunkSize !== 250 ||
    !cover.bounds.every((v, i) => meta.bounds?.[i] === v)
  )
    return [];
  return cover.patches as LandPatch[];
}

// 在裁切 250 m 格子前取整塊用地的長邊。跨格與重載共用世界座標，不讓紋理跟著鏡頭或格界翻轉。
export function landAxis(outer: Pt[]): Pt {
  let length = 0,
    u = 1,
    v = 0;
  for (let i = 0; i < outer.length; i++) {
    const p = outer[i],
      q = outer[(i + 1) % outer.length];
    const dx = q[0] - p[0],
      dz = q[1] - p[1],
      l = Math.hypot(dx, dz);
    if (l <= length) continue;
    length = l;
    const sign = dx < 0 || (dx === 0 && dz < 0) ? -1 : 1;
    u = (sign * dx) / l;
    v = (sign * dz) / l;
  }
  return [u || 0, v || 0];
}

// 與 land-detail.ts 的材質分類相同。透過專用的屬性傳遞，其他道路或立面顏色不參與分類。
const styles = { parking: 1, campus: 2, industrial: 3, works: 4, field: 5, rice: 6, orchard: 7 } as const;
export function buildLand(patches: LandPatch[], rect: Rect, surface?: ElevationSampler) {
  const b = new MeshBuilder();
  const stripes: { start: number; axis: Pt; style: number }[] = [];
  for (const [, kind, rings] of patches) {
    const start = b.vertexCount;
    addGroundPatch(b, rect, rings, LAND_COLORS[kind], surface, 0);
    if (b.vertexCount > start) stripes.push({ start, axis: landAxis(rings[0]), style: styles[kind] });
  }
  if (!b.idx.length) return;
  const pattern = new Float32Array(b.vertexCount * 3);
  for (const [i, { start, axis, style }] of stripes.entries()) {
    const end = stripes[i + 1]?.start ?? b.vertexCount;
    for (let j = start * 3; j < end * 3; j += 3) {
      pattern[j] = axis[0];
      pattern[j + 1] = axis[1];
      pattern[j + 2] = style;
    }
  }
  return { ...b.toArrays(), pattern };
}
