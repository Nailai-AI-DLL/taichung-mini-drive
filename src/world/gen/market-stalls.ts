// 文華路路邊的攤位與機車（docs/decisions/0060、0061）。位置與攤種是美術推估，沒有實際攤位資料。
// 只在路緣到建築之間有足夠空間的地方擺，不占車道。畫面與碰撞共用 marketStalls 的結果。
import { SCOOTER_LEN, SCOOTER_SLOT } from '../../config/furniture';
import type { ChunkSrc } from '../chunks';
import { addBox, quad } from './furniture';
import { hash32, pointInPolygon, type Pt } from './geom';
import { marketFace, type SignSet } from './market-catalog';
import { STALL_STREETS } from './market-streets';
import { PLAIN_CODE } from './extrude';
import { GLOW_CODE, type MeshBuilder } from './mesh';

type Rgb = [number, number, number];
/** 攤台長、深，以及碰撞高度（公尺） */
export const CART_LEN = 2;
export const CART_DEPTH = 1;
export const CART_H = 2.35;
/** 相鄰攤位中心距。棚面各做一段，剛好接成連續長棚。 */
export const STALL_PITCH = 2.3;
/** 長棚前後緣離地高度，前低後高 */
export const AWNING_FRONT_Y = 2.72;
export const AWNING_BACK_Y = 3.2;
/** 棚面由攤台前緣再往車道伸出的長度，小於 STALL_CURB_GAP，不越過路緣 */
export const AWNING_OUT = 0.35;
/** 棚面由攤台後緣往建築延伸的長度，由深到淺取放得下的一種 */
const AWNING_BACKS = [1.6, 1.1, 0.6] as const;
/** 每組攤位數，以及組距（公尺） */
const RUN = 9, RUN_PITCH = 30;
/** 每段路兩端各留白（公尺），避免相接的兩段路在接點重疊擺放 */
const END_GAP = 1.5;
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
/** 一中街攤位（CAMPUS_SHOPS 的編號）：吃的與學生用品各半 */
const CAMPUS_GOODS = [1, 2, 8, 11, 12, 14, 9, 15, 10];
const AWNINGS: readonly Rgb[] = [[132, 44, 44], [150, 158, 160], [38, 104, 78], [46, 84, 134], [170, 64, 40]];
const FRONTS: readonly Rgb[] = [[186, 192, 194], [196, 62, 46], [226, 172, 62], [64, 116, 96]];
/** 食材色：炸物、滷味、蔬菜、丸類、海鮮 */
const FOODS: readonly Rgb[] = [[222, 146, 52], [128, 66, 34], [92, 142, 62], [244, 206, 128], [226, 120, 88]];
const STEEL: Rgb = [186, 192, 194], DARK: Rgb = [58, 60, 62], LAMP: Rgb = [255, 226, 160], CEILING: Rgb = [122, 92, 56];

/** n 朝向車道；back 為棚面往建築延伸的長度；roof 為整組共用的棚色。 */
/** set 省略時為逢甲。tent = 一中街的藍白尖頂帆布，取代斜棚。bare = 棚另外畫，這裡只畫攤台。 */
export interface Cart { p: Pt; n: Pt; shop: number; seed: number; back: number; roof: number; set?: SignSet; tent?: boolean; bare?: boolean }
export interface ScooterRow { p: Pt; a: number; n: number; f: number }
export interface MarketStalls { carts: Cart[]; scooters: ScooterRow[] }

