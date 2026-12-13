// 白線先在整條街上分好虛線，再銜接共端點的內彎，最後才依分格取捨或裁切。
import { DASH_OFF, DASH_ON, EDGE_W, STOP_W, ZONE_MAX } from '../../config/street';
import type { WorldStreet } from '../../map/types';
import type { Pt } from './geom';
import { dashes, offsetLine } from './polyline';

type Mark = WorldStreet['strips'][number]['m'][number];
type Strip = { line: Pt[]; m: readonly Mark[] };
type End = { s: Strip; head: boolean };
const white = (m: Mark) => !m.c && m.w <= EDGE_W * 100 && m.o !== 0;
const key = (p: Pt) => p[0] + ',' + p[1];
const sub = (a: Pt, b: Pt): Pt => [a[0] - b[0], a[1] - b[1]];
const cross = (a: Pt, b: Pt) => a[0] * b[1] - a[1] * b[0];
const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];
const at = (a: Pt, v: Pt, t: number): Pt => [a[0] + v[0] * t, a[1] + v[1] * t];

function segment(line: Pt[], head: boolean) {
  const p = head ? line[0] : line.at(-1)!;
  const d = sub(head ? line[1] : line.at(-2)!, p);
  const len = Math.hypot(...d);
  return { p, len, v: [d[0] / (len || 1), d[1] / (len || 1)] as Pt };
}

function intersect(a: ReturnType<typeof segment>, b: ReturnType<typeof segment>) {
  const den = cross(a.v, b.v);
  if (Math.abs(den) < 1e-7) return;
  const delta = sub(b.p, a.p);
  const f = cross(delta, b.v) / den,
    g = cross(delta, a.v) / den;
  if (f < 0 || g < 0 || f > a.len || g > b.len) return;
  return { f, g, sin: Math.abs(den) };
}

// 只讓確實畫到共用端點的虛線參與銜接。不得將空白週期補成實線。
function paintedEnd(e: End, m: Mark) {
  const line = offsetLine(e.s.line, m.o / 100);
  if (!m.d) return segment(line, e.head);
  const parts = dashes(line, DASH_ON, DASH_OFF);
  const part = e.head ? parts[0] : parts.at(-1);
  if (!part) return;
  const edge = segment(part, e.head);
  if (Math.hypot(...sub(edge.p, e.head ? line[0] : line.at(-1)!)) < 1e-5) return edge;
}

export function whiteSeams(strips: readonly Strip[]) {
  const ends = new Map<string, End[]>();
  const stops: ReturnType<typeof segment>[] = [];
  for (const s of strips) {
    if (s.line.length === 2 && s.m.some((m) => !m.c && !m.o && !m.d && m.w === STOP_W * 100))
      stops.push(segment(s.line, true));
    if (s.line.length < 2 || !s.m.some(white)) continue;
    for (const head of [true, false]) {
      const k = key(head ? s.line[0] : s.line.at(-1)!);
      const group = ends.get(k);
      if (group) group.push({ s, head });
      else ends.set(k, [{ s, head }]);
    }
  }
  return (s: Strip, m: Mark, runs: Pt[][]): Pt[][] => {
    // 有些快慢車道線在建圖時已轉為獨立折線 (o=0)，仍須與橫向停止線銜接。
    const independent = !m.c && !m.d && !m.o && m.w < EDGE_W * 100;
    if ((!white(m) && !independent) || !runs.length || s.line.length < 2) return runs;
    let out = runs;
    function replace(i: number, head: boolean, p: Pt) {
      if (out === runs) out = runs.slice();
      const path = out[i].slice();
      path[head ? 0 : path.length - 1] = p;
      out[i] = path;
    }
    if (!independent) for (const head of [true, false]) {
      const group = ends.get(key(head ? s.line[0] : s.line.at(-1)!));
      if (!group || group.length < 2) continue;
      for (const e of group) {
        if (e.s === s) continue;
        for (const n of e.s.m) {
          if (!white(n) || n.w !== m.w) continue;
          if (group.length === 2 && Math.abs(m.o + (e.head === head ? n.o : -n.o)) <= 1) {
            const a = paintedEnd({ s, head }, m),
              b = paintedEnd(e, n);
            if (!a || !b || dot(a.v, b.v) > -0.98) continue;
            const hit = intersect(a, b);
            if (
              !hit ||
              Math.max(hit.f, hit.g) > 0.23 ||
              a.len - hit.f < (m.d ? 0.5 : 0.1) ||
              b.len - hit.g < (n.d ? 0.5 : 0.1)
            )
              continue;
            // 讓兩幅光柵化後的兩側頂點平均值也對齊，與相鄰格的迭代順序無關。
            const p = at(a.p, a.v, hit.f),
              q = at(b.p, b.v, hit.g);
            replace(head ? 0 : runs.length - 1, head, [Math.fround((p[0] + q[0]) / 2), Math.fround((p[1] + q[1]) / 2)]);
          } else if (m.d && !n.d && !head && !e.head && m.o * n.o < 0) {
            // 同向匯流的兩條末段，只有虛線尾端穿越另一幅的實線時退讓。
            const a = segment(offsetLine(s.line, m.o / 100), false);
            const b = segment(offsetLine(e.s.line, n.o / 100), false);
            if (dot(a.v, b.v) < 0.87) continue;
            const hit = intersect(a, b);
            if (!hit || hit.sin < 0.12 || Math.max(hit.f, hit.g) > ZONE_MAX) continue;
            const p = at(a.p, a.v, hit.f);
            for (let i = runs.length - 1; i >= 0; i--) {
              const tail = segment(out[i], false);
              const diff = sub(p, tail.p),
                t = dot(tail.v, diff);
              if (t < 0 || t > 0.25 || Math.abs(cross(tail.v, diff)) > 1e-5) continue;
              const cut = t + 0.22 / hit.sin;
              if (tail.len - cut >= 0.5) replace(i, false, at(tail.p, tail.v, cut));
              break;
            }
          }
        }
      }
    }
    // 寧夏路等彎道的獨立白線會因軸線平移和分米量化而越過停止線中心。
    // 沿停止線法向量測。僅校正端點仍在色帶內的線段，不能遮蔽真正穿越路口的錯線。
    // 只收回末段，讓兩道漆仍有 5 cm 搭接，保留虛線週期、停止線及路口內部。
    if (!m.d && m.w < EDGE_W * 100 && stops.length)
      for (const head of [true, false]) {
        const a = segment(out[0], head);
        let trim = 0;
        for (const b of stops) {
          if (Math.abs(a.p[0] - b.p[0]) > b.len + STOP_W || Math.abs(a.p[1] - b.p[1]) > b.len + STOP_W) continue;
          const hit = intersect(a, b);
          if (
            !hit ||
            hit.sin < 0.95 ||
            hit.f * hit.sin > STOP_W / 2 ||
            Math.min(hit.g, b.len - hit.g) < STOP_W / 2
          ) continue;
          trim = Math.max(trim, hit.f + (STOP_W / 2 - 0.05) / hit.sin);
        }
        if (trim > 0 && a.len - trim >= 0.5) replace(0, head, at(a.p, a.v, trim));
      }
    return out;
  };
}
