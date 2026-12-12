// 在既有開間內找可偏移的入口，不移除牆、樹或燈柱。地磚只畫在簷下。
// 此處是平面候選篩選，跨格障礙與實際高差由 frontage-space 的 Rapier 掃掠另行驗證。
import type { ChunkSrc } from '../chunks';
import { BUS_POLE_HIT_R, LIGHT_HIT_R, SIGNAL_HIT_R, TREE_HIT_R, furnitureShow } from '../../config/furniture';
import { routePoints, signature, type RoutePlan } from './entry-routes';
import arcadeRoutes from './arcade-routes.json';
import { clearBox, type ShopFront } from './frontage';
import { inRect, pointInPolygon, type Pt } from './geom';
import type { MeshBuilder } from './mesh';

// 由 frontage-space.mjs --plan 的靜態碰撞掃掠產生。避免逐格遍歷整張地圖的所有門面。
const byBuilding = new Map<number, RoutePlan[]>();
/** 量測程序可在產生網格前載入候選表，驗證完成前不必覆寫正式檔。 */
export function loadEntryRoutes(routes: RoutePlan[]) {
  byBuilding.clear();
  for (const row of routes) {
    const id = Number(row.target.split('/')[0]);
    const rules = byBuilding.get(id) ?? [];
    rules.push(row);
    byBuilding.set(id, rules);
  }
}
loadEntryRoutes(arcadeRoutes as RoutePlan[]);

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

  // 不改動直行或偏移量。鋪設導引磚的範圍僅限簷下，其他側的牆尚未開通時不復原。
  const inlays = new Set<string>();
  for (const shop of fronts) {
    const plans = byBuilding.get(shop.id);
    if (!plans) continue;
    for (const plan of plans) {
      if (signature(shop) !== plan.target) continue;
      const source = plan.source === plan.target ? shop : fronts.find((s) => signature(s) === plan.source);
      if (!source || Math.abs(source.baseY - shop.baseY) > 0.15) continue;
      const points = routePoints(shop, source, plan, fronts);
      // 建物依中心分格，輪廓與實體可能跨過格界。導引跟隨同一棟的網格及卸載週期。
      if (!points) continue;
      (shop.entryRoutes ??= {})[plan.bay] = { via: plan.via, sourceId: source.id, sourceBay: plan.sourceBay, points };
      for (let i = 1; i < points.length; i++) {
        const [x, z] = points[i - 1],
          dx = points[i][0] - x,
          dz = points[i][1] - z;
        const len = Math.hypot(dx, dz);
        if (len < 0.01) continue;
        const u = dx / len,
          v = dz / len;
        const at = (t: number, w: number): Pt => [x + u * t - v * w, z + v * t + u * w];
        const entry =
          plan.via !== 'sidewalk' && i === 1
            ? (1.5 * len) / (source.depth - (plan.via === 'offset' ? 0.35 : source.depth / 2) + 1.5)
            : 0;
        for (let t = entry + 0.16; t + 0.12 < len; t += 0.34) {
          if (plan.via === 'sidewalk') {
            const [px, pz] = at(t, 0);
            if ((source.a[0] - px) * source.normal[0] + (source.a[1] - pz) * source.normal[1] < 0.17) continue;
          }
          const key = at(t, 0)
            .map((n) => Math.round(10 * n))
            .join('/');
          if (inlays.has(key)) continue;
          inlays.add(key);
          m.flatPolygon(
            [at(t - 0.12, -0.11), at(t - 0.12, 0.11), at(t + 0.12, 0.11), at(t + 0.12, -0.11)],
            y + 0.002,
            [172, 151, 120],
          );
        }
      }
    }
  }
}
