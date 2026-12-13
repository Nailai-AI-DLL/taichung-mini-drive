import { describe, expect, it } from 'vitest';
import type { Pt } from '../../src/world/gen/geom';
import { clipPolyline } from '../../src/world/gen/geom';
import { dashes, offsetLine } from '../../src/world/gen/polyline';
import { whiteSeams } from '../../src/world/gen/white-seams';

const dash = { c: 0, d: 1, w: 10, o: 395 } as const;
const solid = { ...dash, d: 0 } as const;
const path = (line: Pt[]) => dashes(offsetLine(line, 3.95), 4, 6);

describe('白線銜接與匯流退讓', () => {
  it('柳川東路獨立白線與停止線接合，正反向皆保留五公分搭接，不改原線', () => {
    const m = { ...solid, o: 0 };
    const bar = {
      line: [
        [511, 3555.5],
        [505.5, 3550.9],
      ] as Pt[],
      m: [{ ...m, w: 40 }],
    };
    const line: Pt[] = [
      [508.2, 3553.2],
      [512.1, 3548],
      [515.7, 3543.1],
    ];
    for (const reversed of [false, true]) {
      const a = { line: reversed ? [...line].reverse() : line, m: [m] };
      const join = whiteSeams([a, bar]);
      const result = join(a, m, [a.line])[0];
      const [x, z] = result[reversed ? 2 : 0];
      expect((4.6 * (x - 511) - 5.5 * (z - 3555.5)) / Math.hypot(4.6, 5.5)).toBeCloseTo(0.15, 6);
      expect(result[1]).toEqual(line[1]);
      expect(a.line[reversed ? 2 : 0]).toEqual([508.2, 3553.2]);
      expect(join(bar, bar.m[0], [bar.line])[0]).toBe(bar.line);
      expect(join(a, { ...m, d: 1 }, [a.line])[0]).toBe(a.line);
      expect(whiteSeams([a])(a, m, [a.line])[0]).toBe(a.line);
    }
  });
  it('寧夏路的白線末端位於停止線內，按法向修剪，保留超出色帶及斜交的異常供查核', () => {
    const m = { ...solid, o: 0 };
    const bar = {
      line: [
        [240.4, 61.6],
        [235.7, 54.8],
      ] as Pt[],
      m: [{ ...m, w: 40 }],
    };
    const line: Pt[] = [
      [243.1, 54.7],
      [238.2, 58.6],
    ];
    const s = { line, m: [m] };
    const [x, z] = whiteSeams([bar, s])(s, m, [line])[0][1];
    expect((6.8 * (x - 240.4) - 4.7 * (z - 61.6)) / Math.hypot(4.7, 6.8)).toBeCloseTo(0.15, 6);
    const stop = {
      ...bar,
      line: [
        [-4, 0],
        [4, 0],
      ] as Pt[],
    };
    const through: Pt[][] = [
      [
        [0, 4],
        [0, -0.201],
      ],
      [
        [1, 1],
        [0, -0.15],
      ],
      [
        [0, 0.5],
        [0, -0.11],
      ],
    ];
    for (const path of through) {
      const a = { line: path, m: [m] };
      expect(whiteSeams([a, stop])(a, m, [path])[0]).toBe(path);
    }
  });

  it('文心二段兩節虛線共用接點，維持相位，兩種載入順序相同', () => {
    const a = {
      line: [
        [-1328.1, 796],
        [-1342.6, 821.3],
        [-1348.4, 837.9],
        [-1350.1, 856.6],
      ] as Pt[],
      m: [dash],
    };
    const b = {
      line: [
        [-1350.1, 856.6],
        [-1350.5, 878.8],
        [-1350.8, 908.3],
      ] as Pt[],
      m: [dash],
    };
    const x = path(a.line),
      y = path(b.line),
      before = structuredClone([x, y]);
    const join = whiteSeams([a, b]);
    const left = join(a, dash, x),
      right = join(b, dash, y);
    expect(left.at(-1)!.at(-1)).toEqual(right[0][0]);
    expect(left.at(-1)!.at(-1)).not.toEqual(x.at(-1)!.at(-1));
    expect(left.slice(0, -1)).toEqual(x.slice(0, -1));
    expect(right.slice(1)).toEqual(y.slice(1));
    expect(whiteSeams([b, a])(b, dash, y)).toEqual(right);
    expect([x, y]).toEqual(before);
  });

  it('環中東三段同向末段匯流只縮短穿越實線的那節虛線', () => {
    const m = { ...dash, o: 167 },
      n = { ...solid, o: -208 };
    const a = {
      line: [
        [5616.8, 1566.7],
        [5599.5, 1604.6],
        [5594.9, 1614.5],
        [5579.5, 1652.4],
        [5548.8, 1745.1],
        [5540, 1778.3],
        [5533.2, 1814.2],
      ] as Pt[],
      m: [m, n],
    };
    const b = {
      line: [
        [5550.8, 1772.4],
        [5533.2, 1814.2],
      ] as Pt[],
      m: [n],
    };
    const join = whiteSeams([a, b]);
    const runs = dashes(offsetLine(a.line, 1.67), 4, 6),
      fixed = join(a, m, runs);
    expect(fixed.filter((v, i) => v !== runs[i])).toEqual([fixed[24]]);
    expect(fixed[24][0]).toEqual(runs[24][0]);
    expect(fixed[24][1][1]).toBeLessThan(1796.3);
    const through = [offsetLine(b.line, -2.08)];
    expect(join(b, n, through)).toBe(through);
  });

  it('線段先對齊再跨格裁切，排除不同軸端、停止線與黃線', () => {
    const a = {
      line: [
        [-15, 0],
        [0, 0],
      ] as Pt[],
      m: [solid],
    };
    const b = {
      line: [
        [0, 0],
        [15, -1],
      ] as Pt[],
      m: [solid],
    };
    const runs = [offsetLine(a.line, 3.95)];
    const join = whiteSeams([a, b]);
    const left = join(a, solid, runs)[0],
      right = join(b, solid, [offsetLine(b.line, 3.95)])[0];
    expect(left.at(-1)).toEqual(right[0]);
    expect(clipPolyline(right, { minX: 0, maxX: 20, minZ: -10, maxZ: 10 })[0][0][0]).toBeCloseTo(0);
    expect(join(a, { ...solid, w: 40 }, runs)).toBe(runs);
    expect(join(a, { ...solid, c: 1 }, runs)).toBe(runs);
    expect(
      whiteSeams([
        a,
        {
          ...b,
          line: [
            [0.1, 0],
            [15, -1],
          ],
        },
      ])(a, solid, runs),
    ).toBe(runs);
  });
});
