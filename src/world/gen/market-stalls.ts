// 文華路路邊的攤車與機車（docs/decisions/0060）。位置與攤種是美術推估，沒有實際攤位資料。
// 只在路緣到建築之間有足夠空間的地方擺，不占車道。畫面與碰撞共用 marketStalls 的結果。
import { SCOOTER_LEN, SCOOTER_SLOT } from '../../config/furniture';
import type { ChunkSrc } from '../chunks';
import { addBox } from './furniture';
import { hash32, pointInPolygon, type Pt } from './geom';
import { marketFace } from './market-catalog';
import { MARKET_STREETS } from './market-streets';
import { PLAIN_CODE } from './extrude';
import { GLOW_CODE, type MeshBuilder } from './mesh';

type Rgb = [number, number, number];
/** 攤車長、深、棚頂高（公尺） */
export const CART_LEN = 2;
export const CART_DEPTH = 1;
export const CART_H = 2.35;
/** 攤車、機車與車道邊緣的距離 */
export const STALL_CURB_GAP = 0.5;
/** 離其他道路的路緣，保留路口視線與轉彎空間 */
export const STALL_JUNCTION_GAP = 3;
/** 彎道前後各這麼長不擺，轉角 0.2 弧度以上才算，讓車子過彎有外擺空間 */
export const STALL_BEND_GAP = 10;
export const STALL_BEND = 0.2;
const TILE = 1000, TILE_MARGIN = 20;
/** 適合擺攤的小吃（market-catalog 的店家編號） */
const FOOD = [0, 1, 3, 5, 7, 9, 11, 14, 15];
const AWNINGS: readonly Rgb[] = [[205, 48, 42], [240, 176, 38], [38, 122, 86], [40, 92, 158], [222, 104, 40]];
const STEEL: Rgb = [186, 192, 194], DARK: Rgb = [58, 60, 62], CLOTH: Rgb = [246, 240, 224], LAMP: Rgb = [255, 226, 160];

export interface Cart { p: Pt; /** 朝向車道的單位向量 */ n: Pt; shop: number; seed: number }
export interface ScooterRow { p: Pt; a: number; n: number; f: number }
export interface MarketStalls { carts: Cart[]; scooters: ScooterRow[] }

const EMPTY: MarketStalls = { carts: [], scooters: [] };
const ways = new Set(MARKET_STREETS.map(s => s.way));
function extent(pts: readonly Pt[], pad: number) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return { x0: x0 - pad, x1: x1 + pad, z0: z0 - pad, z1: z1 + pad };
}
const bounds = MARKET_STREETS.map(({ pts }) => extent(pts, 24));

function lineDist([x, z]: Pt, pts: readonly Pt[]) {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], dx = pts[i][0] - a[0], dz = pts[i][1] - a[1];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t));
  }
  return best;
}

/**
 * 一格內的攤車與機車。沿街取樣與鏡頭、載入順序無關，物件只屬於中心點所在的格子。
 * cells = 同一張圖磚的格子，用來避開建築歸在鄰格的外牆。
 */
