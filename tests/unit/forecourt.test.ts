import { expect, it } from 'vitest';
import { KIND } from '../../src/config/buildings';
import { planBuildings } from '../../src/world/chunks';
import { FrontageIndex } from '../../src/world/gen/frontage';
import { addForecourts, EDGE_PAVERS, HOME_PAVERS, SHOP_PAVERS } from '../../src/world/gen/forecourt';
import { MeshBuilder } from '../../src/world/gen/mesh';
import type { Pt } from '../../src/world/gen/geom';

const street = {
  pts: [
    [-30, 0],
    [40, 0],
  ] as Pt[],
  width: 10,
  sidewalk: 2,
};
const bounds = { minX: -20, maxX: 20, minZ: -20, maxZ: 20 };
const box = (x: number, z: number, w: number, d: number): Pt[] => [
  [x, z],
  [x + w, z],
  [x + w, z + d],
  [x, z + d],
];
const house = { id: 123, h: 10, t: KIND.House, s: true, rings: [box(0, 9, 10, 9)], sharp: [true, true, true, true] };

it('店前鋪面沿柱距分格，兩端銜接實際步道，保留牆與原柱位', () => {
  for (const pts of [street.pts, [...street.pts].reverse()]) {
    const index = new FrontageIndex([{ ...street, pts }], [house]);
    planBuildings([house], index);
    const m = new MeshBuilder();
    const [f] = index.forecourts;
    expect(f.left[1]).toBe(7);
    expect(f.right[1]).toBe(7);
    expect(f.a[1]).toBe(9);
    expect(f.bays).toBe(index.shopfronts[0].bays);
    addForecourts(m, index.forecourts, bounds, 0.01);
    expect(m.idx.length).toBe(f.bays * 12);
    expect(m.col.slice(12, 15)).toEqual(EDGE_PAVERS);
    expect(m.col.slice(0, 3)).toEqual(SHOP_PAVERS);
    const outside = new MeshBuilder();
    addForecourts(outside, index.forecourts, { ...bounds, maxX: 5 }, 0.01);
    expect(outside.idx.length).toBe(0);
  }
});

it('透天只鋪 1.5 m 玄關，保留前院與非店家身分', () => {
  const home = { ...house, s: false };
  const index = new FrontageIndex([street], [home]);
  planBuildings([home], index);
  expect(index.shopfronts).toHaveLength(0);
  const [f] = index.forecourts;
  expect(f.b[0] - f.a[0]).toBeCloseTo(1.5);
  const m = new MeshBuilder();
  addForecourts(m, index.forecourts, bounds, 0.01);
  expect(m.col.slice(0, 3)).toEqual(HOME_PAVERS);
});

it('窄巷、單向分幅、短路盡頭和鄰棟阻擋不補鋪面', () => {
  for (const r of [
    { ...street, sidewalk: 0 },
    { ...street, oneway: true },
    {
      ...street,
      pts: [
        [-20, 0],
        [8, 0],
      ] as Pt[],
    },
  ]) {
    const index = new FrontageIndex([r], [house]);
    planBuildings([house], index);
    expect(index.forecourts).toHaveLength(0);
  }
  const index = new FrontageIndex([street], [house, { rings: [box(1, 7.1, 1, 1)] }]);
  planBuildings([house], index);
  expect(index.shopfronts).toHaveLength(1);
  expect(index.forecourts).toHaveLength(0);
});
