// 完整折線上先處理曲率、偏移與虛線相位，最後由格子做裁切或按中點認領。
import type { WorldStreet } from '../../map/types';
import { DASH_OFF, DASH_ON } from '../../config/street';
import type { Pt } from './geom';
import { dashes, offsetLine } from './polyline';
import { yellowAxis } from './yellow-curves';
import { whiteSeams } from './white-seams';

type Strip = { line: Pt[]; m: WorldStreet['strips'][number]['m'] };
export function paintedLines(strips: Strip[]) {
  const join = whiteSeams(strips);
  return (s: Strip) => {
    const yellow = yellowAxis(s.line, s.m);
    return (m: Strip['m'][number]) => {
      const axis = m.c && !m.d ? yellow : s.line;
      const off = m.o ? offsetLine(axis, m.o / 100) : axis;
      const runs = m.d ? dashes(off, DASH_ON, DASH_OFF) : [off];
      return m.c ? runs : join(s, m, runs);
    };
  };
}
