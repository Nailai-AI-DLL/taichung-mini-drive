// 完整折線上先處理曲率、偏移與虛線相位，最後由格子做裁切或按中點認領。
import type { WorldStreet } from '../../map/types';
import { DASH_OFF, DASH_ON } from '../../config/street';
import type { Pt } from './geom';
import { dashes, offsetLine } from './polyline';
import { yellowAxis } from './yellow-curves';
import { whiteSeams } from './white-seams';

type Strip = { line: Pt[]; m: WorldStreet['strips'][number]['m'] };
// 斷面換寬仍共用中軸端點。兩段分別平移會令內側線相交、外側線分離。
// 僅為兩段相接且有相同雙黃線的緩彎計算共用斜接點，不跨路口尋找鄰線。
function yellowSeams(strips: Strip[]) {
  type End = { strip: Strip; head: boolean; next: Pt; offset: number };
  const ends = new Map<string, End[]>();
  const joins = new Map<Strip, { head?: Pt; tail?: Pt }>();
  for (const strip of strips) {
    const pair = strip.m.filter((m) => m.c && !m.d);
    if (pair.length !== 2 || !pair[0].o || pair[0].o !== -pair[1].o || strip.line.length < 2) continue;
    for (const head of [true, false]) {
      const key = (head ? strip.line[0] : strip.line.at(-1)!).join(',');
      const end = { strip, head, next: head ? strip.line[1] : strip.line.at(-2)!, offset: Math.abs(pair[0].o) };
      const group = ends.get(key);
      if (group) group.push(end);
      else ends.set(key, [end]);
    }
  }
  for (const group of ends.values()) {
    const [a, b] = group;
    if (group.length !== 2 || a.strip === b.strip || a.offset !== b.offset) continue;
    const p = a.head ? a.strip.line[0] : a.strip.line.at(-1)!;
    const [u, v] = [a.next, b.next].map((q) => [q[0] - p[0], q[1] - p[1]]);
    const span = Math.hypot(...u) * Math.hypot(...v);
    if (!span || u[0] * v[0] + u[1] * v[1] > -0.995 * span) continue;
    const [x, z] = offsetLine([a.next, p, b.next], 1)[1];
    for (const end of group) {
      const sign = (end === a) === end.head ? -1 : 1;
      const joints = joins.get(end.strip) ?? {};
      joints[end.head ? 'head' : 'tail'] = [(x - p[0]) * sign, (z - p[1]) * sign];
      joins.set(end.strip, joints);
    }
  }
  return joins;
}

export function paintedLines(strips: Strip[]) {
  const seams = yellowSeams(strips);
  const join = whiteSeams(strips);
  return (s: Strip) => {
    const yellow = yellowAxis(s.line, s.m);
    return (m: Strip['m'][number]) => {
      const axis = m.c && !m.d ? yellow : s.line;
      const off = m.o ? offsetLine(axis, m.o / 100) : axis;
      if (m.c && !m.d && m.o) {
        const joint = seams.get(s);
        const point = (p: Pt, n: Pt): Pt => [p[0] + (n[0] * m.o) / 100, p[1] + (n[1] * m.o) / 100];
        if (joint?.head) off[0] = point(axis[0], joint.head);
        if (joint?.tail) off[off.length - 1] = point(axis.at(-1)!, joint.tail);
      }
      const runs = m.d ? dashes(off, DASH_ON, DASH_OFF) : [off];
      return m.c ? runs : join(s, m, runs);
    };
  };
}
