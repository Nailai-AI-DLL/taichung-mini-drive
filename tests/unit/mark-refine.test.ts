import { describe, expect, it } from 'vitest';
import type { WorldJson, WorldStreet } from '../../src/map/types';
import { refineMarkings } from '../../tools/map-build/lib/mark-refine';

type Strip = WorldStreet['strips'][number];
const white = { c: 0, d: 0, w: 10, o: 0 } as const;
const stop = { ...white, w: 40 };
const dash = { ...white, d: 1 } as const;
function refine(strips: Strip[], extras: Partial<WorldStreet> = {}) {
  const json = {
    meta: { stats: {} }, street: { strips, medians: [], crosswalks: [], ...extras },
  } as unknown as WorldJson;
  refineMarkings(json);
  expect(json.meta.stats.streetStrips).toBe(json.street!.strips.length);
  const first = JSON.stringify(json);
  refineMarkings(json);
  expect(JSON.stringify(json)).toBe(first);
  return json.street!.strips;
}

describe('量化後的平面標線修整', () => {
  it('停止線只截相交虛線的實塗週期，其他線與下游相位不變', () => {
    const result = refine([
      { pts: [0, 0, 350, 0], m: [dash, { ...white, o: 300 }] },
      { pts: [120, -20, 120, 20], m: [stop] },
      { pts: [260, -20, 260, 20], m: [stop] },
    ]);
    expect(result.filter((s) => s.m[0].d).map((s) => s.pts)).toEqual([[0, 0, 100, 0], [200, 0, 350, 0]]);
    expect(result[0].m).toEqual([{ ...white, o: 300 }]);
    expect(result.filter((s) => s.m[0].w === 40)).toHaveLength(2);
  });

  it('保留一般垂直交叉、淺接端點與未相交的停止線', () => {
    const original = [
      { pts: [0, 0, 350, 0], m: [white] }, { pts: [100, -50, 100, 50], m: [white] },
      { pts: [349, -40, 349, 40], m: [stop] },
    ];
    expect(refine(structuredClone(original))).toEqual(original);
  });

  it('虛線首尾淺交停止線，只縮短第一與最後一節，下一節保留原相位', () => {
    const result = refine([
      { pts: [0, 0, 232, 0], m: [dash] },
      { pts: [2, -20, 2, 20], m: [stop] },
      { pts: [231, -20, 231, 20], m: [stop] },
    ]);
    expect(result.filter(s => s.m[0].d).map(s => s.pts)).toEqual([[6,0,40,0],[100,0,227,0]]);
    expect(result.filter(s => s.m[0].w === 40)).toHaveLength(2);
  });

  it('東平路換段內側白線在交點銜接，外側與黃線保持原位', () => {
    const lines = () => [{ ...white, o: 330 }, { ...white, o: -330 }, { ...dash, c: 1 as const }];
    const out = refine([
      { pts: [77018,36289,76702,35968], m: lines() },
      { pts: [76702,35968,76644,35897], m: lines() },
    ]);
    expect(out).toHaveLength(4);
    expect(out[2].pts.slice(-2)).toEqual(out[3].pts.slice(0,2));
    expect(out[0].m).toHaveLength(2);
    expect(out[1].m).toEqual(out[0].m);
  });

  it('配對單行道的獨立雙黃線在停止線前同步收尾，保留路中段和兩條停止線', () => {
    const m = [{ ...white, c: 1 as const, o: 10 }, { ...white, c: 1 as const, o: -10 }];
    const result = refine([
      { pts: [0, 0, 205, 0], m },
      { pts: [2, -20, 2, 20], m: [stop] },
      { pts: [203, -20, 203, 20], m: [stop] },
    ]);
    expect(result).toHaveLength(3);
    expect(result[2]).toEqual({pts: [6,0,199,0], m});
  });

  it('近乎平行且交疊的兩段停止線合併至最外端', () => {
    const result = refine([{ pts: [0, 0, 65, 0], m: [stop] }, { pts: [35, -2, 100, 7], m: [stop] }]);
    expect(result).toEqual([{ pts: [0, 0, 100, 7], m: [stop] }]);
  });

  it('白線端點避開綠帶，短黃虛線避開枕木且保留其餘實塗區', () => {
    const result = refine([
      { pts: [0, 0, 200, 0], m: [white] }, { pts: [0, 100, 45, 100], m: [{ ...dash, c: 1 }] },
    ], {
      medians: [{ pts: [-10, 0, 30, 0], ws: [20, 20] }],
      crosswalks: [{ p: [-15, 100], h: 3, v: 1571, u: 0 }],
    });
    expect(result[0].pts[0]).toBeGreaterThan(30);
    expect(result[1].pts[0]).toBeGreaterThan(5);
    expect(result[1].pts[2]).toBe(40);
    expect(result[1].m[0]).toMatchObject({ c: 1, d: 1 });
  });

  it('崇德十九路偏折處固定兩頭、雙黃與兩側車道偏移', () => {
    const pts = [6517, -35708, 6599, -35661, 6622, -35650, 6647, -35641, 6672, -35635, 6716, -35628];
    const m: Strip['m'] = [{ ...dash, o: 285 }, { ...dash, o: -285 }, { ...white, c: 1, o: 10 }, { ...white, c: 1, o: -10 }];
    const [out] = refine([{ pts, m }]);
    expect(out.pts).not.toEqual(pts);
    expect(out.pts.slice(0, 2)).toEqual(pts.slice(0, 2));
    expect(out.pts.slice(-2)).toEqual(pts.slice(-2));
    expect(out.m).toEqual(m);
  });
});