const EMPTY: MarketStalls = { carts: [], scooters: [] };
const ways = new Set(STALL_STREETS.map(s => s.way));
function extent(pts: readonly Pt[], pad: number) {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return { x0: x0 - pad, x1: x1 + pad, z0: z0 - pad, z1: z1 + pad };
}
const bounds = STALL_STREETS.map(({ pts }) => extent(pts, 24));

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
  const own = STALL_STREETS.flatMap(({ pts, curb }) => pts.slice(1).map((b, i) => {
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
  for (const { way, curb, pts, campus } of STALL_STREETS) for (const side of [1, -1]) {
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
        const u = from + i * SCOOTER_SLOT;
        const { p, t, n: out } = at(u, off);
        if (u > len - END_GAP || !mine(p) || bends(u) || !free(p, t, out, SCOOTER_SLOT / 2, SCOOTER_LEN / 2 + 0.1)) { row = undefined; continue; }
        const a = Math.atan2(t[1], t[0]);
        if (row && row.a === a && last === i - 1) row.n++;
        else scooters.push(row = { p, a, n: 1, f: Math.atan2(out[1], out[0]) });
        last = i;
      }
    };
    // 每 30 m 一組：九個攤位連成一座長棚，接著一排機車。左右兩側錯開。
    for (let k = 0, s = side > 0 ? 3 : 17; s < len; k++, s += RUN_PITCH) {
      const seed = hash32(way + k * 7919 + (side > 0 ? 0 : 104729));
      const row = curb + STALL_CURB_GAP + CART_DEPTH / 2;
      for (let i = 0; i < RUN; i++) {
        const u = s + i * STALL_PITCH;
        if (u > len - END_GAP) break;
        const { p, t, n } = at(u, row);
        if (!mine(p) || bends(u)) continue;
        // 緩彎內側的攤位會互相靠近，太擠就空一格。
        if (i) {
          const q = at(u - STALL_PITCH, row).p;
          if (Math.hypot(p[0] - q[0], p[1] - q[1]) < CART_LEN + 0.15) continue;
        }
        // 攤位後方至少留 0.6 m 給攤主。空間夠時長棚加深。
        const back = (campus ? [TENT_BACK] : AWNING_BACKS).find(d => free([p[0] + n[0] * d / 2, p[1] + n[1] * d / 2], t, n, STALL_PITCH / 2, (CART_DEPTH + d) / 2));
        if (back === undefined) continue;
        // 依沿街里程輪替。左右兩側錯開兩家，隔街 7 m 內不會是同一攤。
        carts.push({ p, n: [-n[0], -n[1]], shop: (campus ? CAMPUS_GOODS : FOOD)[(Math.round(u / STALL_PITCH) * 4 + (way % 9) + (side > 0 ? 0 : 2)) % FOOD.length], seed: hash32(seed + i), back, roof: seed % AWNINGS.length, ...(campus && { set: 'campus' as const, tent: true }) });
      }
      if (campus) continue; // 機車只留在文華路（Cooper 2026-12-23）
      park(s + RUN * STALL_PITCH, 6 + ((seed >>> 8) & 3), curb + STALL_CURB_GAP + SCOOTER_LEN / 2);
      // 大樓前的寬空地，長棚後面再停一排。
      park(s, 14 + ((seed >>> 12) & 7), curb + 5);
    }
  }
  return { carts, scooters };
}

