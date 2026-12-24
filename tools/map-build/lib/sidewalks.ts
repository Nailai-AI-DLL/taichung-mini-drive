// 臺中市「人行道主體範圍圖」(data.gov.tw 178341;docs/decisions/0065)。
// 有資料的地方照實際範圍畫人行道;沒有的地方,遊戲原本推估的路側帶改當柏油路肩。
// 道路面圖(R0003)有些路段含人行道、有些不含,不能統一扣寬度,所以車道外緣一律以人行道內緣為準。
import { readFileSync } from 'node:fs';
import { CENTER_MIN_W, LANE_MIN } from '../../../src/config/street';
import { QUANT, type WorldRoad } from '../../../src/map/types';
import type { Origin } from '../../../src/map/projection';
import { clipPolygon, type Pt, type Rect } from '../../../src/world/gen/geom';
import { cumLength, leftNormal, pointAt } from '../../../src/world/gen/polyline';

const CELL = 25;
/** 從中心線往外看,人行道內緣離路緣多遠以內算這條路的(公尺) */
export const WALK_REACH = 3.5;
/** 至少這個比例的長度有人行道,才據以收窄車道 */
const TRIM_COVER = 0.3;
const TRIM_MIN = 0.75;
/** 車道至少留這麼寬(公尺),有車道數時另以每車道計 */
const KEEP_LANE = LANE_MIN, KEEP_MIN = 5.5;

export interface WalkSpan { from: number; to: number }

/** 讀 Shapefile 多邊形的外環,轉世界座標並裁到範圍內。四筆有兩個環,內環(逆時針)略過。 */
export function readWalks(file: string, origin: Origin, rect: Rect): Pt[][] {
  const b = readFileSync(file);
  const out: Pt[][] = [];
  for (let o = 100; o + 8 < b.length;) {
    const size = b.readInt32BE(o + 4) * 2, r = o + 8;
    o = r + size;
    if (b.readInt32LE(r) !== 5) continue;
    const parts = b.readInt32LE(r + 36), count = b.readInt32LE(r + 40), base = r + 44 + 4 * parts;
    for (let k = 0; k < parts; k++) {
      const start = b.readInt32LE(r + 44 + 4 * k), end = k + 1 < parts ? b.readInt32LE(r + 48 + 4 * k) : count;
      let area = 0;
      const ring: Pt[] = [];
      for (let i = start; i < end - 1; i++) {
        const e = b.readDoubleLE(base + 16 * i), n = b.readDoubleLE(base + 16 * i + 8);
        area += e * b.readDoubleLE(base + 16 * i + 24) - b.readDoubleLE(base + 16 * i + 16) * n;
        ring.push([e - origin.e, origin.n - n]);
      }
      if (area >= 0) continue; // 外環順時針
      const clipped = tidy(clipPolygon(ring, rect));
      if (clipped.length >= 3) out.push(clipped);
    }
  }
  return out;
}

/** 量化到 0.1 m,去掉重複與幾乎共線的點(偏離 6 cm 內) */
function tidy(ring: Pt[]): Pt[] {
  let r = ring.map(([x, z]): Pt => [Math.round(x * QUANT) / QUANT, Math.round(z * QUANT) / QUANT]);
  r = r.filter((p, i) => { const q = r[(i + 1) % r.length]; return p[0] !== q[0] || p[1] !== q[1]; });
  // 省略的點都要記住,離最後的邊仍在 6 cm 內才能省,避免誤差累積
  const cut = new Map<Pt, Pt[]>();
  for (let i = 0; i < r.length && r.length > 3;) {
    const a = r[(i + r.length - 1) % r.length], p = r[i], c = r[(i + 1) % r.length];
    const dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz);
    const gone = [...(cut.get(a) ?? []), p, ...(cut.get(p) ?? [])];
    if (l > 1e-6 && gone.every(q => {
      const t = ((q[0] - a[0]) * dx + (q[1] - a[1]) * dz) / l;
      return t > -0.01 && t < l + 0.01 && Math.abs((q[0] - a[0]) * dz - (q[1] - a[1]) * dx) / l < 0.06;
    })) {
      cut.set(a, gone);
      r.splice(i, 1);
    } else i++;
  }
  return r;
}

export class WalkIndex {
  private cells = new Map<string, Pt[][]>();
  constructor(readonly rings: Pt[][]) {
    for (const ring of rings) {
      const xs = ring.map(p => p[0]), zs = ring.map(p => p[1]);
      for (let x = Math.floor(Math.min(...xs) / CELL); x <= Math.floor(Math.max(...xs) / CELL); x++)
        for (let z = Math.floor(Math.min(...zs) / CELL); z <= Math.floor(Math.max(...zs) / CELL); z++) {
          const key = x + ',' + z, list = this.cells.get(key);
          if (list) list.push(ring); else this.cells.set(key, [ring]);
        }
    }
  }

