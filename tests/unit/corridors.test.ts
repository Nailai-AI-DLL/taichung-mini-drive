import { expect, it } from 'vitest';
import { fitLocalCarriageway, fitSection, splitDirectionalLanes } from '../../tools/map-build/lib/corridors';
import { generateStreet, type StreetWay } from '../../tools/map-build/lib/street';
import { isInterchangeRampEnabled, isInterchangeRampWay } from '../../src/map/elevated';

it('同名道路各幅用自己的外緣，保留中心線及車道的最低可用寬度', () => {
  const road = { width: 16, sidewalk: 4, lanes: 3 };
  expect(fitSection(road, 8.5, 10)).toEqual({ width: 14, sidewalk: 1.5 });
  expect(fitSection(road, 12, 10)).toEqual({ width: 16, sidewalk: 4 });
  expect(fitSection(road, 2, 2).width).toBeGreaterThanOrEqual(3 * 2.8 + 0.4);
  expect(fitSection(road, 20, 10).sidewalk).toBe(6);
});

it('市區轉向道與快速道路交流道分開管理', () => {
  for (const type of ['primary_link', 'secondary_link', 'tertiary_link']) {
    expect(isInterchangeRampWay(type)).toBe(false);
    expect(isInterchangeRampEnabled(type)).toBe(true);
  }
  expect(isInterchangeRampEnabled('trunk_link', '太原交流道')).toBe(true);
  expect(isInterchangeRampEnabled('motorway_link', '')).toBe(false);
  expect(isInterchangeRampEnabled('trunk', '太平交流道')).toBe(false);
});

it('快慢兩幅按寬分配且維持每向車道總數', () => {
  expect(splitDirectionalLanes(5, 26, 13.7)).toEqual([3, 2]);
  expect(splitDirectionalLanes(5, 17.56, 4.26)).toEqual([4, 1]);
  expect(splitDirectionalLanes(3, 18, 3)).toEqual([2, 1]);
});

it('寬幅住宅道路依可用外緣及車道數校正，退縮不足時不擴寬', () => {
  const r = { width: 4.5, sidewalk: 2.5, lanes: 2 };
  expect(fitLocalCarriageway(r, 9, 10)).toEqual({ width: 7.2, sidewalk: 5.4 });
  expect(fitLocalCarriageway(r, 3, 4).width).toBe(4.5);
  expect(fitLocalCarriageway({ ...r, width: 21 }, 6, 12)).toEqual({width: 12.6, sidewalk: 1});
  expect(fitLocalCarriageway({ ...r, width: 21 }, 10, 12)).toEqual({width: 17, sidewalk: 1.5});
});

it('同向快慢分隔帶須有斷面證據與足夠淨寬，保留穿越道路', () => {
  const way = (id: number, z: number): StreetWay => ({
    id, name: '測試大道', oneway: true, line: [[0, z], [100, z]],
    nodes: [id*2, id*2+1], width: 8, sidewalk: 2, highway: 'primary',
  });
  const fast = way(1, 0), slow = way(2, 10);
  expect(generateStreet([fast, slow], []).medians).toHaveLength(0);
  fast.innerCarriageway = true;
  expect(generateStreet([fast, way(2, 8.7)], []).medians).toHaveLength(0);
  expect(generateStreet([fast, way(2, 16)], []).medians).toHaveLength(0);
  const bands = generateStreet([fast, slow], []).medians;
  expect(bands).toHaveLength(1);
  expect(bands[0].ws[0]).toBeCloseTo(1.7);
  expect(bands[0].pts.every(([,z]) => z === 5)).toBe(true);
  const crossing = { ...way(3, 12), name: '支路', line: [[50, -10], [50, 30]] as StreetWay['line'] };
  const interrupted = generateStreet([fast, slow, crossing], []).medians;
  expect(interrupted).toHaveLength(2);
  expect(interrupted.every(s => s.pts.every(([x]) => Math.abs(x-50)>=4))).toBe(true);
});