const TENT_BLUE: Rgb = [46, 104, 178], TENT_WHITE: Rgb = [238, 241, 240];
export const TENT_TOP = 3.75;
/** 帆布前緣超出攤台的長度，以及一中街帆布後緣超出攤台的長度 */
export const TENT_FRONT = 0.33;
export const TENT_BACK = STALL_PITCH - 0.04 - CART_DEPTH - TENT_FRONT;
/** 尖頂帆布棚：四片三角形，藍白相間，四邊垂布與四根細柱。占地不超過攤位間距。 */
export function addTent(m: MeshBuilder, p: Pt, n: Pt, seed: number, half = STALL_PITCH / 2 - 0.02, colors: readonly (readonly [number, number, number])[] = [TENT_BLUE, TENT_WHITE]) {
  const t: Pt = [n[1], -n[0]], code = m.code, low = 2.62, front = CART_DEPTH / 2 + TENT_FRONT, rear = front - 2 * half;
  const at = (u: number, v: number, y: number): Rgb => [p[0] + t[0] * u + n[0] * v, y, p[1] + t[1] * u + n[1] * v];
  const mid = (front + rear) / 2, top = at(0, mid, TENT_TOP);
  const corners = [at(-half, front, low), at(half, front, low), at(half, rear, low), at(-half, rear, low)];
  m.code = PLAIN_CODE;
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4], c: Rgb = [...colors[(i + seed) & 1]];
    const u = [b[0] - a[0], 0, b[2] - a[2]], v = [top[0] - a[0], top[1] - a[1], top[2] - a[2]];
    let nx = -u[2] * v[1], ny = u[2] * v[0] - u[0] * v[2], nz = u[0] * v[1];
    const l = Math.hypot(nx, ny, nz) * (ny < 0 ? -1 : 1);
    nx /= l; ny /= l; nz /= l;
    for (const s of [1, -1]) {
      m.code = s > 0 ? PLAIN_CODE : GLOW_CODE;
      const rgb = s > 0 ? c : c.map(x => Math.round(x * 0.66)) as Rgb;
      const k = [a, b, top].map(q => m.vertex(q[0], q[1], q[2], nx * s, ny * s, nz * s, rgb));
      if ((l > 0) === (s > 0)) m.tri(k[0], k[1], k[2]); else m.tri(k[0], k[2], k[1]);
    }
    // 垂布取相鄰的另一色，夜裡由棚內燈光透亮。
    m.code = GLOW_CODE;
    const side = Math.hypot(nx, nz) || 1;
    quad(m, [[a[0], low - 0.2, a[2]], [b[0], low - 0.2, b[2]], b, a], [nx / side, 0, nz / side], colors[(i + seed + 1) & 1].map(x => Math.round(x * 0.86)) as Rgb);
  }
  m.code = PLAIN_CODE;
  for (const u of [-half + 0.04, half - 0.04]) for (const v of [front - 0.04, rear + 0.04]) {
    addBox(m, [p[0] + t[0] * u + n[0] * v, p[1] + t[1] * u + n[1] * v], t, 0.025, 0.025, 0, low, STEEL, false);
  }
  m.code = code;
}

