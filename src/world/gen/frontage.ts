// 臨街一樓。只使用現有建築投影、路幅、人行道及用途。以下開口、柱距和材料為美術推估，
// 不從地圖空白推定地籍，也不向道路或人行道擴張碰撞外框。
import { FLOOR_HEIGHT, KIND, SHOP_PILLAR_GAP, SHOP_PILLAR_W } from '../../config/buildings';
import { DOOR_FRAME, JAMB, facadeCode, frontageBays, garagePanels, vestibuleWidth } from './facade';
import { entryStrip, type Forecourt } from './forecourt';
import { shopBrightness } from './night-shops';
import { pointInPolygon, type Pt } from './geom';
import { packBuildingCode, unpackBuildingCode, type MeshBuilder } from './mesh';

type Rgb = [number, number, number];
interface Street {
  pts: Pt[];
  width: number;
  sidewalk: number;
  elev?: number[];
  osmId?: number;
}
interface Section {
  a: Pt;
  dx: number;
  dz: number;
  len: number;
  road: Street;
}
/** 供沿街招牌定位。a → b 為原牆外側的可用線段，baseY 是建築首層的世界高度。 */
export interface ShopFront {
  id: number;
  /** 與立面相同，包含區域、用途和種子，供夜間店格照明使用。 */
  code: number;
  a: Pt;
  b: Pt;
  normal: Pt;
  baseY: number;
  /** 外牆高度（公尺），供招牌避開屋頂線。 */
  height?: number;
  roadId?: number;
  /** 所臨道路的路面寬（公尺），決定招牌的密度與大小。 */
  roadWidth?: number;
  depth: number;
  bays: number;
  /** 只記錄已經雙向配對的共有壁開口。 */
  openStart?: true;
  /** 每開間從中點往 b 的入口候選偏移量（公尺），0 表示未另鋪入口。 */
  entryOffsets?: number[];
  /** 雙向掃掠通過的補充路線。可由同店其他開間或已開通的共有壁進入。 */
  entryRoutes?: Record<number, { via: 'offset' | 'sibling' | 'shared' | 'sidewalk'; sourceId: number; sourceBay: number; points: Pt[] }>;
  /** 同磚鐵架通道的原店招位置，沒有通道時沿用本牆。 */
  passageHeaders?: Record<number, { center: Pt; normal: Pt; y: number }>;
  openEnd?: true;
}

export interface FrontageSource {
  index: FrontageIndex;
  owner?: Block;
  id: number;
  baseY: number;
}

export interface Frontage {
  /** 已做圓角的逆時針外環上，臨街牆段的首點索引。 */
  edge: number;
  /** 建物到人行道外緣的平面間隙，沒有地籍含義。 */
  gap: number;
  roadId?: number;
  depth: number;
  bays: number;
  shop: boolean;
  left?: Opening;
  right?: Opening;
}

interface Opening { post: Pt; back: Pt }
interface Candidate { front: Frontage; shop: ShopFront; ring: Pt[]; owner?: Block }

export const SHOP_HEAD = 2.32;
const POST = 0.34;
const CONSTRAINED = 1.05;
const SHALLOW = 1.55; // 方柱後淨深 1.21 m，保留與 1.75 m 深騎樓的差異。

/** 每 250 m 格只為有限數量的近街開口增加三角形，保留原本合併的建築材質與 draw call。 */
export const FRONTAGE_LIMIT = 48;
const CELL = 32;
const PLAIN = packBuildingCode(KIND.Low, false, 0);
const key = (x: number, z: number) => x * 65536 + z;

function indexBox<T>(grid: Map<number, T[]>, x0: number, z0: number, x1: number, z1: number, value: T) {
  for (let x = Math.floor(x0 / CELL); x <= Math.floor(x1 / CELL); x++)
    for (let z = Math.floor(z0 / CELL); z <= Math.floor(z1 / CELL); z++) {
      const k = key(x, z);
      let rows = grid.get(k);
      if (!rows) grid.set(k, (rows = []));
      rows.push(value);
    }
}