export function marketStalls(c: ChunkSrc, cells: readonly ChunkSrc[], existing: readonly Pt[] = []): MarketStalls {
  const { minX, maxX, minZ, maxZ } = c.rect;
  if (!bounds.some(b => b.x0 < maxX && b.x1 > minX && b.z0 < maxZ && b.z1 > minZ)) return EMPTY;
  const close = cells.filter(o => o === c || (Math.abs(o.cx - c.cx) <= 1 && Math.abs(o.cz - c.cz) <= 1));
  // 密集街區一格周圍有數千棟，先以範圍框留下本格可能碰到的物件，逐點判斷時再篩一次。
  const reach = CART_LEN + SCOOTER_LEN;
  const local = <T extends { x0: number; x1: number; z0: number; z1: number }>(v: T) =>
    v.x0 < maxX + reach && v.x1 > minX - reach && v.z0 < maxZ + reach && v.z1 > minZ - reach;
  const rings = close.flatMap(o => o.buildings.map(b => ({ ring: b.rings[0], ...extent(b.rings[0], 0) }))).filter(local);
  const roads = close.flatMap(o => o.roads.filter(r => !ways.has(r.osmId!) && !r.elev?.some(y => y > 2)))
    .flatMap(r => r.pts.slice(1).map((b, i) => {
      const pts = [r.pts[i], b], gap = r.width / 2 + STALL_JUNCTION_GAP;
      return { pts, gap, ...extent(pts, gap) };
    })).filter(local);
  const own = MARKET_STREETS.flatMap(({ pts, curb }) => pts.slice(1).map((b, i) => {
    const line = [pts[i], b], gap = curb + 0.2;
    return { pts: line, gap, ...extent(line, gap) };
  })).filter(local);
  const posts = close.flatMap(o => [
    ...o.furniture.trees.map(p => ({ p, r: 1 })), ...o.furniture.lights.map(l => ({ p: l.p, r: 0.6 })),
    ...o.furniture.signals.map(s => ({ p: s.p, r: 1 })), ...o.furniture.busStops.map(b => ({ p: b.p, r: 4 })),
  ]).concat(existing.map(p => ({ p, r: 1.4 }))).map(v => ({ ...v, ...extent([v.p], v.r) })).filter(local);
  /** 矩形占地是否淨空：沿 t 半長 ha、沿 n 半深 hb。 */
  const free = (q: Pt, t: Pt, n: Pt, ha: number, hb: number) => {
    const d = ha + hb;
    const at = (v: { x0: number; x1: number; z0: number; z1: number }) =>
      v.x0 < q[0] + d && v.x1 > q[0] - d && v.z0 < q[1] + d && v.z1 > q[1] - d;
    const blocks = rings.filter(at), lanes = [...roads.filter(at), ...own.filter(at)], solid = posts.filter(at);
    for (let i = -2; i <= 2; i++) for (let j = -1; j <= 1; j++) {
      const p: Pt = [q[0] + (t[0] * ha * i) / 2 + n[0] * hb * j, q[1] + (t[1] * ha * i) / 2 + n[1] * hb * j];
      if (blocks.some(r => pointInPolygon(p, r.ring))) return false;
      if (lanes.some(r => lineDist(p, r.pts) < r.gap)) return false;
      if (solid.some(s => Math.hypot(p[0] - s.p[0], p[1] - s.p[1]) < s.r)) return false;
    }
    return true;
  };
  const mine = (p: Pt) => p[0] >= minX && p[0] < maxX && p[1] >= minZ && p[1] < maxZ
    && p.every(v => { const m = ((v % TILE) + TILE) % TILE; return m > TILE_MARGIN && m < TILE - TILE_MARGIN; });

  const carts: Cart[] = [], scooters: ScooterRow[] = [];
  for (const { way, curb, pts } of MARKET_STREETS) for (const side of [1, -1]) {
    let len = 0;
    const segs = pts.slice(1).map((b, i) => {
      const a = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]), s = len;
      len += l;
      return { a, l, s, t: [(b[0] - a[0]) / l, (b[1] - a[1]) / l] as Pt };
    });
    const at = (s: number, off: number) => {
      const g = segs.find(v => s <= v.s + v.l) ?? segs[segs.length - 1];
      const n: Pt = [-g.t[1] * side, g.t[0] * side]; // 由車道往建築
      return { t: g.t, n, p: [g.a[0] + g.t[0] * (s - g.s) + n[0] * off, g.a[1] + g.t[1] * (s - g.s) + n[1] * off] as Pt };
    };
    const bends = (s: number) => {
      const a = at(Math.max(0, s - STALL_BEND_GAP), 0).t;
      return segs.some(g => g.s < s + STALL_BEND_GAP && g.s + g.l > s - STALL_BEND_GAP
        && a[0] * g.t[0] + a[1] * g.t[1] < Math.cos(STALL_BEND));
    };
    /** 一排機車，中間遇到障礙就斷開。 */
    const park = (from: number, n: number, off: number) => {
      let row: ScooterRow | undefined, last = 0;
      for (let i = 0; i < n; i++) {
        const { p, t, n: out } = at(from + i * SCOOTER_SLOT, off);
        if (!mine(p) || bends(from + i * SCOOTER_SLOT) || !free(p, t, out, SCOOTER_SLOT / 2, SCOOTER_LEN / 2 + 0.1)) { row = undefined; continue; }
        const a = Math.atan2(t[1], t[0]);
        if (row && row.a === a && last === i - 1) row.n++;
        else scooters.push(row = { p, a, n: 1, f: Math.atan2(out[1], out[0]) });
        last = i;
      }
    };
    // 每 20 m 一組：三到四台攤車，接著一排機車。左右兩側錯開。
    for (let k = 0, s = side > 0 ? 3 : 11; s < len; k++, s += 20) {
      const seed = hash32(way + k * 7919 + (side > 0 ? 0 : 104729));
      const count = 3 + (seed & 1);
      const row = curb + STALL_CURB_GAP + CART_DEPTH / 2;
      for (let i = 0; i < count; i++) {
        const u = s + i * (CART_LEN + 0.7);
        if (u > len) break;
        const { p, t, n } = at(u, row);
        // 攤車後方多留 0.8 m 給攤主與騎樓通行。
        if (!mine(p) || bends(u) || !free([p[0] + n[0] * 0.4, p[1] + n[1] * 0.4], t, n, CART_LEN / 2 + 0.1, CART_DEPTH / 2 + 0.4)) continue;
        carts.push({ p, n: [-n[0], -n[1]], shop: FOOD[((seed >>> 4) + i * 4) % FOOD.length], seed: hash32(seed + i) });
      }
      const from = s + count * (CART_LEN + 0.7);
      park(from, 5 + ((seed >>> 8) & 3), curb + STALL_CURB_GAP + SCOOTER_LEN / 2);
      // 大樓前的寬空地，攤車後面再停一排。
      park(s, 8 + ((seed >>> 12) & 3), curb + 5);
    }
  }
  return { carts, scooters };
}

