import Flatbush from 'flatbush';
import { BAR_LEN, DASH_ON, DASH_OFF, STOP_W, STRIP_MIN_LEN } from '../../../src/config/street';
import type { RoadIndex } from '../../../src/map/road-index';
import { QUANT, type WorldRoad, type WorldStreet } from '../../../src/map/types';
import type { Pt } from '../../../src/world/gen/geom';
import { cumLength, offsetLine, sliceLine } from '../../../src/world/gen/polyline';
import { stripAxis } from './street';

type Strip = WorldStreet['strips'][number];
const pt = (q: number[], i: number): Pt => [q.at(i * 2)! / QUANT, q.at(i * 2 + 1)! / QUANT];
const points = (s: Strip) => Array.from({ length: s.pts.length / 2 }, (_, i) => pt(s.pts, i));
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];
const cross = (a: Pt, b: Pt) => a[0] * b[1] - a[1] * b[0];

/** 配對兩向道採樣由不同端點起算。只銜接一個取樣步距內、同名平行且沒有橫向道路的中線。 */
export function closePairSeams(st: WorldStreet, index: RoadIndex) {
  const used = new Set<Strip>();
  const ends = st.strips.filter((s) => s.m.filter((m) => m.c && !m.d).length === 2).flatMap((s) =>
    [0, -1].map((i) => {
      const p = pt(s.pts, i), out = sub(p, pt(s.pts, i ? -2 : 1));
      return { s, i, p, out, len: Math.hypot(...out), pair: s.m.length === 2 };
    })).sort((a, b) => a.p[0] - b.p[0]);
  const stops = st.strips.filter((s) => s.m.some((m) => m.w === STOP_W * 100));
  for (const [i, a] of ends.entries()) for (let j = i + 1; j < ends.length; j++) {
    const b = ends[j], v = sub(b.p, a.p);
    if (v[0] > 1.05) break;
    const gap = Math.hypot(...v);
    if (used.has(a.s) || used.has(b.s) || a.s === b.s || (!a.pair && !b.pair) || gap < 0.2 || gap > 1.05 || Math.min(a.len, b.len) < 2 ||
        dot(a.out, v) < 0.98 * gap * a.len || dot(b.out, v) > -0.98 * gap * b.len ||
        dot(a.out, b.out) > -0.995 * a.len * b.len) continue;
    const x = (a.p[0] + b.p[0]) / 2, z = (a.p[1] + b.p[1]) / 2;
    const near = index.near(x, z).filter((h) => h.distance <= h.way.width / 2 + 0.35);
    if (!near[0]?.way.name || near.some((h) => h.way.name !== near[0].way.name ||
        Math.abs(v[0] * h.dirX + v[1] * h.dirZ) < 0.9 * gap)) continue;
    if (st.crosswalks.some((c) => Math.hypot(x - c.p[0] / QUANT, z - c.p[1] / QUANT) <= c.h / QUANT + BAR_LEN / 2 + 0.6) ||
        st.medians.some((m) => m.ws.some((_, k) => Math.hypot(x - m.pts[2 * k] / QUANT, z - m.pts[2 * k + 1] / QUANT) < 1.2)) ||
        stops.some((s) => {
          const p = pt(s.pts, 0), d = sub(pt(s.pts, 1), p);
          const t = Math.max(0, Math.min(1, dot([x - p[0], z - p[1]], d) / (dot(d, d) || 1)));
          return Math.hypot(x - p[0] - t * d[0], z - p[1] - t * d[1]) < 1;
        })) continue;
    // 含白線的完整車道不移動，只延伸獨立黃線。兩組均獨立時讓接點成為同向首尾。
    const [move, fixed] = a.pair ? [a, b] : [b, a];
    const reverse = (s: Strip) => points(s).reverse().flat().map((n) => Math.round(n * QUANT));
    if (fixed.pair) {
      move.s.pts.splice(move.i * 2, 2, ...fixed.p.map((n) => Math.round(n * QUANT)));
      if (move.i === fixed.i) move.s.pts = reverse(move.s);
    } else {
      // 雙向道接入分幅道路。白線保持原來的起迄點，黃線共用一條軸算斜接。
      const lead = move.i === 0 ? reverse(move.s) : move.s.pts;
      const tail = fixed.i === 0 ? fixed.s.pts : reverse(fixed.s);
      move.s.pts = [...lead.slice(0, -2), ...tail];
      fixed.s.m = fixed.s.m.filter((m) => !m.c);
    }
    used.add(a.s);
    used.add(b.s);
  }
}

interface Span { s: Strip; line: Pt[]; cum: number[]; stop: boolean; role?: 'over' | 'under' }
interface Stroke { owner: Span; a: Pt; v: Pt; index: number }

