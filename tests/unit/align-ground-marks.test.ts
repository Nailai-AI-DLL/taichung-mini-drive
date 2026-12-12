import { describe, expect, it } from 'vitest';
import type { WorldJson, WorldRoad, WorldStreet } from '../../src/map/types';
import { alignGroundMarks } from '../../tools/map-build/lib/align-ground-marks';

type Strip = WorldStreet['strips'][number];
const road = (id: number, pts: number[], attrs: Partial<WorldRoad> = {}): WorldRoad => ({
  osmId: id, name: '測試路', nameEn: '', highway: 'trunk', width: 10, widthFrom: 'default',
  sidewalk: 0, oneway: true, pts, ...attrs,
});
function align(strips: Strip[], roads: WorldRoad[] = []) {
  const world = {
    roads, meta: { bounds: [-100, -100, 100, 100], stats: {} }, street: { strips, medians: [] },
  } as unknown as WorldJson;
  alignGroundMarks(world);
  expect(world.meta.stats.streetStrips).toBe(world.street!.strips.length);
  const once = JSON.stringify(world);
  alignGroundMarks(world);
  expect(JSON.stringify(world)).toBe(once);
  return world.street!.strips;
}

describe('建圖後核對平面標線', () => {
  it('道路加密後的路側邊線沿同一條軸，局部裁切、逆向、控制點不同與高架道路不受影響', () => {
    const pts = [0, 0, 100, 10, 200, 0];
    const full = road(1, [0, 0, 50, 3, 100, 10, 150, 3, 200, 0]);
    const edge = (p: number[]): Strip => ({ pts: p.slice(), m: [{ c: 0, d: 0, w: 15, o: 450 }] });
    const partial = edge([0, 0, 100, 10]), reverse = edge([200, 0, 100, 10, 0, 0]), different = edge([0, 0, 100, 9, 200, 0]);
    const strips = align([edge(pts), partial, reverse, different], [full]);
    expect(strips.map((s) => s.pts)).toEqual([full.pts, [0, 0, 100, 10], [200, 0, 100, 10, 0, 0], [0, 0, 100, 9, 200, 0]]);
    expect(align([edge(pts)], [{ ...full, elev: [0, 50, 50, 50, 0] }])[0].pts).toEqual(pts);
  });

  const double = (pts: number[]): Strip => ({
    pts, m: [{ c: 1, d: 0, w: 10, o: 10 }, { c: 1, d: 0, w: 10, o: -10 }, { c: 0, d: 1, w: 10, o: 330 }],
  });
  it('同斷面連續彎道共用斜接點，保留原始頭尾與車道配置', () => {
    const strips = align([double([0, 0, 200, 0]), double([200, 0, 400, 70])]);
    expect(strips).toHaveLength(1);
    expect(strips[0].m).toHaveLength(3);
    expect(strips[0].pts.slice(0, 2)).toEqual([0, 0]);
    expect(strips[0].pts.slice(-2)).toEqual([400, 70]);
    expect(strips[0].pts.length).toBeGreaterThan(6);
  });
  it('岔路、斷面改變或折向接近直角時不合併', () => {
    const a = double([0, 0, 100, 0]), b = double([100, 0, 200, 0]), c = double([100, 0, 100, 100]);
    expect(align([a, b, c])).toHaveLength(3);
    expect(align([a, c])).toHaveLength(2);
    b.m[2].o = 320;
    expect(align([a, b])).toHaveLength(2);
  });
  it('只捨棄圖邊完全離開道路的停止線，保留部分覆蓋與圖內標線', () => {
    const stop = (z: number, x = 1000): Strip => ({ pts: [x, z, x - 20, z], m: [{ c: 0, d: 0, w: 40, o: 0 }] });
    const result = align([stop(50), stop(0), stop(50, 500)], [road(1, [940, -100, 940, 0])]);
    expect(result).toEqual([stop(0), stop(50, 500)]);
  });
  it('橫穿同名對向橋面的短黃虛線退讓，只有單側橋面或不同橋名時保留', () => {
    const a = road(1, [-200, 60, 200, 60], { name: '測試橋' });
    const b = road(2, [200, -60, -200, -60], { name: '測試橋' });
    const dash: Strip = { pts: [0, 90, 0, -90], m: [{ c: 1, d: 1, w: 10, o: 0 }] };
    expect(align([dash], [a, b])).toHaveLength(0);
    expect(align([dash], [a])).toHaveLength(1);
    expect(align([dash], [a, { ...b, name: '其他橋' }])).toHaveLength(1);
  });
});
