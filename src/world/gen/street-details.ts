// 台灣街景的局部細節。紅黃線與停車格是依街道物件推估的視覺效果，並非實測停車規定。
// 全部加在原標線批次，一般路面、高架與碰撞體均不因這些裝飾改變。
import {
  BUS_POLE_HIT_R, LIGHT_HIT_R, SIGNAL_HIT_R, TREE_HIT_R, furnitureShow, SCOOTER_GROUP_MAX,
  SCOOTER_GROUP_MIN, SCOOTER_LEN, SCOOTER_MIN_SIDEWALK, SCOOTER_SLOT,
} from '../../config/furniture';
import { hexToRgb, PALETTE } from '../../config/palette';
import { propsMode } from '../../config/props';
import { BAR_LEN, CURB_W } from '../../config/street';
import { QUANT } from '../../map/quant';
import type { ChunkSrc } from '../chunks';
import type { ElevationSampler } from '../surface';
import { pointInPolygon, type Pt } from './geom';
import type { MeshBuilder } from './mesh';

type Road = ChunkSrc['roads'][number];
type Rgb = [number, number, number];
const red = hexToRgb('#E04942'), ochre = hexToRgb('#F3AD25');
const white = hexToRgb(PALETTE.markWhite), soil = hexToRgb('#786752'), grate = hexToRgb('#586463');
const roadsides = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified']);
const along = (p: Pt, d: Pt, s: number): Pt => [p[0] + s * d[0], p[1] + s * d[1]];
const right = (d: Pt): Pt => [-d[1], d[0]];
const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];

interface Segment {
  p: Pt;
  d: Pt;
  len: number;
  radius: number;
}

interface Edge extends Segment {
  road: Road;
}

function hits(q: Pt, seg: Segment, extra: number): boolean {
  const x = q[0] - seg.p[0], z = q[1] - seg.p[1];
  const t = Math.max(0, Math.min(seg.len, x * seg.d[0] + z * seg.d[1]));
  return (x - seg.d[0] * t) ** 2 + (z - seg.d[1] * t) ** 2 < (seg.radius + extra) ** 2;
}

/** 只取路旁對應的直線段。單向車道只選右側，避免畫到分隔島。 */
function nearest(p: Pt, edges: Edge[]) {
  let best: { edge: Edge; offset: number; s: number; side: number } | undefined;
  for (const edge of edges) {
    const { d, len, radius, road } = edge;
    const x = p[0] - edge.p[0], z = p[1] - edge.p[1];
    const s = x * d[0] + z * d[1];
    if (s < 0 || s > len) continue;
    const lateral = z * d[0] - x * d[1];
    if (lateral < 0 && road.oneway) continue;
    const offset = Math.abs(lateral) - radius;
    if (offset < 0 || offset > road.sidewalk + 3 || (best && offset >= best.offset)) continue;
    best = { edge, offset, s, side: Math.sign(lateral) };
  }
  return best;
}

/** 以遊戲圓柱碰撞半徑檢查整個白線外框。只裁剪畫線，不移動選配機車的模型或碰撞盒。 */
function parkingRun(f: ChunkSrc['furniture'], p: Pt, d: Pt, count: number, depth: number) {
  const half = SCOOTER_SLOT / 2, paint = 0.04;
  let blocked = 0;
  const check = ([x, z]: Pt, radius: number) => {
    const dx = x - p[0], dz = z - p[1];
    const v = Math.max(0, Math.abs(d[0] * dz - d[1] * dx) - depth / 2 - paint);
    if (v > radius) return;
    const u = dx * d[0] + dz * d[1];
    if (u < -radius - paint || u > count * SCOOTER_SLOT + radius + paint) return;
    for (let i = 0; i < count; i++) {
      const gap = Math.max(0, Math.abs(u - i * SCOOTER_SLOT - half) - half - paint);
      if (gap * gap + v * v <= radius * radius) blocked |= 1 << i;
    }
  };
  if (furnitureShow.trees) for (const t of f.trees) check(t, TREE_HIT_R);
  for (const l of f.lights) check(l.p, LIGHT_HIT_R);
  for (const s of f.signals) check(s.p, SIGNAL_HIT_R);
  for (const b of f.busStops) if (!b.shelter) check(b.p, BUS_POLE_HIT_R);
  if (!blocked) return { first: 0, slots: count };
  // 保留最長連續段，兩側仍沿用原車列格距，不能用偏移整排的方式避開柱子。
  let first = 0, slots = 0, start = 0;
  for (let i = 0; i < count; i++) {
    if (blocked & (1 << i)) start = i + 1;
    else if (i - start + 1 > slots) { first = start; slots = i - start + 1; }
  }
  return { first, slots };
}

