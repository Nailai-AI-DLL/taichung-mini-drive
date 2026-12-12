import { expect, it } from 'vitest';
import { routePoints, signature, type RoutePlan } from '../../src/world/gen/entry-routes';
import type { ShopFront } from '../../src/world/gen/frontage';
import routes from '../../src/world/gen/arcade-routes.json';

const source: ShopFront = {
  id: 1,
  code: 1,
  roadId: 101,
  baseY: 0,
  a: [0, 0],
  b: [4, 0],
  normal: [0, -1],
  bays: 1,
  depth: 1.55,
  openEnd: true,
};
const target: ShopFront = { ...source, id: 2, a: [4, 0], b: [12, 0], bays: 2, openEnd: undefined, openStart: true };
const plan: RoutePlan = {
  source: signature(source),
  target: signature(target),
  sourceBay: 0,
  bay: 1,
  offset: 0,
  via: 'shared',
};

it('跨店入口保留兩側柱子，必須門面相同且雙側都已開通', () => {
  const path = routePoints(target, source, plan)!;
  expect(path[0]).toEqual([2, -1.5]);
  expect(path.at(-1)![0]).toBe(10);
  expect(path.at(-1)![1]).toBeCloseTo(1.2);
  expect(routePoints({ ...target, openStart: undefined }, source, plan)).toBeUndefined();
  expect(routePoints(target, { ...source, openEnd: undefined }, plan)).toBeUndefined();
  expect(routePoints(target, { ...source, b: [4.1, 0] }, plan)).toBeUndefined();
  expect(routePoints({ ...target, bays: 3 }, source, plan)).toBeUndefined();
});

it('同店繞行必須抵達指定開間，偏移不得把終點放到門框上', () => {
  const path = { ...plan, source: signature(target), via: 'sibling' as const };
  expect(routePoints(target, target, path)?.map((p) => p[0])).toEqual([6, 6, 10, 10]);
  expect(routePoints(target, target, { ...path, offset: 1.7 })).toBeUndefined();
  expect(routePoints(target, target, { ...path, bay: 2 })).toBeUndefined();
  expect(routePoints(target, target, { ...path, via: 'offset' })).toBeUndefined();
});

it('同店後牆橫移維持原進深終點，拒絕跨店、同開間及終點偏出有效開間', () => {
  const rear = { ...plan, source: signature(target), via: 'sibling' as const, rearOffset: -0.7 };
  const path = routePoints(target, target, rear)!;
  expect(path.map(([x]) => x)).toEqual([6, 6, 9.3]);
  expect(path[0][1]).toBe(-1.5);
  expect(path.slice(1).every(([,z]) => z === target.depth - 0.35)).toBe(true);
  expect(routePoints(target, source, { ...plan, rearOffset: 0 })).toBeUndefined();
  for (const patch of [{ sourceBay: 1 }, { rearOffset: Infinity }, { rearOffset: -1.46 }, { offset: 1.46 }])
    expect(routePoints(target, target, { ...rear, ...patch })).toBeUndefined();
});

it('全圖已驗證的替代路徑每個門面與開間最多一組，入口與終點均在有效開間內', () => {
  const seen = new Set<string>();
  function decode(key: string): ShopFront {
    const [id, roadId, x, z, bx, bz, depth, bays] = key.split('/').map(Number);
    const length = Math.hypot(bx - x, bz - z);
    return {
      id,
      roadId,
      code: 1,
      baseY: 0,
      a: [x / 1000, z / 1000],
      b: [bx / 1000, bz / 1000],
      normal: [(bz - z) / length, (x - bx) / length],
      openStart: true,
      openEnd: true,
      bays,
      depth,
    };
  }
  for (const r of routes as RoutePlan[]) {
    const key = r.target + '#' + r.bay;
    expect(seen.has(key)).toBe(false);
    seen.add(key);
    const to = decode(r.target),
      from = r.target === r.source ? to : decode(r.source);
    const points = routePoints(to, from, r, r.through?.map(decode));
    expect(points?.flat().every(Number.isFinite)).toBe(true);
  }
  expect(seen.size).toBeGreaterThan(0);
});

it('多跨路徑必須逐段開通，漏載、閉牆或高差過大都不給通路', () => {
  const middle: ShopFront = { ...source, id: 3, a: [4, 0], b: [8, 0], openStart: true };
  const to: ShopFront = { ...target, id: 4, a: [8, 0], b: [16, 0] };
  const chain = { ...plan, through: [signature(middle)], target: signature(to) };
  expect(routePoints(to, source, chain, [middle])?.map(([x]) => x)).toEqual([2, 2, 3.4, 4.6, 7.4, 8.6, 14, 14]);
  expect(routePoints(to, source, chain)).toBeUndefined();
  for (const patch of [{ openStart: undefined }, { openEnd: undefined }, { baseY: 0.16 }, { depth: 2 }])
    expect(routePoints(to, source, chain, [{ ...middle, ...patch }])).toBeUndefined();
});

it('前方轉入路線起點在外側 1.5 m，終點保留相同的柱後淨深和門框餘裕', () => {
  const path: RoutePlan = {
    ...plan,
    source: signature(target),
    via: 'sidewalk',
    sourceBay: 1,
    approach: [
      [-2, -1.5],
      [-1, -0.5],
      [0.2, 1.2],
    ],
  };
  expect(routePoints(target, target, path)).toEqual([
    [8, -1.5],
    [9, -0.5],
    [10.2, 1.2],
  ]);
  expect(routePoints(target, source, path)).toBeUndefined();
  expect(
    routePoints(target, target, {
      ...path,
      approach: [
        [-2, -1],
        [0, 1.2],
      ],
    }),
  ).toBeUndefined();
  expect(
    routePoints(target, target, {
      ...path,
      approach: [
        [-2, -1.5],
        [0, 0.8],
      ],
    }),
  ).toBeUndefined();
  expect(
    routePoints(target, target, {
      ...path,
      approach: [
        [-2, -1.5],
        [1.5, 1.2],
      ],
    }),
  ).toBeUndefined();
});