// 把其他牆線投影到開口局部座標。矩形和任何牆相交就不挖，保護狹長屋、凹口與內院。
export function clearBox(rings: Pt[][], a: Pt, ux: number, uz: number, left: number, right: number,
  near: number, far: number, skipEdge = -1): boolean {
  for (const r of rings) {
    let x = r[0][0] - a[0], z = r[0][1] - a[1];
    let u = x * ux + z * uz, v = z * ux - x * uz;
    for (let j = 0; j < r.length; j++) {
      const next = r[(j + 1) % r.length];
      x = next[0] - a[0]; z = next[1] - a[1];
      const s = x * ux + z * uz, t = z * ux - x * uz;
      if (!(r === rings[0] && skipEdge === j) && Math.min(v, t) <= far && Math.max(v, t) >= near &&
          Math.min(u, s) <= right && Math.max(u, s) >= left) {
        // 線段沿牆的參數範圍先裁到左右門框，再檢查內縮深度。
        const q0 = (left - u) / (s - u), q1 = (right - u) / (s - u);
        const lo = u === s ? 0 : Math.max(0, Math.min(q0, q1));
        const hi = u === s ? 1 : Math.min(1, Math.max(q0, q1));
        const d0 = v + (t - v) * lo, d1 = v + (t - v) * hi;
        if (Math.min(d0, d1) <= far && Math.max(d0, d1) >= near) return false;
      }
      u = s; v = t;
    }
  }
  return true;
}

interface Block { rings: Pt[][] }

/** 每個分塊建立一次空間索引。相鄰道路的短端與斷面可參與判斷，高架不產生地面店家。 */
export class FrontageIndex {
  private streets = new Map<number, Section[]>();
  private blocks = new Map<number, Block[]>();
  private used = 0;
  readonly forecourts: Forecourt[] = [];
  readonly shopfronts: ShopFront[] = [];
  /** 已通過配對的跨圖磚夥伴，交由串流在同一幀切換兩側。 */
  arcadePeers?: Set<string>;
  private candidates: Candidate[] = [];