/** 僅處理能與完整地下道／橋面軸對上的白線。分層未重建時，在實際相交區保留上層標線。 */
export function trimGradeCrossings(strips: Strip[], roads: WorldRoad[], index: RoadIndex) {
  const profiles = new Map<string, Span['role']>();
  for (const r of roads) {
    if (!r.oneway) continue;
    if (r.highway === 'trunk' && r.name.endsWith('地下道')) profiles.set(r.pts.join(','), 'under');
    else if (r.name.endsWith('橋')) {
      const i = Math.floor(r.pts.length / 4), a = pt(r.pts, i - 1), b = pt(r.pts, i);
      const d = sub(b, a);
      const parallel = index.near(...a, 30).some((h) => h.way.name === r.name && h.way.osmId !== r.osmId &&
        h.way.oneway && d[0] * h.dirX + d[1] * h.dirZ < -0.9 * Math.hypot(...d));
      if (parallel) profiles.set(r.pts.join(','), 'over');
    }
  }
  if (!profiles.size) return strips;
  const segments: Stroke[] = [];
  for (const s of strips) {
    if (s.m.some((m) => m.c)) continue;
    const line = points(s);
    const owner: Span = { s, line, cum: cumLength(line), stop: s.m[0].w === STOP_W * 100, role: profiles.get(s.pts.join(',')) };
    for (const m of s.m) {
      if (m.d) continue;
      const off = m.o ? offsetLine(line, m.o / 100) : line;
      for (let i = 0; i + 1 < off.length; i++) segments.push({ owner, a: off[i], v: sub(off[i + 1], off[i]), index: i });
    }
  }
  if (!segments.length) return strips;
  const tree = new Flatbush(segments.length);
  const box = ({ a: [x, z], v: [u, v] }: Stroke): [number, number, number, number] =>
    [Math.min(x, x + u), Math.min(z, z + v), Math.max(x, x + u), Math.max(z, z + v)];
  for (const s of segments) tree.add(...box(s));
  tree.finish();
  const affected = new Map<Strip, { span: Span; ranges: Map<Span, [number, number]> }>();
  for (const main of segments) {
    const role = main.owner.role;
    if (!role) continue;
    for (const j of tree.search(...box(main))) {
      const other = segments[j];
      if (other.owner.role || (other.owner.stop && role === 'over')) continue;
      const [low, high] = role === 'under' ? [main, other] : [other, main];
      const den = cross(low.v, high.v);
      if (!den || Math.abs(den) < 0.85 * Math.hypot(...low.v) * Math.hypot(...high.v)) continue;
      const relative = sub(high.a, low.a);
      const t = cross(relative, high.v) / den, u = cross(relative, low.v) / den;
      if (Math.min(t, u) <= 0 || Math.max(t, u) >= 1) continue;
      const { owner: span, index: i } = low;
      const d = sub(span.line[i + 1], span.line[i]);
      const q = sub(low.a, span.line[i]);
      const station = span.cum[i] + (dot(q, d) + t * dot(low.v, d)) / (Math.hypot(...d) || 1);
      const entry = affected.get(span.s) ?? { span, ranges: new Map<Span, [number, number]>() };
      const old = entry.ranges.get(high.owner) ?? [Infinity, -Infinity];
      entry.ranges.set(high.owner, [Math.min(old[0], station - 0.7), Math.max(old[1], station + 0.7)]);
      affected.set(span.s, entry);
    }
  }
  return strips.flatMap((s) => {
    const hit = affected.get(s);
    if (!hit) return [s];
    const { line, cum } = hit.span, len = cum.at(-1)!;
    const pieces: Strip[] = [];
    let start = 0;
    for (const [a, b] of [...hit.ranges.values(), [len, len]].sort((a, b) => a[0] - b[0])) {
      const emit = (at: number, marks: Strip['m']) => {
        if (!marks.length || a - at < STRIP_MIN_LEN + 0.1) return;
        const piece = stripAxis(sliceLine(line, cum, at, a), false);
        pieces.push({ pts: piece.flat().map((v) => Math.round(v * QUANT)), m: marks });
      };
      // 切出下段後在原虛線週期的下一個起點續畫，避免相位改變造成鄰路另一處交錯。
      if (start > 0 && s.m.some((m) => m.d)) {
        const period = DASH_ON + DASH_OFF;
        emit(start, s.m.filter((m) => !m.d));
        emit(Math.ceil(start / period) * period, s.m.filter((m) => m.d));
      } else emit(start, s.m);
      start = Math.max(start, b);
    }
    return pieces;
  });
}