/** 一個攤位：攤台、正面燈箱、食材櫃、一段斜棚、棚下招牌與燈泡，部分攤位有側面直立燈箱。 */
export function addCart(m: MeshBuilder, { p, n, shop, seed, back, roof, set, tent, bare }: Cart) {
  const code = m.code;
  const t: Pt = [n[1], -n[0]];
  const at = (u: number, v: number): Pt => [p[0] + t[0] * u + n[0] * v, p[1] + t[1] * u + n[1] * v];
  const box = (u: number, v: number, ha: number, hb: number, y0: number, y1: number, rgb: Rgb, bottom = false) =>
    addBox(m, at(u, v), t, ha, hb, y0, y1, rgb, bottom);
  const L = CART_LEN / 2, D = CART_DEPTH / 2, H = STALL_PITCH / 2;
  const tint = AWNINGS[roof];
  m.code = PLAIN_CODE;
  box(0, 0, L - 0.04, D - 0.08, 0, 0.86, FRONTS[(seed >>> 4) % FRONTS.length]);
  box(0, 0, L, D - 0.03, 0.86, 0.92, STEEL, true);
  // 鍋具與三格食材左右輪替，上方一片玻璃櫃頂。夜裡由棚下燈照亮食材。
  const flip = seed & 1 ? 1 : -1;
  box(-0.62 * flip, 0, 0.24, 0.24, 0.92, 1.14, DARK);
  box(0.34 * flip, -0.04, 0.6, 0.24, 1.24, 1.28, STEEL, true);
  m.code = GLOW_CODE;
  for (let i = 0; i < 3; i++) {
    box((-0.06 + i * 0.4) * flip, 0.04, 0.17, 0.26, 0.92, 1 + ((seed >>> (16 + i)) & 1) * 0.06, FOODS[(seed >>> (20 + i * 2)) % FOODS.length]);
  }
  for (const u of [-0.6, 0.6]) box(u, 0.1, 0.07, 0.07, 2.4, 2.54, LAMP, true);

  if (bare) { /* 棚由呼叫端畫 */ } else if (tent) addTent(m, p, n, seed);
  else {
  // 斜棚：上面、下面、前後緣與兩側。下面由棚下燈照成暖色。
  const front = D + AWNING_OUT, rear = -D - back, thick = 0.07;
  const P = (u: number, v: number, y: number): [number, number, number] => { const q = at(u, v); return [q[0], y, q[1]]; };
  const rise = AWNING_BACK_Y - AWNING_FRONT_Y, run = front - rear, slope = Math.hypot(rise, run);
  const up: Rgb = [n[0] * rise / slope, run / slope, n[1] * rise / slope];
  quad(m, [P(-H, front, AWNING_FRONT_Y - thick), P(H, front, AWNING_FRONT_Y - thick), P(H, rear, AWNING_BACK_Y - thick), P(-H, rear, AWNING_BACK_Y - thick)],
    [-up[0], -up[1], -up[2]], CEILING);
  m.code = PLAIN_CODE;
  quad(m, [P(-H, front, AWNING_FRONT_Y), P(H, front, AWNING_FRONT_Y), P(H, rear, AWNING_BACK_Y), P(-H, rear, AWNING_BACK_Y)], up, tint);
  const edge = tint.map(v => Math.round(v * 0.72)) as Rgb;
  for (const [v, y, s] of [[front, AWNING_FRONT_Y, 1], [rear, AWNING_BACK_Y, -1]] as const) {
    quad(m, [P(-H, v, y - thick), P(H, v, y - thick), P(H, v, y), P(-H, v, y)], [n[0] * s, 0, n[1] * s], edge);
  }
  for (const s of [1, -1]) {
    quad(m, [P(H * s, front, AWNING_FRONT_Y - thick), P(H * s, rear, AWNING_BACK_Y - thick), P(H * s, rear, AWNING_BACK_Y), P(H * s, front, AWNING_FRONT_Y)],
      [t[0] * s, 0, t[1] * s], edge);
  }
  box(-H + 0.05, D - 0.05, 0.03, 0.03, 0, 2.72, STEEL);
  box(-H + 0.05, rear + 0.08, 0.03, 0.03, 0, 3.1, STEEL);
  }

  // 棚下招牌：正反兩面都看得到。長寬比固定，不拉伸文字。
  const w = CART_LEN + 0.08, h = w * 120 / 504, y0 = 2.1;
  box(0, D + 0.14, w / 2 + 0.03, 0.05, y0 - 0.03, y0 + h + 0.03, STEEL, true);
  marketFace(m, at(0, D + 0.2), n, w, y0, y0 + h, shop, 'wide', 0.92, set);
  marketFace(m, at(0, D + 0.08), [-n[0], -n[1]], w, y0, y0 + h, shop, 'wide', 0.6, set);
  // 攤台正面燈箱：約三分之二的攤位有。
  if ((seed >>> 8) % 3) marketFace(m, at(0, D - 0.06), n, 1.84, 0.3, 0.3 + 1.84 * 120 / 504, shop, 'wide', 0.8, set);
  // 側面直立燈箱面向來車，每隔一攤左右一座。
  if ((seed >>> 12) & 1) {
    const sw = 0.36, sy = 0.98;
    box(H - 0.06, D - 0.12, 0.04, sw / 2 + 0.02, sy - 0.02, sy + 0.02 + sw * 3, STEEL);
    for (const s of [1, -1]) marketFace(m, at(H - 0.06 + 0.045 * s, D - 0.12), [t[0] * s, t[1] * s], sw * 0.75, sy, sy + sw * 3, shop, 'item', 0.85, set);
  }
  m.code = code;
}
