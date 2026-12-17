// 退縮帶僅做地表分材，不參與建物碰撞、土地分類或道路寬度。
import { inRect, type Pt, type Rect } from './geom';
import type { MeshBuilder } from './mesh';

export interface Forecourt {
  a: Pt;
  b: Pt;
  left: Pt;
  right: Pt;
  shop: boolean;
  bays: number;
}
export interface FrontStreet {
  a: Pt;
  dx: number;
  dz: number;
  len: number;
  road: { width: number; sidewalk: number; oneway?: boolean };
}

// 沿門面法向量求與步道外緣的交點。以同一段實際道路的投影範圍為限，
// 不把短線段的路緣外推至路口。分幅道路可能只畫一側步道，先不推定。
export function entryStrip(
  s: FrontStreet,
  a: Pt,
  b: Pt,
  shop: boolean,
  bays: number,
  obstructed: (ux: number, uz: number, left: number, right: number, reach: number) => boolean,
): Forecourt | undefined {
  if (s.road.oneway || s.road.sidewalk < 1) return;
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const ux = (b[0] - a[0]) / len,
    uz = (b[1] - a[1]) / len;
  const cosine = ux * s.dx + uz * s.dz;
  if (!(Math.abs(cosine) > 0.98)) return;
  const target = s.road.width / 2 + s.road.sidewalk;
  // 店前鋪面依柱距分格。住宅僅鋪左側玄關前方，餘下前院維持地表。
  const lo = 0.12,
    hi = shop ? len - 0.12 : Math.min(len - 0.12, 1.62);
  const wall = (u: number): Pt => [a[0] + ux * u, a[1] + uz * u];
  const edge = ([x, z]: Pt) => {
    const dx = x - s.a[0],
      dz = z - s.a[1];
    const depth = (s.dx * dz - s.dz * dx - Math.sign(cosine) * target) / cosine;
    const t = (dx + uz * depth) * s.dx + (dz - ux * depth) * s.dz;
    if (depth < 0.35 || depth > (shop ? 4.5 : 2.4) || t < 0.15 || t > s.len - 0.15) return;
    return { depth, p: [x + uz * depth, z - ux * depth] as Pt };
  };
  const start = wall(lo),
    end = wall(hi),
    left = edge(start),
    right = edge(end);
  if (!left || !right || obstructed(ux, uz, lo, hi, Math.max(left.depth, right.depth))) return;
  return { a: start, b: end, left: left.p, right: right.p, shop, bays: shop ? bays : 1 };
}

export const EDGE_PAVERS: [number, number, number] = [155, 151, 141];
export const SHOP_PAVERS: [number, number, number] = [194, 181, 166];
export const ALT_PAVERS: [number, number, number] = [201, 190, 176];
export const HOME_PAVERS: [number, number, number] = [188, 187, 179];
export function addForecourts(m: MeshBuilder, entries: Forecourt[], bounds: Rect, y: number) {
  const mix = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  for (const { a, b, left, right, bays, shop } of entries) {
    if (![a, b, left, right].every((p) => inRect(p, bounds))) continue;
    // Reserve a 20 cm edging course within the setback. Never overlay the sidewalk.
    const d0 = Math.hypot(left[0]-a[0], left[1]-a[1]);
    const d1 = Math.hypot(right[0]-b[0], right[1]-b[1]);
    const border = shop && Math.min(d0, d1) >= 1.2;
    const l = border ? mix(left, a, 0.2/d0) : left;
    const r = border ? mix(right, b, 0.2/d1) : right;
    for (let i = 0; i < bays; i++) {
      const u = i / bays,
        v = (i + 1) / bays;
      m.flatPolygon(
        [mix(a, b, u), mix(l, r, u), mix(l, r, v), mix(a, b, v)],
        y,
        shop ? (i % 2 ? ALT_PAVERS : SHOP_PAVERS) : HOME_PAVERS,
      );
      if (border) m.flatPolygon(
        [mix(l, r, u), mix(left, right, u), mix(left, right, v), mix(l, r, v)], y, EDGE_PAVERS,
      );
    }
  }
}