  /** 從 p 沿單位向量 n 往外,第一段人行道的起訖距離。起點就在人行道上時不算(中心線本身偏了)。 */
  span(p: Pt, n: Pt, reach: number): WalkSpan | undefined {
    const seen = new Set<Pt[]>();
    for (let t = 0; t <= reach + CELL / 2; t += CELL / 2) {
      const u = Math.min(t, reach);
      for (const r of this.cells.get(Math.floor((p[0] + n[0] * u) / CELL) + ',' + Math.floor((p[1] + n[1] * u) / CELL)) ?? []) seen.add(r);
    }
    const spans: WalkSpan[] = [];
    for (const ring of seen) {
      const hits: number[] = [];
      let behind = 0;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        const sa = (a[0] - p[0]) * n[1] - (a[1] - p[1]) * n[0], sb = (b[0] - p[0]) * n[1] - (b[1] - p[1]) * n[0];
        if (sa > 0 === sb > 0) continue;
        const k = sa / (sa - sb);
        const d = (a[0] + (b[0] - a[0]) * k - p[0]) * n[0] + (a[1] + (b[1] - a[1]) * k - p[1]) * n[1];
        if (d > 0) hits.push(d); else behind++;
      }
      if (behind % 2) return undefined;
      hits.sort((a, b) => a - b);
      for (let i = 0; i + 1 < hits.length; i += 2) if (hits[i] <= reach) spans.push({ from: hits[i], to: hits[i + 1] });
    }
    spans.sort((a, b) => a.from - b.from);
    const first = spans[0];
    if (!first) return undefined;
    // 相鄰兩筆首尾相接時視為同一段
    for (const s of spans) if (s.from <= first.to + 0.3) first.to = Math.max(first.to, s.to);
    return first;
  }
}

/** 一側的覆蓋比例與內緣距離中位數。side:1 = 行進方向右側,-1 = 左側。頭尾各略過 8 m,避開路口轉角。 */
export function sideProfile(walks: WalkIndex, pts: Pt[], width: number, side: 1 | -1) {
  const cum = cumLength(pts), len = cum[cum.length - 1];
  const margin = Math.min(8, len / 4);
  const n = Math.max(1, Math.round((len - 2 * margin) / 5));
  const from: number[] = [];
  for (let i = 0; i < n; i++) {
    const { p, dir } = pointAt(pts, cum, margin + ((len - 2 * margin) * (i + 0.5)) / n);
    const l = leftNormal(dir);
    const s = walks.span(p, [-l[0] * side, -l[1] * side], width / 2 + WALK_REACH);
    if (s && s.to - s.from > 0.6) from.push(s.from);
  }
  from.sort((a, b) => a - b);
  return { cover: from.length / n, samples: from.length, inner: from.length ? from[from.length >> 1] : NaN };
}

type Lane = { road: WorldRoad; pts: Pt[] };
/** 一側有多少比例的長度緊鄰同名的另一條單行道;same = 只算同方向 */
function besideShare({ road, pts }: Lane, group: Lane[], side: 1 | -1, reach: number, same: boolean) {
  const cum = cumLength(pts), len = cum[cum.length - 1], n = Math.max(3, Math.round(len / 10));
  let near = 0;
  for (let k = 0; k < n; k++) {
    const { p, dir } = pointAt(pts, cum, (len * (k + 0.5)) / n);
    if (group.some(o => o.road !== road && o.pts.some((b, i) => {
      if (!i) return false;
      const a = o.pts[i - 1], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
      const cos = l < 0.1 ? 0 : (dx * dir[0] + dz * dir[1]) / l;
      if (same ? cos < 0.9 : Math.abs(cos) < 0.9) return false;
      const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (l * l);
      if (t < 0 || t > 1) return false;
      const off = side * ((a[1] + dz * t - p[1]) * dir[0] - (a[0] + dx * t - p[0]) * dir[1]);
      return off > 2 && off < (road.width + o.road.width) / 2 + reach;
    }))) near++;
  }
  return near / n;
}

/**
 * 右側過半長度緊鄰同名、同方向的另一條單行道:中間是快慢分隔帶,不是路肩(標 div)。
 * 回傳獨立的單行道(左側沒有同名道路並行),左側要當路肩畫邊線。
 */
