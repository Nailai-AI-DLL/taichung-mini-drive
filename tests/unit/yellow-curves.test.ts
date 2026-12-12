import { expect, it } from 'vitest';
import { yellowAxis } from '../../src/world/gen/yellow-curves';
import { paintedLines } from '../../src/world/gen/painted-lines';
import type { Pt } from '../../src/world/gen/geom';
import { cumLength, pointAt, dashes, offsetLine } from '../../src/world/gen/polyline';
import { DASH_OFF, DASH_ON } from '../../src/config/street';

const yellow = [-10, 10].map((o) => ({ c: 1 as const, d: 0 as const, w: 10, o }));
const dash = { c: 0 as const, d: 1 as const, w: 10, o: 320 };

it('成對先平滑中軸再等距偏移，保留兩端與同軸白線相位', () => {
  const line: Pt[] = [
    [-10, 0],
    [0, 0],
    [10, 1],
  ];
  const copy = structuredClone(line);
  const curve = yellowAxis(line, yellow);
  expect(curve[0]).toEqual(line[0]);
  expect(curve.at(-1)).toEqual(line.at(-1));
  const cum = cumLength(curve);
  for (let s = 1; s < cum.at(-1)! - 1; s += 0.1) {
    const [x, z] = pointAt(curve, cum, s).p;
    const [ax, az] = pointAt(curve, cum, s - 1).p;
    const [bx, bz] = pointAt(curve, cum, s + 1).p;
    expect(Math.abs((x - ax) * (bz - az) - (z - az) * (bx - ax)) / Math.hypot(bx - ax, bz - az)).toBeLessThan(0.02);
  }
  const strip = { line, m: [...yellow, dash] };
  const stroke = paintedLines([strip])(strip);
  const [a, b] = yellow.map((m) => stroke(m)[0]);
  expect(stroke(dash)).toEqual(dashes(offsetLine(line, 3.2), DASH_ON, DASH_OFF));
  curve.forEach(([x, z], i) => {
    expect((a[i][0] + b[i][0]) / 2).toBeCloseTo(x, 8);
    expect((a[i][1] + b[i][1]) / 2).toBeCloseTo(z, 8);
    expect(Math.hypot(a[i][0] - b[i][0], a[i][1] - b[i][1])).toBeCloseTo(0.2, 3);
  });
  expect(line).toEqual(copy);
});
it('不平移直線、孤線、銳角或退化線段', () => {
  const small: Pt[] = [
    [0, 0],
    [4, 0],
    [10, 0.01],
  ];
  const corner: Pt[] = [
    [0, 0],
    [10, 0],
    [10, 10],
  ];
  const repeated: Pt[] = [
    [0, 0],
    [0, 0],
    [1, 1],
  ];
  const kink: Pt[] = [
    [0, 0],
    [5, 0],
    [10, 0.5],
  ];
  for (const path of [small, corner, repeated]) expect(yellowAxis(path, yellow)).toBe(path);
  expect(yellowAxis(kink, [yellow[0]])).toBe(kink);
  expect(yellowAxis(kink, [dash])).toBe(kink);
});