  constructor(roads: readonly Street[], buildings: readonly Block[] = []) {
    for (const road of roads) {
      if (road.elev?.some((y) => Math.abs(y) > 0.05) || road.width < 4) continue;
      const pad = road.width / 2 + road.sidewalk + 5;
      for (let i = 1; i < road.pts.length; i++) {
        const a = road.pts[i - 1], b = road.pts[i];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (len < 1) continue;
        const section = { a, len, dx: (b[0] - a[0]) / len, dz: (b[1] - a[1]) / len, road };
        indexBox(this.streets, Math.min(a[0], b[0]) - pad, Math.min(a[1], b[1]) - pad,
          Math.max(a[0], b[0]) + pad, Math.max(a[1], b[1]) + pad, section);
      }
    }
    for (const b of buildings) {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const [x, z] of b.rings[0]) {
        x0 = Math.min(x, x0); x1 = Math.max(x, x1); z0 = Math.min(z, z0); z1 = Math.max(z, z1);
      }
      indexBox(this.blocks, x0, z0, x1, z1, b);
    }
  }

  /** 牆與路緣之間已有另一排建物時，不能把後排或後院也開成店面。 */
  private blocked(x: number, z: number, nx: number, nz: number, distance: number, source: Pt[][]) {
    const n = Math.ceil(distance / 0.75);
    for (let i = 1; i <= n; i++) {
      const px = x + nx * distance * i / n, pz = z + nz * distance * i / n;
      const group = this.blocks.get(key(Math.floor(px / CELL), Math.floor(pz / CELL)));
      if (group?.some((b) => pointInPolygon([px, pz], b.rings[0]))) return true;
      if (!group && pointInPolygon([px, pz], source[0])) return true;
    }
    return false;
  }

  /** 只有新增的通道才額外檢查其他建物。空間索引含整個斜向開口，不只取中心點。 */
  private occupied(a: Pt, ux: number, uz: number, left: number, right: number, near: number, far: number,
    owner?: Block, adjacent?: Block) {
    const x = a[0] + (ux * (left + right) - uz * (near + far)) / 2;
    const z = a[1] + (uz * (left + right) + ux * (near + far)) / 2;
    const dx = (Math.abs(ux) * (right - left) + Math.abs(uz) * (far - near)) / 2;
    const dz = (Math.abs(uz) * (right - left) + Math.abs(ux) * (far - near)) / 2;
    for (let i = Math.floor((x - dx) / CELL); i <= Math.floor((x + dx) / CELL); i++) {
      for (let j = Math.floor((z - dz) / CELL); j <= Math.floor((z + dz) / CELL); j++) {
        const rows = this.blocks.get(key(i, j));
        if (!rows) continue;
        for (const b of rows) {
          if (b === owner || b === adjacent) continue;
          if (!clearBox(b.rings, a, ux, uz, left, right, near, far) || pointInPolygon([x, z], b.rings[0])) return true;
        }
      }
    }
    return false;
  }

  select(rings: Pt[][], code: number, height: number, origin?: Omit<FrontageSource, 'index'>,
    alternateFor?: Frontage): Frontage | undefined {
    if (this.used >= FRONTAGE_LIMIT || height < FLOOR_HEIGHT * 1.9) return;
    const { kind, shop } = unpackBuildingCode(code);
    if (kind !== KIND.House && !(shop && (kind === KIND.Generic || kind === KIND.Apartment || kind === KIND.Commercial))) return;
    const r = rings[0];
    let section: Section | undefined;
    let best: Frontage | undefined, bestScore = -Infinity;
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length];
      const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
      if (len < 2.55 || len > (shop ? 28 : 12)) continue;
      const x = (a[0] + b[0]) * 0.5, z = (a[1] + b[1]) * 0.5;
      const sections = this.streets.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
      if (!sections) continue;
      const nx = dz / len, nz = -dx / len;
      for (const s of sections) {
        const normalDot = nx * s.dx + nz * s.dz;
        if (Math.abs(normalDot) > 0.38) continue;
        const t = (x - s.a[0]) * s.dx + (z - s.a[1]) * s.dz;
        if (t < 0 || t > s.len) continue; // 道路盡頭不外推
        const d = (s.a[0] + s.dx * t - x) * nx + (s.a[1] + s.dz * t - z) * nz;
        const curb = d - s.road.width / 2;
        const gap = curb - s.road.sidewalk;
        if (gap < -0.2 || gap > (shop ? 4.5 : 2.4) || curb - Math.abs(normalDot) * len / 2 < -0.12) continue;
        const score = Math.min(s.road.width, 24) * 0.12 + Math.min(len, 12) * 0.3 - gap - Math.abs(normalDot) * 4;
        if (score <= bestScore || this.blocked(x, z, nx, nz, curb, rings)) continue;
        // 緊鄰人行道的商店採較深騎樓，已有開放退縮則採較淺的門廊；不改用地範圍。
        let depth = shop ? (s.road.sidewalk >= 1 && gap < 1.5 ? 1.75 : SHALLOW) : 0.68;
        if (!clearBox(rings, a, dx / len, dz / len, JAMB, len - JAMB, -1e-5, depth + 0.15, i) ||
            (depth === SHALLOW && origin?.owner &&
              this.occupied(a, dx / len, dz / len, JAMB, len - JAMB, CONSTRAINED - 0.35, depth, origin.owner))) {
          // 狹窄基地只保留原有門廊，不為加深而挖穿後牆或內院。
          if (depth !== SHALLOW || !clearBox(rings, a, dx / len, dz / len, JAMB, len - JAMB, -1e-5, CONSTRAINED + 0.15, i)) continue;
          depth = CONSTRAINED;
        }
        const bays = shop ? Math.max(1, Math.min(5, Math.round(len / SHOP_PILLAR_GAP))) : 1;
        if (alternateFor && (i === alternateFor.edge || bays < alternateFor.bays ||
            this.occupied(a, dx / len, dz / len, JAMB, len - JAMB, -1, depth, origin?.owner))) continue;
        best = { edge: i, depth, gap, bays, shop, roadId: s.road.osmId };
        bestScore = score;
        section = s;
      }
    }
    if (best) {
      // 只有每個開間的正中線都被鄰棟遮住才嘗試同棟其他臨街面。
      // 新牆面須整段無遮擋、開間不減，找不到替代時保留原案，預算只計一次。
      if (!alternateFor && best.shop && origin?.owner) {
        const a = r[best.edge], b = r[(best.edge + 1) % r.length];
        const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
        let blocked = true;
        for (let j = 0; j < best.bays; j++) {
          const u = len * (j + 0.5) / best.bays;
          if (!this.occupied(a, dx / len, dz / len, u - 0.01, u + 0.01, -0.7, best.depth - 0.35, origin.owner)) {
            blocked = false;
            break;
          }
        }
        if (blocked) {
          const other = this.select(rings, code, height, origin, best);
          if (other) return other;
        }
      }
      this.used++;
      if (section && origin?.owner) {
        const a = r[best.edge], b = r[(best.edge + 1) % r.length];
        const strip = entryStrip(section, a, b, best.shop, best.bays, (ux,uz,l,h,d) =>
          !clearBox(rings, a, ux, uz, l,h,-d,-1e-5) || this.occupied(a,ux,uz,l,h,-d,0,origin.owner));
        if (strip) this.forecourts.push(strip);
      }
      if (origin && best.shop) {
        const a = r[best.edge], b = r[(best.edge + 1) % r.length];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const shop: ShopFront = {
          id: origin.id, code, a, b, normal: [(b[1] - a[1]) / len, (a[0] - b[0]) / len],
          baseY: origin.baseY, height, roadId: best.roadId, roadWidth: section?.road.width, depth: best.depth, bays: best.bays,
        };
        this.shopfronts.push(shop);
        if (rings.length === 1 && best.depth >= SHALLOW) {
          this.candidates.push({ shop, front: best, ring: r, owner: origin.owner });
        }
      }
    }
    return best;
  }

  /**
   * 只供掛招牌的臨街牆面：不挖騎樓、不計入門面預算，也不加入 shopfronts。
   * 條件與 select 的店面相同（面向道路、退縮不超過 4.5 m、前方沒有別棟），skip 為已有立體店面的牆。
   */
  signWalls(rings: Pt[][], code: number, height: number, origin: { id: number; baseY: number }, skip = -1): ShopFront[] {
    const r = rings[0], out: ShopFront[] = [];
    if (height < FLOOR_HEIGHT * 0.9) return out;
    for (let i = 0; i < r.length; i++) {
      if (i === skip) continue;
      const a = r[i], b = r[(i + 1) % r.length];
      const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
      if (len < 2.55) continue;
      const x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2, nx = dz / len, nz = -dx / len;
      for (const s of this.streets.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []) {
        const normalDot = nx * s.dx + nz * s.dz, t = (x - s.a[0]) * s.dx + (z - s.a[1]) * s.dz;
        if (Math.abs(normalDot) > 0.38 || t < 0 || t > s.len) continue;
        const curb = (s.a[0] + s.dx * t - x) * nx + (s.a[1] + s.dz * t - z) * nz - s.road.width / 2;
        const gap = curb - s.road.sidewalk;
        if (gap < -0.2 || gap > 4.5 || this.blocked(x, z, nx, nz, curb, rings)) continue;
        out.push({ ...origin, code, height, a, b, normal: [nx, nz], roadId: s.road.osmId, roadWidth: s.road.width, depth: 0,
          bays: Math.max(1, Math.round(len / SHOP_PILLAR_GAP)) });
        break;
      }
    }
    return out;
  }

  /** 同磚內已各自完成規劃的鄰格才可配對。雙方都使用完整的第三棟遮擋資訊。 */
  connectNeighbors(neighbors: readonly FrontageIndex[], blocks: readonly Block[]) {
    const shared = new FrontageIndex([], blocks);
    shared.candidates = this.candidates.concat(...neighbors.map(n => n.candidates));
    shared.connectShops();
  }

  /** 跨磚只嘗試指定接點，不讓鄰棟的其他角點搶走原有配對。 */
  connectAcross(other: FrontageIndex, blocks: readonly Block[], point: string) {
    const shared = new FrontageIndex([], blocks);
    shared.candidates = this.candidates.concat(other.candidates);
    shared.connectShops(point);
  }

  /** 一個端點只接受一對相鄰商店。兩側必須同路、同深，沿同一條實際共有壁。 */
  connectShops(only?: string) {
    const points = new Map<string, { start?: Candidate; end?: Candidate; ambiguous?: boolean }>();
    for (const c of this.candidates) {
      for (const end of ['start', 'end'] as const) {
        const [x, z] = end === 'start' ? c.shop.a : c.shop.b;
        const k = x + ',' + z;
        if (only !== undefined && k !== only) continue;
        const pair = points.get(k) ?? {};
        if (pair[end]) pair.ambiguous = true;
        pair[end] = c;
        points.set(k, pair);
      }
    }
    for (const { start, end, ambiguous } of points.values()) {
      if (ambiguous || !start || !end) continue;
      const l = end.shop, r = start.shop;
      if (l.openEnd || r.openStart) continue;
      if (l.roadId === undefined || l.roadId !== r.roadId || l.id === r.id || l.depth !== r.depth ||
          Math.abs(l.baseY - r.baseY) > 0.15 ||
          l.normal[0] * r.normal[0] + l.normal[1] * r.normal[1] < 0.995) continue;
      const [x, z] = l.b;
      const side = (c: Candidate, delta: number): Pt | undefined => {
        const n = c.ring.length;
        const q = c.ring[(c.front.edge + delta + n) % n];
        const dx = q[0] - x, dz = q[1] - z, len = Math.hypot(dx, dz);
        if (len < l.depth + 0.25) return;
        const [nx, nz] = c.shop.normal;
        // 側牆偏離法線太多會穿過門框，尤其銳角、轉角和圓角一律保留。
        if ((dx * nx + dz * nz) / len > -0.996) return;
        return [dx / len, dz / len];
      };
      const u = side(end, 2), v = side(start, -1);
      if (!u || !v || Math.hypot(u[0] - v[0], u[1] - v[1]) > 1e-6) continue;
      const at = (d: number): Pt => [x + u[0] * d, z + u[1] * d];
      // 第三棟建物若侵入共用通道，保留兩側的原牆。
      if (this.occupied(l.b, u[1], -u[0], -0.85, 0.85, POST, l.depth, start.owner, end.owner)) continue;
      start.front.left = end.front.right = { post: at(POST), back: at(l.depth) };
      l.openEnd = r.openStart = true;
    }
  }
}