export function markDividers(roads: WorldRoad[]) {
  const groups = new Map<string, Lane[]>();
  for (const road of roads) if (road.oneway && !road.elev && !road.layer && road.highway !== 'service') {
    const k = road.name || `#${road.osmId}`;
    groups.set(k, [...(groups.get(k) ?? []), { road, pts: line(road) }]);
  }
  let count = 0;
  const single = new Set<number>();
  for (const group of groups.values()) for (const lane of group) {
    const { road } = lane;
    if (road.sidewalk <= 0) continue;
    if (road.name && besideShare(lane, group, 1, road.sidewalk + 3, true) > 0.5) { road.div = 1; count++; }
    if (besideShare(lane, group, -1, 25, false) < 0.2) single.add(road.osmId);
  }
  return { count, single };
}

interface Way { id: number; nodes: number[]; line: Pt[]; pieces: WorldRoad[] }
const key = (x: number, z: number) => Math.round(x * QUANT) + ',' + Math.round(z * QUANT);
const line = (r: WorldRoad): Pt[] => {
  const out: Pt[] = [];
  for (let i = 0; i < r.pts.length; i += 2) out.push([r.pts[i] / QUANT, r.pts[i + 1] / QUANT]);
  return out;
};

/** 收窄後至少留的寬度。原本就畫不了中線的雙向窄路(< 8 m)不必為中線保留 8 m */
const floor = (r: WorldRoad) => Math.max(KEEP_MIN, r.oneway || r.width < CENTER_MIN_W ? 0 : CENTER_MIN_W, r.lanes ? r.lanes * (r.oneway ? 1 : 2) * KEEP_LANE : 0);

/** 收窄後車道仍壓到人行道超過 1 m 的路側與原因(寫進 data/osm/derived,追查用) */
export function overlaps(ways: Way[], walks: WalkIndex, locked: (r: WorldRoad) => string | undefined) {
  const out: { osmId: number; name: string; side: 1 | -1; width: number; lanes?: number; over: number; cover: number; len: number; at: Pt; why: string }[] = [];
  for (const w of ways) for (const road of w.pieces) {
    if (road.elev || road.layer || road.highway === 'service') continue;
    const pts = line(road), cum = cumLength(pts), len = cum.at(-1)!;
    for (const side of [1, -1] as const) {
      const s = sideProfile(walks, pts, road.width, side), over = road.width / 2 - s.inner;
      if (!(over > 1)) continue;
      const why = locked(road) ?? (/_link$|motorway|trunk/.test(road.highway) ? '匝道或快速道路'
        : w.pieces.length !== 1 || w.nodes.length !== w.line.length ? '分段道路'
        : len < 20 ? '短段' : s.cover < TRIM_COVER || s.samples < 3 ? '只有部分路段有人行道'
        : road.width - floor(road) < 0.3 ? '已到寬度下限' : '其他');
      out.push({ osmId: road.osmId, name: road.name, side, width: road.width, ...(road.lanes && { lanes: road.lanes }), over: Math.round(over * 100) / 100, cover: Math.round(s.cover * 100) / 100, len: Math.round(len), at: pointAt(pts, cum, len / 2).p.map(Math.round) as Pt, why });
    }
  }
  return out;
}

/**
 * 車道外側壓到實際人行道時收窄,並把中心線往另一側移一半。共用節點一起移,側街跟著接上。
 * 接到高架、匝道、skip 的路(已校正或匝道方案核對過),或同方向延續但沒有收窄的路時,那個節點固定不動。
 */
