// 實際人行道(decisions/0065):鋪面加一圈路緣石。只有顏色差,沒有高度差,車子照樣能開上去。
import { CURB_W } from '../../config/street';
import type { ChunkSrc } from '../chunks';
import { clipPolygon, pointInPolygon, type Pt, type Rect } from './geom';
import type { MeshBuilder } from './mesh';
import { miterNormals } from './polyline';

type Rgb = [number, number, number];

/**
 * 路肩的端蓋與斜路會越過格線。各格地面不寫深度,後畫的格會蓋掉鄰格的人行道,
 * 所以每格都把格線外這段距離內的人行道一起畫,誰後畫結果都一樣(0065 驗收)。
 */
export const WALK_MARGIN = 24;
export const walkRect = (r: Rect): Rect => ({ minX: r.minX - WALK_MARGIN, minZ: r.minZ - WALK_MARGIN, maxX: r.maxX + WALK_MARGIN, maxZ: r.maxZ + WALK_MARGIN });

/** 圖框外的格子不收人行道,整圖與分區載入才會一致 */
export const inBounds = (r: Rect, b: readonly number[]) => r.minX < b[2] && r.maxX > b[0] && r.minZ < b[3] && r.maxZ > b[1];

/** 沒有道路的格子不會蓋到別人,只留格內部分 */
export function addWalkRing(c: ChunkSrc, pts: Pt[]) {
  if (!c.roads.length && clipPolygon(pts, c.rect).length < 3) return;
  const ring = clipPolygon(pts, c.roads.length ? walkRect(c.rect) : c.rect);
  if (ring.length >= 3) (c.walks ??= []).push(ring);
}

export function addWalk(m: MeshBuilder, ring: Pt[], all: readonly Pt[][], rect: Rect, y: number, curbY: number, paving: Rgb, curb: Rgb, maxEdge: number): void {
  m.flatPolygon(ring, y, paving, [], maxEdge);
  let area = 0, x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  ring.forEach(([x, z], i) => {
    const [u, v] = ring[(i + 1) % ring.length];
    area += x * v - u * z;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
  });
  const s = Math.sign(area);
  const near = all.filter(o => o !== ring && o.some(p => p[0] > x0 - 60 && p[0] < x1 + 60 && p[1] > z0 - 60 && p[1] < z1 + 60));
  const onBorder = (a: Pt, b: Pt) => ([[0, rect.minX], [0, rect.maxX], [1, rect.minZ], [1, rect.maxZ]] as const)
    .some(([k, v]) => Math.abs(a[k] - v) < 1e-6 && Math.abs(b[k] - v) < 1e-6);
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    // 格線切出來的邊不是真的路緣
    if (len < 0.3 || onBorder(a, b)) continue;
    // 往內縮,不超出實際範圍
    const nx = (-dz / len) * CURB_W * s, nz = (dx / len) * CURB_W * s;
    // 和隔壁一筆相接的邊是資料分段,不是路緣
    const out: Pt = [(a[0] + b[0]) / 2 - nx * 1.5, (a[1] + b[1]) / 2 - nz * 1.5];
    if (near.some(o => pointInPolygon(out, o))) continue;
    m.flatPolygon([a, b, [b[0] + nx, b[1] + nz], [a[0] + nx, a[1] + nz]], curbY, curb, [], maxEdge);
  }
}

/** 沿 n 往外,第一段「外緣超過 half」的人行道從哪裡開始;half 內就已在人行道上時回傳 half */
function walkFrom(rings: readonly Pt[][], p: Pt, n: Pt, half: number, reach: number): number | undefined {
  const s0 = half * 0.5, ox = p[0] + n[0] * s0, oz = p[1] + n[1] * s0;
  let best: number | undefined;
  for (const ring of rings) {
    const hits: number[] = [];
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[j], b = ring[i];
      const sa = (a[0] - ox) * n[1] - (a[1] - oz) * n[0], sb = (b[0] - ox) * n[1] - (b[1] - oz) * n[0];
      if (sa > 0 === sb > 0) continue;
      const k = sa / (sa - sb);
      const d = (a[0] + (b[0] - a[0]) * k - ox) * n[0] + (a[1] + (b[1] - a[1]) * k - oz) * n[1];
      if (d > 0) hits.push(s0 + d);
    }
    hits.sort((a, b) => a - b);
    if (hits.length % 2) hits.unshift(s0);
    for (let i = 0; i + 1 < hits.length; i += 2) if (hits[i + 1] > half + CURB_W && hits[i] < reach) {
      const from = Math.max(half, hits[i]);
      if (best === undefined || from < best) best = from;
      break;
    }
  }
  return best;
}

