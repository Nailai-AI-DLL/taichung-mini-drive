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

const nearby = (walks: readonly Pt[][], x0: number, z0: number, x1: number, z1: number) => walks.filter(r => {
  let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity;
  for (const [x, z] of r) { a = Math.min(a, x); b = Math.max(b, x); c = Math.min(c, z); d = Math.max(d, z); }
  return a < x1 && b > x0 && c < z1 && d > z0;
});

/** 從 p 沿單位向量 d 往外,最先碰到人行道的距離;p 已在人行道上時回傳 undefined(中心線本身偏了,不據以裁切) */
function firstWalk(rings: readonly Pt[][], p: Pt, d: Pt, reach: number): number | undefined {
  let best: number | undefined;
  for (const ring of rings) {
    let hits = 0, first = Infinity;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[j], b = ring[i];
      const sa = (a[0] - p[0]) * d[1] - (a[1] - p[1]) * d[0], sb = (b[0] - p[0]) * d[1] - (b[1] - p[1]) * d[0];
      if (sa > 0 === sb > 0) continue;
      const k = sa / (sa - sb), t = (a[0] + (b[0] - a[0]) * k - p[0]) * d[0] + (a[1] + (b[1] - a[1]) * k - p[1]) * d[1];
      if (t > 0) { hits++; first = Math.min(first, t); }
    }
    if (hits % 2) return undefined;
    if (hits && first < reach && (best === undefined || first < best)) best = first;
  }
  return best;
}

/** 路面端點的圓頭,碰到實際人行道就停。寬路接窄路的 T 字路口,圓頭原本會蓋掉對面的人行道(0066)。回傳 false = 附近沒有人行道,照舊畫整圓 */
export function addRoadCap(m: MeshBuilder, p: Pt, r: number, y: number, rgb: Rgb, walks: readonly Pt[][]): boolean {
  const near = nearby(walks, p[0] - r, p[1] - r, p[0] + r, p[1] + r);
  if (!near.length) return false;
  const c = m.vertex(p[0], y, p[1], 0, 1, 0, rgb), rim: number[] = [];
  for (let k = 0; k < 28; k++) {
    const t = (Math.PI * k) / 14, d: Pt = [Math.cos(t), Math.sin(t)], e = firstWalk(near, p, d, r) ?? r;
    rim.push(m.vertex(p[0] + d[0] * e, y, p[1] + d[1] * e, 0, 1, 0, rgb));
  }
  for (let k = 0; k < 28; k++) { const a = rim[k], b = rim[(k + 1) % 28]; if (m.isUpward(c, a, b)) m.tri(c, a, b); else m.tri(c, b, a); }
  return true;
}

/** 路肩外緣到人行道之間的空隙在這個寬度內就把柏油補過去(公尺,0066) */
export const GAP_FILL = 6;
/** 空隙再寬這麼多以內漸縮回原寬,跨過門檻的地方不會突然變寬 */
const GAP_FADE = 3;

/** 空隙裡遇到什麼:水面 → 不補;綠地 → 補到綠地邊 */
export type Soft = 'water' | 'green' | undefined;
/** 相鄰取樣的外緣差超過這麼多就再細分,人行道起訖處才不會拉出斜邊 */
const STEP_DIFF = 0.4;

/**
 * 柏油路肩:車道外 strip 公尺;那一側有實際人行道時鋪到它底下為止,近的不從背後露出黑邊,稍遠的(GAP_FILL 內)補滿中間。
 * left = false 時左側不鋪(緊鄰分隔島)。端點用半圓補路口角落。soft = 空隙裡某點是不是水面或綠地。
 */