export function addStreetDetails(mb: MeshBuilder, c: ChunkSrc, y: number, surface?: ElevationSampler) {
  const count = { red: 0, yellow: 0, stalls: 0, pits: 0 };
  const f = c.furniture;
  if (!f.signals.length && !f.busStops.length && !f.signs.length && !f.scooters.length && !f.trees.length) return count;
  const edges: Edge[] = [], blocked: Segment[] = [];
  for (const r of c.roads) {
    const eligible = !r.layer && !r.elev && r.sidewalk >= 1 && r.width >= 5.5 && roadsides.has(r.highway ?? '');
    for (let i = 1; i < r.pts.length; i++) {
      if (r.elev && Math.min(r.elev[i - 1], r.elev[i]) > 1) continue;
      const p = r.pts[i - 1], x = r.pts[i][0] - p[0], z = r.pts[i][1] - p[1];
      const len = Math.hypot(x, z);
      if (len < 0.01) continue;
      const e: Edge = { p, d: [x / len, z / len], len, radius: r.width / 2, road: r };
      blocked.push(e);
      if (eligible && len >= 4) edges.push(e);
    }
  }
  if (!edges.length) return count;
  // 穿越方向 v 的線段向外擴半個枕木長，涵蓋斜交的行穿線。
  for (const cw of c.street.crosswalks) {
    const d: Pt = [Math.cos(cw.v / 1000), Math.sin(cw.v / 1000)];
    const h = cw.h / QUANT;
    blocked.push({ p: along([cw.p[0] / QUANT, cw.p[1] / QUANT], d, -h), d, len: 2 * h, radius: BAR_LEN / 2 + 1 });
  }
  // 路口與水面除了檢查中心還須覆蓋外框，避免機車格端點或樹穴邊角伸進去。
  const rings = [...c.street.junctions, ...c.areas.filter(a => a.k === 2).map(a => a.ring)];
  function blockEdge(p: Pt, q: Pt, radius: number) {
    const x = q[0] - p[0], z = q[1] - p[1];
    const len = Math.hypot(x, z);
    if (len) blocked.push({ p, d: [x / len, z / len], len, radius });
  }
  for (const ring of rings) for (let i = 0; i < ring.length; i++) blockEdge(ring[i], ring[(i + 1) % ring.length], 0);
  for (const w of c.waterways) for (let i = 1; i < w.pts.length; i++) blockEdge(w.pts[i - 1], w.pts[i], w.w / 2);
  for (const md of c.street.medians) {
    for (let i = 1; i < md.line.length; i++) {
      blockEdge(md.line[i - 1], md.line[i], Math.max(md.ws[i - 1], md.ws[i]) / 20);
    }
  }
  const { minX, minZ, maxX, maxZ } = c.rect;
  function clear(p: Pt, margin: number, own: Segment): boolean {
    // 邊界外的路口與街道物件可能還沒載入，保留緩衝，不跨格補畫。
    if (Math.min(p[0] - minX, p[1] - minZ, maxX - p[0], maxZ - p[1]) < 8 + margin) return false;
    for (const seg of blocked) if (seg !== own && hits(p, seg, margin)) return false;
    for (const j of rings) if (pointInPolygon(p, j)) return false;
    if (surface) {
      const x = p[0], z = p[1];
      const dx = surface.sampleY(x + 1, z) - surface.sampleY(x - 1, z);
      const dz = surface.sampleY(x, z + 1) - surface.sampleY(x, z - 1);
      if (dx * dx + dz * dz > 0.24 ** 2) return false; // 坡度 > 12% 不畫
    }
    return true;
  }

  // 每段最長 2 m，後續與道路標線共用同一三角面地形插值。
  function strip(p: Pt, d: Pt, length: number, width: number, color: Rgb) {
    const steps = Math.ceil(length / 2), n = right(d);
    for (let i = 0; i <= steps; i++) {
      const [x, z] = along(p, d, i * length / steps);
      const k = mb.vertex(x - width * n[0] / 2, y, z - width * n[1] / 2, 0, 1, 0, color);
      mb.vertex(x + width * n[0] / 2, y, z + width * n[1] / 2, 0, 1, 0, color);
      if (i) {
        mb.tri(k - 2, k - 1, k);
        mb.tri(k, k - 1, k + 1);
      }
    }
  }

  // 機車排即使關閉模型仍保留空格。沿用機車中心與格距，邊界、窄道或臨路轉折容不下整排就略過。
  let rows = 0;
  for (const row of f.scooters) {
    if (rows === 2) break;
    if (row.n < SCOOTER_GROUP_MIN || row.n > SCOOTER_GROUP_MAX) continue;
    const d: Pt = [Math.cos(row.a), Math.sin(row.a)], n = right(d);
    const depth = SCOOTER_LEN + 0.14;
    const origin = along(row.p, d, -SCOOTER_SLOT / 2);
    const { first, slots } = parkingRun(f, origin, d, row.n, depth);
    if (slots < SCOOTER_GROUP_MIN) continue;
    const p = along(origin, d, first * SCOOTER_SLOT), len = SCOOTER_SLOT * slots;
    const found = nearest(along(p, d, len / 2), edges);
    if (!found || found.edge.road.sidewalk < SCOOTER_MIN_SIDEWALK) continue;
    const { edge, s, offset } = found;
    const halfSpan = len / 2 + 0.1;
    const reach = depth / 2 + Math.abs(dot(n, edge.d)) * halfSpan + 0.04;
    if (Math.min(s, edge.len - s) < halfSpan || offset < reach + CURB_W || offset + reach > edge.road.sidewalk) continue;
    let ok = true;
    for (let i = 0; i <= slots && ok; i++) {
      const q = along(p, d, i * SCOOTER_SLOT);
      ok = clear(q, depth / 2 + 0.2, edge);
    }
    if (!ok) continue;
    for (const side of [-1, 1]) strip(along(p, n, depth / 2 * side), d, len, 0.08, white);
    for (let i = 0; i <= slots; i++) strip(along(along(p, d, i * SCOOTER_SLOT), n, -depth / 2), n, depth, 0.08, white);
    blocked.push({ p, d, len, radius: depth / 2 + 0.18 });
    // 即使人行道很寬，紅黃線也不與同一排停車格並列。
    const curb = along(along(edge.p, edge.d, s - len / 2), right(edge.d), found.side * (edge.radius + CURB_W / 2));
    blocked.push({ p: curb, d: edge.d, len, radius: 0.32 });
    rows++;
    count.stalls += slots;
  }

  // 優先保留號誌、公車站旁的紅線。黃線只出現在店面招牌附近，避開已保留的停車格。
  function curb(anchor: Pt, key: 'red' | 'yellow') {
    const found = nearest(anchor, edges);
    if (!found) return;
    const { edge, s, side } = found;
    const { d, radius, len } = edge;
    const p = along(edge.p, right(d), side * (radius + CURB_W / 2));
    const half = key === 'red' ? 9 : 6;
    let start = Math.max(1, s - half);
    const stop = Math.min(len - 1, s + half);
    // 每公尺測試，最多取一段連續且至少 4 m 的適合區間。
    let first = start, longest = 0;
    for (let t = start; t <= stop; t++) {
      if (!clear(along(p, d, t), 0.65, edge)) start = t + 1;
      else if (t - start > longest) { first = start; longest = t - start; }
    }
    if (longest < 4) return;
    const q = along(p, d, first);
    strip(q, d, longest, 0.22, key === 'red' ? red : ochre);
    blocked.push({ p: q, d, len: longest, radius: 0.32 });
    count[key]++;
  }
  for (const b of f.busStops) { if (count.red >= 6) break; curb(b.p, 'red'); }
  for (const s of f.signals) { if (count.red >= 6) break; curb(s.p, 'red'); }
  for (const s of f.signs) { if (count.yellow >= 3) break; curb(s.p, 'yellow'); }

  // 路側樹穴。僅服務既有行道樹，不在公園、車道或中央分隔島生成新樹。
  if (furnitureShow.trees && propsMode() !== 'tripo') for (const p of f.trees) {
    if (count.pits === 8) break;
    const found = nearest(p, edges);
    if (!found || found.offset < 0.9 || found.offset + 0.6 > found.edge.road.sidewalk) continue;
    const { edge } = found;
    if (!clear(p, 0.78, edge)) continue;
    const d = edge.d, n = right(d);
    strip(along(p, d, -0.45), d, 0.9, 0.68, soil);
    for (const side of [-1, 1]) {
      strip(along(along(p, n, side * 0.41), d, -0.57), d, 1.14, 0.14, grate);
      strip(along(along(p, d, side * 0.51), n, -0.34), n, 0.68, 0.12, grate);
    }
    blocked.push({ p, d, len: 0, radius: 0.78 });
    count.pits++;
  }
  return count;
}