/**
 * 柏油路肩:車道外 strip 公尺;那一側有實際人行道時只鋪到它底下,不從背後露出黑邊。
 * left = false 時左側不鋪(緊鄰分隔島)。端點用半圓補路口角落,半徑跟著兩側實際鋪到的寬度。
 */
export function addShoulder(m: MeshBuilder, line: Pt[], width: number, strip: number, y: number, rgb: Rgb, walks: readonly Pt[][], left: boolean, caps: boolean | readonly [boolean, boolean]): void {
  if (line.length < 2) return;
  const half = width / 2, full = half + strip, pts: Pt[] = [line[0]];
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5));
    for (let k = 1; k <= n; k++) pts.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  for (const [x, z] of line) { x0 = Math.min(x0, x - full); x1 = Math.max(x1, x + full); z0 = Math.min(z0, z - full); z1 = Math.max(z1, z + full); }
  const near = walks.filter(r => {
    let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
    for (const [x, z] of r) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, z); d = Math.max(d, z); }
    return a < x1 && b > x0 && c < z1 && d > z0;
  });
  const normals = miterNormals(pts);
  const up = (a: number, b: number, c: number) => (m.isUpward(a, b, c) ? m.tri(a, b, c) : m.tri(a, c, b));
  const vert = (p: Pt) => m.vertex(p[0], y, p[1], 0, 1, 0, rgb);
  const reach = (side: 1 | -1) => pts.map((p, i) => {
    if (side > 0 && !left) return half;
    const { n } = normals[i], from = walkFrom(near, p, [n[0] * side, n[1] * side], half, full);
    // 多鋪 CURB_W 藏在路緣底下,接縫不露底
    return from === undefined ? full : Math.min(full, from + CURB_W);
  });
  const outs = [reach(1), reach(-1)];
  ([1, -1] as const).forEach((side, s) => {
    let prev: [number, number] | undefined;
    pts.forEach((p, i) => {
      const { n, k } = normals[i], at = (d: number): Pt => [p[0] + n[0] * side * d * k, p[1] + n[1] * side * d * k];
      const cur: [number, number] = [vert(at(half * 0.8)), vert(at(outs[s][i]))];
      if (prev) { up(prev[0], prev[1], cur[1]); up(prev[0], cur[1], cur[0]); }
      prev = cur;
    });
  });
  const [head, tail] = typeof caps === 'boolean' ? [caps, caps] : caps;
  for (const [on, i, j] of [[head, 0, 1], [tail, pts.length - 1, pts.length - 2]] as const) {
    if (!on) continue;
    const p = pts[i], { n } = normals[i], l = Math.hypot(p[0] - pts[j][0], p[1] - pts[j][1]) || 1;
    const f: Pt = [(p[0] - pts[j][0]) / l, (p[1] - pts[j][1]) / l], c = vert(p);
    let prev = -1;
    for (let k = 0; k <= 8; k++) {
      const t = (Math.PI * k) / 8, r = outs[0][i] + ((outs[1][i] - outs[0][i]) * k) / 8;
      const v = vert([p[0] + (n[0] * Math.cos(t) + f[0] * Math.sin(t)) * r, p[1] + (n[1] * Math.cos(t) + f[1] * Math.sin(t)) * r]);
      if (prev >= 0) up(c, prev, v);
      prev = v;
    }
  }
}
