import { expect, it } from 'vitest';
import { addEntryGuides, loadEntryRoutes } from '../../src/world/gen/entry-guides';
import { signature, type RoutePlan } from '../../src/world/gen/entry-routes';
import routes from '../../src/world/gen/arcade-routes.json';
import { type ShopFront } from '../../src/world/gen/frontage';
import { type ChunkSrc } from '../../src/world/chunks';
import { MeshBuilder } from '../../src/world/gen/mesh';

function setup() {
  const c: Pick<ChunkSrc, 'rect' | 'buildings' | 'furniture'> = {
    rect: { minX: -10, minZ: -10, maxX: 10, maxZ: 10 },
    buildings: [],
    furniture: {
      trees: [],
      treeKinds: [],
      lights: [{ p: [2, -0.4], a: 0 }],
      signals: [],
      scooters: [],
      signs: [],
      busStops: [],
    },
  };
  const shop: ShopFront = { id: 12, code: 1, a: [0, 0], b: [8, 0], normal: [0, -1], depth: 1.55, baseY: 0, bays: 2 };
  return { m: new MeshBuilder(), c, shop };
}
it('燈柱保留原位，入口避開障礙與實柱，其他開間不動', () => {
  const { m, c, shop } = setup();
  const original = structuredClone(c);
  addEntryGuides(m, c, [shop], 0.02);
  expect(c).toEqual(original);
  expect(m.idx).toHaveLength(6);
  expect(Math.abs(shop.entryOffsets![0])).toBeGreaterThan(0.4);
  expect(shop.entryOffsets![1]).toBe(0);
  expect(m.pos.filter((_, i) => i % 3 === 2).every((z) => z > 0 && z < shop.depth)).toBe(true);
});
it('左右皆受阻或超出區塊就保留原狀', () => {
  const { m, c, shop } = setup();
  c.buildings.push({
    id: 11,
    t: 0,
    h: 9,
    s: false,
    rings: [
      [
        [0, -1],
        [4, -1],
        [4, -0.4],
        [0, -0.4],
      ],
    ],
  });
  addEntryGuides(m, c, [shop], 0.02);
  expect(shop.entryOffsets).toBeUndefined();
  c.buildings = [];
  c.rect.minZ = 0;
  addEntryGuides(m, c, [shop], 0.02);
  expect(m.idx).toHaveLength(0);
});

it('同店橫移導引從簷下開始，轉入另一開間後仍在後牆前', () => {
  const { m, c, shop } = setup();
  c.furniture.lights = [];
  shop.depth = 1.05;
  const key = signature(shop);
  try {
    loadEntryRoutes([{ target: key, source: key, via: 'sibling', bay: 0, sourceBay: 1, offset: 0, rearOffset: 0 }]);
    addEntryGuides(m, c, [shop], 0.02);
    expect(shop.entryRoutes?.[0].points.map(([x]) => x)).toEqual([6, 6, 2]);
    const depths = m.pos.filter((_, i) => i % 3 === 2);
    expect(Math.min(...depths)).toBeCloseTo(0.04);
    expect(Math.max(...depths)).toBeLessThan(shop.depth);
    expect(Math.min(...m.pos.filter((_, i) => i % 3 === 0))).toBeLessThan(3);
  } finally {
    loadEntryRoutes(routes as RoutePlan[]);
  }
});

it('候選表只鋪簷下導引磚，門面幾何變化或撤除候選時即失效', () => {
  const { m, c, shop } = setup();
  c.furniture.lights = [];
  const key = signature(shop);
  try {
    loadEntryRoutes([
      {
        source: key,
        sourceBay: 1,
        target: key,
        bay: 1,
        via: 'sidewalk',
        offset: 0,
        approach: [
          [-3.2, -1.5],
          [-3.2, 0.65],
          [0, 1.2],
        ],
      },
    ]);
    addEntryGuides(m, c, [shop], 0.02);
    expect(shop.entryRoutes?.[1].points[0][1]).toBe(-1.5);
    expect(m.idx.length).toBeGreaterThan(0);
    expect(m.pos.filter((_, i) => i % 3 === 2).every((z) => z > 0 && z < shop.depth)).toBe(true);
    const stale = { ...shop, depth: 1.75, entryRoutes: undefined };
    addEntryGuides(m, c, [stale], 0.02);
    expect(stale.entryRoutes).toBeUndefined();
    loadEntryRoutes([]);
    const clean = { ...shop, entryRoutes: undefined };
    addEntryGuides(m, c, [clean], 0.02);
    expect(clean.entryRoutes).toBeUndefined();
  } finally {
    loadEntryRoutes(routes as RoutePlan[]);
  }
});