/** 一台攤車：不鏽鋼車體、輪子、檯面、玻璃櫃、四柱棚、招牌、燈管與側面布旗。 */
export function addCart(m: MeshBuilder, { p, n, shop, seed }: Cart) {
  const code = m.code;
  const t: Pt = [n[1], -n[0]];
  const at = (u: number, v: number): Pt => [p[0] + t[0] * u + n[0] * v, p[1] + t[1] * u + n[1] * v];
  const box = (u: number, v: number, ha: number, hb: number, y0: number, y1: number, rgb: Rgb, bottom = false) =>
    addBox(m, at(u, v), t, ha, hb, y0, y1, rgb, bottom);
  const roof = AWNINGS[seed % AWNINGS.length];
  const L = CART_LEN / 2, D = CART_DEPTH / 2;
  m.code = PLAIN_CODE;
  box(0, 0, L - 0.14, D - 0.16, 0.28, 0.86, seed & 16 ? STEEL : roof);
  box(0, 0, L - 0.08, D - 0.1, 0.86, 0.92, STEEL, true);
  for (const u of [-0.5, 0.5]) box(u, 0, 0.17, D - 0.1, 0, 0.34, DARK);
  // 食材櫃與鍋具左右輪替
  const flip = seed & 32 ? 1 : -1;
  m.code = GLOW_CODE; // 夜裡由櫃內燈照亮，白天維持暖白色
  box(0.38 * flip, 0.05, 0.4, 0.22, 0.92, 1.24, [250, 214, 150]);
  m.code = PLAIN_CODE;
  box(-0.45 * flip, 0, 0.2, 0.2, 0.92, 1.12, DARK);
  for (const u of [-L + 0.1, L - 0.1]) for (const v of [-D + 0.12, D - 0.12]) box(u, v, 0.02, 0.02, 0.9, 2.08, STEEL);
  // 條紋棚頂：五條色帶，前緣略低
  const stripe = (2 * L) / 5;
  for (let i = 0; i < 5; i++) box(-L + stripe * (i + 0.5), 0, stripe / 2, D, 2.08, CART_H - 0.1, i % 2 ? CLOTH : roof, true);
  // 招牌掛在棚前，正反兩面都看得到
  const y0 = 1.72, h = (CART_LEN - 0.1) * 120 / 504;
  marketFace(m, at(0, D + 0.02), n, CART_LEN - 0.1, y0, y0 + h, shop, 'wide', 0.9);
  marketFace(m, at(0, D - 0.02), [-n[0], -n[1]], CART_LEN - 0.1, y0, y0 + h, shop, 'wide', 0.6);
  // 布旗朝車流方向
  const w = 0.42;
  box(L + 0.06, D - 0.05, 0.015, 0.015, 0.1, 2.3, STEEL);
  for (const s of [1, -1]) {
    marketFace(m, at(L + 0.06 + 0.015 * s, D - 0.05 - w / 2), [t[0] * s, t[1] * s], w, 0.55, 0.55 + w * 4, shop, 'item', 0.7);
  }
  m.code = GLOW_CODE;
  box(0, 0.1, L - 0.25, 0.03, 2.0, 2.05, LAMP, true);
  m.code = code;
}