export function addShoulder(m: MeshBuilder, line: Pt[], width: number, strip: number, y: number, rgb: Rgb, walks: readonly Pt[][], left: boolean, caps: boolean | readonly [boolean, boolean], soft: (p: Pt) => Soft = () => undefined): void {
  if (line.length < 2) return;
  const half = width / 2, full = half + strip, far = full + GAP_FILL + GAP_FADE;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of line) { x0 = Math.min(x0, x - far); x1 = Math.max(x1, x + far); z0 = Math.min(z0, z - far); z1 = Math.max(z1, z + far); }
  const near = nearby(walks, x0, z0, x1, z1);
  const reachAt = (p: Pt, n: Pt, cap = false) => {
    const from = !near.length ? undefined : cap ? firstWalk(near, p, n, far) : walkFrom(near, p, n, half, far);
    if (from === undefined) return full;
    // 多鋪 CURB_W 藏在路緣底下,接縫不露底
    if (from + CURB_W <= full) return from + CURB_W;
    const at = (d: number) => soft([p[0] + n[0] * d, p[1] + n[1] * d]);
    let green: number | undefined;
    for (let d = full; d < from; d += 0.5) {
      const s = at(d);
      if (s === 'water') return full;
      if (s && green === undefined) {
        let lo = Math.max(full, d - 0.5), hi = d;
        for (let k = 0; k < 4 && hi > full; k++) { const mid: number = (lo + hi) / 2; if (at(mid)) hi = mid; else lo = mid; }
        green = hi;
      }
    }
    const gap = from - full;
    return Math.min(green ?? Infinity, gap <= GAP_FILL ? from + CURB_W : full + (GAP_FILL * (GAP_FILL + GAP_FADE - gap)) / GAP_FADE);
  };
  const up = (a: number, b: number, c: number) => (m.isUpward(a, b, c) ? m.tri(a, b, c) : m.tri(a, c, b));
  const vert = (p: Pt) => m.vertex(p[0], y, p[1], 0, 1, 0, rgb);
  const corners = miterNormals(line);
  for (const side of [1, -1] as const) {
    let prev: [number, number] | undefined;
    // 折點用斜接法向,段中用該段法向;斜接處沿法向的距離要乘 k
    const add = (p: Pt, n: Pt, k: number, d: number) => {
      const cur: [number, number] = [vert([p[0] + n[0] * side * half * 0.8 * k, p[1] + n[1] * side * half * 0.8 * k]), vert([p[0] + n[0] * side * d * k, p[1] + n[1] * side * d * k])];
      if (prev) { up(prev[0], prev[1], cur[1]); up(prev[0], cur[1], cur[0]); }
      prev = cur;
    };
    const at = (p: Pt, n: Pt) => (side > 0 && !left ? half : reachAt(p, [n[0] * side, n[1] * side]));
    add(line[0], corners[0].n, corners[0].k, at(line[0], corners[0].n));
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l > 1e-6) {
        const s = Math.sign(corners[i].n[0] * (b[1] - a[1]) - corners[i].n[1] * (b[0] - a[0])) || 1;
        const n: Pt = [((b[1] - a[1]) / l) * s, (-(b[0] - a[0]) / l) * s];
        const point = (t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const steps = Math.max(1, Math.ceil(l / 5));
        const split = (t0: number, d0: number, t1: number, d1: number) => {
          if (Math.abs(d1 - d0) < STEP_DIFF || (t1 - t0) * l < 0.7) return;
          const t = (t0 + t1) / 2, d = at(point(t), n);
          split(t0, d0, t, d);
          add(point(t), n, 1, d);
          split(t, d, t1, d1);
        };
        let t0 = 0, d0 = at(a, n);
        for (let k = 1; k <= steps; k++) {
          const t1 = k / steps, d1 = at(point(t1), n);
          split(t0, d0, t1, d1);
          if (k < steps) add(point(t1), n, 1, d1);
          t0 = t1; d0 = d1;
        }
      }
      add(b, corners[i].n, corners[i].k, at(b, corners[i].n));
    }
  }
  const [head, tail] = typeof caps === 'boolean' ? [caps, caps] : caps;
  for (const [on, i, j] of [[head, 0, 1], [tail, line.length - 1, line.length - 2]] as const) {
    if (!on) continue;
    const p = line[i], { n } = corners[i], l = Math.hypot(p[0] - line[j][0], p[1] - line[j][1]) || 1;
    const f: Pt = [(p[0] - line[j][0]) / l, (p[1] - line[j][1]) / l], c = vert(p);
    let prev = -1;
    for (let k = 0; k <= 12; k++) {
      const t = (Math.PI * k) / 12, d: Pt = [n[0] * Math.cos(t) + f[0] * Math.sin(t), n[1] * Math.cos(t) + f[1] * Math.sin(t)];
      const r = !left && t < Math.PI / 2 ? half : reachAt(p, d, true);
      const v = vert([p[0] + d[0] * r, p[1] + d[1] * r]);
      if (prev >= 0) up(c, prev, v);
      prev = v;
    }
  }
}
