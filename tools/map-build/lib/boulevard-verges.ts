// 敦化路一段及太原路三段保留中央分隔。僅補有 R0003 外緣支持的外側空間。
// 分隔綠帶與外側步行帶為景觀設計，不能從道路面推斷現場用途。
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Origin } from '../../../src/map/projection';
import { QUANT, type WorldJson } from '../../../src/map/types';
import type { Pt } from '../../../src/world/gen/geom';
import { spatialIndex, surfaceEdges } from './corridors';
import { fitTaiyuanVerge, taiyuanBounds } from './taiyuan-verge';

const survey: Pt[] = [
  [985.528, -2494.399],
  [1041.385, -2523.116],
  [1149.14, -2579.526],
];
const roads = [584334879, 584334881, 584334882];
const rect = { minX: 970, minZ: -2610, maxX: 1165, maxZ: -2460 };

export function buildBoulevardVerges(world: WorldJson, gov: string, origin: Origin) {
  const file = join(gov, 'shp/surface/114期末_R0003_1106.shp');
  if (!existsSync(file)) return [];
  const edges = surfaceEdges(file, origin, rect);
  const out = edges.length ? fitVerges(world, spatialIndex(edges)) : [];
  const taiyuan = surfaceEdges(file, origin, taiyuanBounds);
  if (taiyuan.length) out.push(...fitTaiyuanVerge(world, spatialIndex(taiyuan)));
  return out;
}

export function fitVerges(world: WorldJson, scan: ReturnType<typeof spatialIndex>) {
  const out: NonNullable<WorldJson['verges']> = [];
  const ways = world.roads.filter((r) => roads.includes(r.osmId));
  if (
    ways.length !== 3 ||
    new Set(ways.map((r) => r.osmId)).size !== 3 ||
    ways.some(
      (r) =>
        !r.oneway ||
        r.lanes !== 2 ||
        r.name !== '敦化路一段' ||
        r.widthFrom === 'override' ||
        r.elev ||
        r.layer ||
        r.sidewalk !== 6 ||
        r.width < 6 ||
        r.width > 6.4,
    )
  )
    return out;
  const segs = ways.flatMap((road) => {
    const p = road.pts;
    return Array.from({ length: p.length / 2 - 1 }, (_, n) => {
      const i = n * 2;
      return {
        road,
        x: p[i] / QUANT,
        z: p[i + 1] / QUANT,
        dx: (p[i + 2] - p[i]) / QUANT,
        dz: (p[i + 3] - p[i + 1]) / QUANT,
      };
    });
  });
  if (!segs.length) return out;
  // 只在已核對的空地上配置外帶，未來來源新增建物時停止套用，不能為景觀再裁切建物。
  const occupied = world.buildings.some((b) => {
    const p = b.rings[0];
    for (let i = 0; i < p.length; i += 2) {
      const x = p[i] / QUANT,
        z = p[i + 1] / QUANT;
      if (x >= rect.minX && x <= rect.maxX && Math.abs(z + 2494.4 + (x - 985.5) * 0.52) < 26) return true;
    }
    return false;
  });
  if (occupied) return out;
  const axes = spatialIndex(segs);
  for (let k = 1; k < survey.length; k++) {
    const [x, z] = survey[k - 1],
      [bx, bz] = survey[k];
    const len = Math.hypot(bx - x, bz - z),
      u = (bx - x) / len,
      v = (bz - z) / len;
    // 每 4 m 以下取一站。路口及 R0003 孔洞斷開，避免穿越行穿線與側街。
    const count = Math.ceil(len / 4);
    for (const sign of [-1, 1]) {
      type Section = { inside: Pt; divider: Pt; edge: Pt };
      let prev: Section | undefined;
      for (let i = 0; i <= count; i++) {
        const d = (len * i) / count,
          px = x + d * u,
          pz = z + d * v;
        const axis = axes(px, pz, u, v, 15, 0.92).find(
          (h) => h.dir === sign && h.road!.osmId === roads[sign === 1 ? k : 0],
        );
        const edge = scan(px, pz, u, v, 25, 0)
          .filter((h) => h.offset * sign > 0)
          .sort((a, b) => sign * (a.offset - b.offset))[0];
        if (
          !axis ||
          !edge ||
          edge.dir !== -sign ||
          Math.abs(edge.offset) < 19 ||
          Math.abs(edge.offset) > 22 ||
          Math.min(d, len - d) < 10 ||
          axis.offset * sign < 1
        ) {
          prev = undefined;
          continue;
        }
        const half = axis.road!.width / 2;
        const inner = axis.offset * sign + half + 3.5;
        const reach = Math.abs(edge.offset);
        if (reach - inner < 2.6) {
          prev = undefined;
          continue;
        }
        const at = (t: number): Pt => [px - sign * v * t, pz + sign * u * t];
        const next = { inside: at(inner), divider: at(reach - 2.2), edge: at(reach) };
        if (prev) {
          const quad = (green: boolean, a: Pt, b: Pt, c: Pt, e: Pt) =>
            out.push({ green, ring: [a, b, c, e].flat().map((n) => Math.round(n * QUANT)) });
          quad(true, prev.inside, next.inside, next.divider, prev.divider);
          quad(false, prev.divider, next.divider, next.edge, prev.edge);
        }
        prev = next;
      }
    }
  }
  return out;
}