const tint = (rgb: Rgb, f: number): Rgb => rgb.map((x) => Math.min(255, Math.round(x * f))) as Rgb;

/** 用內凹店面、兩側門框與實柱取代原牆的底層。所有三角形與建物共用材質和碰撞網格。 */
export function addFrontage(mb: MeshBuilder, r: Pt[], f: Frontage, top: number, wall: Rgb, code: number) {
  const a = r[f.edge], b = r[(f.edge + 1) % r.length];
  const width = Math.hypot(b[0] - a[0], b[1] - a[1]), depth = f.depth;
  const ux = (b[0] - a[0]) / width, uz = (b[1] - a[1]) / width;
  const head = f.shop ? SHOP_HEAD : 2.48;
  const light = tint(wall, 1.1), shade = tint(wall, 0.67);
  const oldCode = mb.code;
  // u 從左至右、v 向建物內部。所有底端 y=0 的點與外牆一同做坡地裙腳。
  const vertex = (u: number, v: number, y: number, nx: number, ny: number, nz: number, color: Rgb, tex = 0) => {
    // 柱子、門框及簷底不畫窗。以未用的 u = -3 - 反光量編碼營業店格漏光，
    // 越往騎樓內側越亮，臨街外緣較暗。住宅與關店時不加光。
    if (f.shop && mb.code === PLAIN) {
      const bay = Math.max(0, Math.min(f.bays - 1, Math.floor(f.bays * u / width)));
      tex = -3 - shopBrightness(code, bay) * (0.24 + 0.76 * v / depth);
    }
    return mb.vertex(a[0] + ux * u - uz * v, y, a[1] + uz * u + ux * v, nx, ny, nz, color, tex);
  };
  function wallFace(u0: number, v0: number, u1: number, v1: number, low: number, high: number,
    color: Rgb, material = PLAIN, tex0 = 0, tex1 = 0) {
    mb.code = material;
    const length = Math.hypot(u1 - u0, v1 - v0);
    if (length < 1e-6) return;
    const du = (u1 - u0) / length, dv = (v1 - v0) / length;
    const nx = uz * du + ux * dv, nz = -ux * du + uz * dv;
    const p = vertex(u0, v0, low, nx, 0, nz, color, tex0);
    vertex(u0, v0, high, nx, 0, nz, color, tex0);
    vertex(u1, v1, high, nx, 0, nz, color, tex1);
    vertex(u1, v1, low, nx, 0, nz, color, tex1);
    mb.tri(p, p + 1, p + 2); mb.tri(p, p + 2, p + 3);
  }
  // 上層留在原始牆線，招牌帶與真實開口柱距一致。
  const pitch = frontageBays(width, f) * SHOP_PILLAR_GAP;
  wallFace(0, 0, width, 0, head, top, wall, facadeCode(code, top, true), 0, pitch);
  wallFace(0, 0, JAMB, 0, 0, head, light);
  const end = width - JAMB;
  wallFace(end, 0, width, 0, 0, head, light);
  wallFace(JAMB, 0, JAMB, f.left ? POST : depth, 0, head, shade);
  wallFace(end, f.right ? POST : depth, end, 0, 0, head, shade);
  // 開通後兩端仍有實柱。補齊柱背、櫥窗側邊和下向簷底，精確接到另一棟的同一組端點。
  function join(open: Opening, left: boolean) {
    const local = ([x, z]: Pt): Pt => [(x - a[0]) * ux + (z - a[1]) * uz, (z - a[1]) * ux - (x - a[0]) * uz];
    const p = local(open.post), q = local(open.back);
    if (left) {
      wallFace(JAMB, POST, ...p, 0, head, shade);
      wallFace(...q, JAMB, depth, 0, head, shade);
    } else {
      wallFace(...p, end, POST, 0, head, shade);
      wallFace(end, depth, ...q, 0, head, shade);
    }
    const side: Pt[] = left ? [p, [JAMB, POST], [JAMB, depth], q] : [[end, POST], p, q, [end, depth]];
    const k = mb.vertexCount;
    for (const [u, v] of side) vertex(u, v, head, 0, -1, 0, shade);
    mb.tri(k, k + 1, k + 2);
    mb.tri(k, k + 2, k + 3);
  }
  if (f.left) join(f.left, true);
  if (f.right) join(f.right, false);
  if (f.shop) {
    wallFace(JAMB, depth, end, depth, 0, head, shade, code, SHOP_PILLAR_W, pitch);
    // 中間獨立方柱；兩端的實牆兼作邊柱，避免連棟重複。
    for (let j = 1; j < f.bays; j++) {
      const x = width * j / f.bays, h = POST / 2;
      wallFace(x - h, 0, x + h, 0, 0, head, light);
      wallFace(x + h, 0, x + h, 2 * h, 0, head, wall);
      wallFace(x + h, 2 * h, x - h, 2 * h, 0, head, shade);
      wallFace(x - h, 2 * h, x - h, 0, 0, head, wall);
    }
  } else {
    // 透天一樓以窄玄關、門楣氣窗及寬金屬門分隔。保留住宅身分，不掛店招。
    const { seed } = unpackBuildingCode(code);
    const door = JAMB + vestibuleWidth(width);
    wallFace(JAMB, depth, door, depth, 0, head - 0.38, seed % 2 ? [96, 91, 81] : [79, 96, 98]);
    wallFace(JAMB, depth, door, depth, head - 0.38, head, [128, 158, 165]);
    wallFace(door, depth, door + DOOR_FRAME, depth, 0, head, wall);
    // 無窗門板用 -1 到 -2.5 表示 0 到 3 片。避免增加三角形或與騎樓漏光共用區間。
    wallFace(door + DOOR_FRAME, depth, end, depth, 0, head,
      seed % 3 ? [148, 153, 151] : [136, 140, 145], PLAIN, -1, -1 - garagePanels(width) / 2);
    wallFace(door - 0.18, depth - 0.03, door - 0.12, depth - 0.03, 0.81, 1.34, [212, 211, 188]);
  }
  mb.code = PLAIN;
  // 真正的下向簷底，前緣淺、內側深，日夜都能讀出深度。
  const p = vertex(JAMB, 0, head, 0, -1, 0, light);
  vertex(end, 0, head, 0, -1, 0, light);
  vertex(end, depth, head, 0, -1, 0, shade);
  vertex(JAMB, depth, head, 0, -1, 0, shade);
  mb.tri(p, p + 1, p + 2); mb.tri(p, p + 2, p + 3);
  mb.code = oldCode;
}
