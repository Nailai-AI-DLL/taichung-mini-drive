import { describe, expect, it } from 'vitest';
import type { WorldJson, WorldRoad, WorldStreet } from '../../src/map/types';
import { alignGroundMarks } from '../../tools/map-build/lib/align-ground-marks';

type Strip = WorldStreet['strips'][number];
const road = (osmId: number, pts: number[], name = '測試路', highway = 'trunk'): WorldRoad =>
  ({ osmId, name, highway, nameEn: '', oneway: true, width: 10, sidewalk: 0, widthFrom: 'default', pts });
const pair = (pts: number[]): Strip => ({ pts, m: [{ c: 1, d: 0, w: 10, o: 10 }, { c: 1, d: 0, w: 10, o: -10 }] });
const white = (pts: number[], w = 10): Strip => ({ pts, m: [{ c: 0, d: 0, w, o: 0 }] });
function run(strips: Strip[], roads: WorldRoad[], extra: Partial<WorldStreet> = {}) {
  const world = {
    roads, meta: { bounds: [-100, -100, 100, 100], stats: {} },
    street: { strips, crosswalks: [], medians: [], ...extra },
  } as unknown as WorldJson;
  alignGroundMarks(world);
  const once = JSON.stringify(world);
  alignGroundMarks(world);
  expect(JSON.stringify(world)).toBe(once);
  return world.street!.strips;
}

describe('分幅道路的短斷口', () => {
  const through = road(1, [-300, 0, 300, 0]);
  const parts = () => [pair([0, 0, -200, 0]), pair([9, 0, 200, 0])];

  it('兩側標線反向編碼也能銜接，雙向段的車道線不移位', () => {
    const [a, b] = parts();
    b.m.push({ c: 0, d: 1, w: 10, o: 300 });
    const both = run([a, b], [through]);
    expect(both.find((s) => !s.m[0].c)?.pts).toEqual([9, 0, 200, 0]);
    expect(both.find((s) => s.m[0].c)?.pts).toEqual([-200, 0, 9, 0, 200, 0]);
    expect(run(parts(), [through])).toHaveLength(1);
  });

  it('保留穿越道、停止線、分隔島與橫向巷道的空間', () => {
    expect(run(parts(), [through, road(2, [5, -40, 5, 40], '測試巷', 'service')])).toHaveLength(2);
    expect(run([...parts(), white([5, -20, 5, 20], 40)], [through])).toHaveLength(3);
    expect(run(parts(), [through], { crosswalks: [{ p: [0, 0], u: 0, v: 1570, h: 40 }] })).toHaveLength(2);
    expect(run(parts(), [through], { medians: [{ pts: [0, 0, 10, 0], ws: [10, 10] }] })).toHaveLength(2);
  });
});

describe('上下層投影的白線', () => {
  const axis = [-300, 0, 300, 0], cross = [0, -300, 0, 300];
  it('地下道只在橫向交錯處退讓，保留地表停止線，兩側虛線延續原來的週期', () => {
    const lower = white(axis);
    lower.m.push({ c: 0, d: 1, w: 10, o: 200 });
    const stop = white(cross, 40);
    const resolved = run([lower, stop], [road(1, axis, '測試地下道')]);
    expect(resolved).toContain(stop);
    const near = resolved.filter((s) => s !== stop);
    expect(near.every((s) => s.pts[0] > 0 || s.pts.at(-2)! < 0)).toBe(true);
    expect(near.some((s) => s.m[0].d && s.pts[0] === 100)).toBe(true);
  });

  it('不切一般平面路口、未確認雙向的橋與低角度匯流', () => {
    expect(run([white(axis), white(cross)], [road(1, axis)])).toHaveLength(2);
    expect(run([white(axis), white(cross)], [road(1, axis, '測試橋')])).toHaveLength(2);
    expect(run([white(axis), white([-100, -10, 100, 10])], [road(1, axis, '測試地下道')])).toHaveLength(2);
  });

  it('有同名反向橋面時只裁下層白線，黃線保持原樣', () => {
    const roads = [road(1, axis, '測試橋'), road(2, [300, 120, -300, 120], '測試橋')];
    const upper = white(axis), lower = white(cross);
    const result = run([upper, lower], roads);
    expect(result).toHaveLength(3);
    expect(result).toContain(upper);
    expect(result).not.toContain(lower);
    expect(run([upper, pair(cross)], roads)).toHaveLength(2);
  });
});
