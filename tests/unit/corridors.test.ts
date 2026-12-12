import { expect, it } from 'vitest';
import { fitSection, splitDirectionalLanes } from '../../tools/map-build/lib/corridors';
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
