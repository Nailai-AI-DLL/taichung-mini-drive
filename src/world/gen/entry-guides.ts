// 在既有開間內找可偏移的入口，不移除牆、樹或燈柱。地磚只畫在簷下。
// 此處是平面候選篩選，跨格障礙與實際高差由 frontage-space 的 Rapier 掃掠另行驗證。
import type { ChunkSrc } from '../chunks';
import { BUS_POLE_HIT_R, LIGHT_HIT_R, SIGNAL_HIT_R, TREE_HIT_R, furnitureShow } from '../../config/furniture';
import { clearBox, type ShopFront } from './frontage';
import { inRect, pointInPolygon, type Pt } from './geom';
import type { MeshBuilder } from './mesh';

export function addEntryGuides(
  m: MeshBuilder,
  c: Pick<ChunkSrc, 'rect' | 'buildings' | 'furniture'>,
  fronts: ShopFront[],
  y: number,
) {
  if (!fronts.length) return;
  const f = c.furniture;
  const posts: [Pt, number][] = [];
  if (furnitureShow.trees) for (const p of f.trees) posts.push([p, TREE_HIT_R]);
  for (const { p } of f.lights) posts.push([p, LIGHT_HIT_R]);
  for (const { p } of f.signals) posts.push([p, SIGNAL_HIT_R]);
  for (const { p, shelter } of f.busStops) if (!shelter) posts.push([p, BUS_POLE_HIT_R]);
  const blocks = c.buildings.map((b) => {
    let x0 = Infinity,
      z0 = Infinity,
      x1 = -Infinity,
      z1 = -Infinity;
    for (const [x, z] of b.rings[0]) {
      x0 = Math.min(x0, x);
      z0 = Math.min(z0, z);
      x1 = Math.max(x1, x);
      z1 = Math.max(z1, z);
    }
    return { b, x0, x1, z0, z1 };
  });
  for (const shop of fronts) {
    const { a, b, bays, depth } = shop;
    const w = Math.hypot(b[0] - a[0], b[1] - a[1]),
      ux = (b[0] - a[0]) / w,
      uz = (b[1] - a[1]) / w;
    const at = (u: number, v: number): Pt => [a[0] + ux * u - uz * v, a[1] + uz * u + ux * v];
    const x0 = Math.min(a[0], b[0]) - 3,
      x1 = Math.max(a[0], b[0]) + 3;
    const z0 = Math.min(a[1], b[1]) - 3,
      z1 = Math.max(a[1], b[1]) + 3;
    const near = blocks.filter((v) => v.x1 >= x0 && v.x0 <= x1 && v.z1 >= z0 && v.z0 <= z1 && v.b.id !== shop.id);
    const poles = posts.filter(([[x, z]]) => x >= x0 && x <= x1 && z >= z0 && z <= z1);
    if (!poles.length && !near.length) continue;
    const blocked = (s: number, r: number) => {
      for (const [[x, z], radius] of poles) {
        const u = (x - a[0]) * ux + (z - a[1]) * uz;
        const v = (z - a[1]) * ux - (x - a[0]) * uz;
        if (Math.hypot(u - s, Math.max(0, -0.7 - v, v - depth + 0.35)) < r + radius) return true;
      }
      return near.some(
        ({ b }) =>
          !clearBox(b.rings, a, ux, uz, s - r, s + r, -0.7 - r, depth - 0.35 + r) ||
          pointInPolygon(at(s, 0), b.rings[0]),
      );
    };
    for (let i = 0; i < bays; i++) {
      const center = ((i + 0.5) * w) / bays;
      if (!blocked(center, 0.3)) continue;
      // 預留兩端門框、柱與膠囊半徑，取通過檢查的最小位移。
      const limit = w / (2 * bays) - 0.63;
      search: for (let n = 1; n * 0.1 <= limit; n++)
        for (const dir of [-1, 1]) {
          const offset = dir * n * 0.1,
            s = center + offset;
          if (blocked(s, 0.34)) continue;
          if (
            ![at(s - 0.34, -1.04), at(s + 0.34, -1.04), at(s - 0.34, depth), at(s + 0.34, depth)].every((p) =>
              inRect(p, c.rect),
            )
          )
            continue;
          (shop.entryOffsets ??= new Array(bays).fill(0))[i] = offset;
          m.flatPolygon(
            [at(s - 0.34, 0.02), at(s + 0.34, 0.02), at(s + 0.34, 0.66), at(s - 0.34, 0.66)],
            y,
            [168, 156, 141],
          );
          break search;
        }
    }
  }
}
