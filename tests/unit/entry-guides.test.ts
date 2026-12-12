import { expect, it } from 'vitest';
import { addEntryGuides } from '../../src/world/gen/entry-guides';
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