export function trimToWalks(ways: Way[], walks: WalkIndex, crossings: { nodes: number[]; line: Pt[] }[], skip: (r: WorldRoad) => boolean) {
  const byNode = new Map<number, Way[]>();
  for (const w of ways) for (const n of new Set(w.nodes)) byNode.set(n, [...(byNode.get(n) ?? []), w]);
  const raised = (r: WorldRoad) => !!r.elev || !!r.layer || /_link$|motorway|trunk/.test(r.highway);
  const shift = new Map<Way, number>();
  const audit: { osmId: number; name: string; before: number; after: number; shift: number }[] = [];
  /** 收窄前的寬度。同一個 osmId 可能切成好幾段,只收其中一段,所以認物件不認編號 */
  const widths = new Map<WorldRoad, number>();
  let skipped = 0;
  for (const w of ways) {
    const road = w.pieces[0];
    if (!road || raised(road) || road.highway === 'service' || road.width < 6) continue;
    const pts = line(road), len = cumLength(pts).at(-1)!;
    if (len < 20) continue;
    const cut = ([1, -1] as const).map(side => {
      const s = sideProfile(walks, pts, road.width, side);
      const over = road.width / 2 - s.inner;
      return s.cover >= TRIM_COVER && s.samples >= 3 && over > TRIM_MIN ? over : 0;
    });
    let total = cut[0] + cut[1];
    if (!total) continue;
    if (w.pieces.length !== 1 || w.nodes.length !== w.line.length || road.pts.length !== w.line.length * 2 || skip(road)) { skipped += len; continue; }
    const keep = Math.min(road.width, Math.max(floor(road), road.width * 0.45));
    const k = Math.min(1, (road.width - keep) / total);
    total *= k;
    if (total < 0.3) continue;
    const before = road.width;
    widths.set(road, before);
    road.width = Math.round((before - total) * 100) / 100;
    const move = ((cut[1] - cut[0]) * k) / 2; // 正 = 往右
    shift.set(w, move);
    audit.push({ osmId: w.id, name: road.name, before, after: road.width, shift: Math.round(move * 100) / 100 });
  }

  // 路口之間的短段量不準,跟著接在頭尾的同名同向路收,避免寬度忽大忽小
  for (let grew = true; grew;) {
    grew = false;
    for (const w of ways) {
      const road = w.pieces[0];
      if (!road?.name || shift.has(w) || w.pieces.length !== 1 || raised(road) || skip(road) || w.nodes.length !== w.line.length || cumLength(w.line).at(-1)! > 45) continue;
      const ends = [w.nodes[0], w.nodes.at(-1)!].flatMap(n => byNode.get(n) ?? []).filter(o => o !== w && o.pieces[0]?.name === road.name);
      // 單行合流成雙向的 Y 字口收窄會在中間露出破洞;接著不能收的路(匝道承接)則只是把落差搬到路口
      if (ends.some(o => o.pieces[0].oneway !== road.oneway || raised(o.pieces[0]) || skip(o.pieces[0]))) continue;
      const next = ends.filter(o => shift.has(o))
        .sort((a, b) => b.pieces[0].width - a.pieces[0].width)[0];
      const target = next && Math.max(next.pieces[0].width, floor(road));
      if (!next || road.width - target! < 1) continue;
      const before = road.width;
      widths.set(road, before);
      road.width = target!;
      const move = Math.sign(shift.get(next)!) * Math.min(Math.abs(shift.get(next)!), (before - road.width) / 2);
      shift.set(w, move);
      audit.push({ osmId: w.id, name: road.name, before, after: road.width, shift: Math.round(move * 100) / 100 });
      grew = true;
    }
  }

  const moves = new Map<number, { d: Pt; n: number }>();
  for (const [w, move] of shift) {
    if (Math.abs(move) < 0.1) continue;
    const cum = cumLength(w.line), len = cum[cum.length - 1];
    const dirAt = (o: Way, i: number): Pt => {
      const a = o.line[Math.max(0, i - 1)], b = o.line[Math.min(o.line.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    };
    const locked = (i: number) => (byNode.get(w.nodes[i]) ?? []).some(o => {
      if (o.pieces.some(r => raised(r) || skip(r))) return true;
      if (o === w || shift.has(o) || (i !== 0 && i !== w.nodes.length - 1)) return false;
      const a = dirAt(w, i), b = dirAt(o, o.nodes.indexOf(w.nodes[i]));
      return Math.abs(a[0] * b[1] - a[1] * b[0]) < 0.5;
    });
    const locks = w.nodes.flatMap((_, i) => (locked(i) ? [cum[i]] : []));
    w.nodes.forEach((node, i) => {
      const gap = Math.min(...locks.map(s => Math.abs(s - cum[i])), len * 2);
      const t = Math.min(1, gap / Math.max(16, 12 * Math.abs(move)));
      const d = move * t * t * (3 - 2 * t), dir = dirAt(w, i);
      const m = moves.get(node) ?? { d: [0, 0] as Pt, n: 0 };
      moves.set(node, { d: [m.d[0] - dir[1] * d, m.d[1] + dir[0] * d], n: m.n + 1 });
    });
  }
  const touched = new Set<Way>();
  for (const node of moves.keys()) for (const w of byNode.get(node) ?? []) touched.add(w);
  const moved = (node: number, p: Pt): Pt => {
    const m = moves.get(node);
    return m ? [p[0] + m.d[0] / m.n, p[1] + m.d[1] / m.n] : p;
  };
  for (const w of touched) {
    if (w.nodes.length !== w.line.length) continue;
    const next = w.line.map((p, i) => moved(w.nodes[i], p));
    const map = new Map(w.line.map((p, i) => [key(...p), next[i]]));
    for (const r of w.pieces) r.pts = line(r).flatMap(p => (map.get(key(...p)) ?? p).map(v => Math.round(v * QUANT)));
    w.line = next;
  }
  for (const c of crossings) if (c.nodes.length === c.line.length) c.line = c.line.map((p, i) => moved(c.nodes[i], p));
  return { audit, widths, skippedM: Math.round(skipped) };
}
