import { it, expect } from 'vitest';
import type { Pt } from '../../src/world/gen/geom';
import { paintedLines } from '../../src/world/gen/painted-lines';

const mark = { c: 0, d: 0, w: 10, o: -375 } as const;
const stop = { c: 0, d: 0, w: 40, o: 0 } as const;
it('大墩路停止線與分隔線保留搭接但不越過中線，順序和方向不影響終點', () => {
  const line: Pt[] = [
    [-835, 804.4],
    [-837.6, 809.7],
    [-840.1, 815.7],
  ];
  const bar = {
    line: [
      [-840.2, 815.9],
      [-846.7, 812.7],
    ] as Pt[],
    m: [stop],
  };
  const s = { line, m: [mark] };
  const run = paintedLines([s, bar])(s)(mark)[0];
  const t = { line: [...line].reverse(), m: [{ ...mark, o: 375 }] };
  const rev = paintedLines([bar, t])(t)(t.m[0])[0];
  expect(rev[0][0]).toBeCloseTo(run.at(-1)![0], 6);
  expect(rev[0][1]).toBeCloseTo(run.at(-1)![1], 6);
  const [x, z] = rev[0];
  expect(Math.abs((x + 840.2) * 3.2 - (z - 815.9) * 6.5) / Math.hypot(3.2, 6.5)).toBeCloseTo(0.15, 5);
  expect(paintedLines([s, bar])(bar)(stop)).toEqual([bar.line]);
});
it('分隔線內段、短段及虛線維持原樣', () => {
  for (const [len, x, d] of [
    [10, 7, 0],
    [0.54, 0.53, 0],
    [10, 9.98, 1],
  ] as const) {
    const s = {
      line: [
        [0, 0],
        [len, 0],
      ] as Pt[],
      m: [{ ...mark, d }],
    };
    const bar = {
      line: [
        [x, -5],
        [x, 5],
      ] as Pt[],
      m: [stop],
    };
    expect(paintedLines([bar, s])(s)(s.m[0])).toEqual(paintedLines([s])(s)(s.m[0]));
  }
});
