import { existsSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeWorld, buildChunk } from '../../src/world/chunks';
import { signedArea } from '../../src/world/gen/geom';
import { splitWorldIntoTiles } from '../../src/map/tiles';
import { buildBoulevardVerges } from '../../tools/map-build/lib/boulevard-verges';
import { readMapJson } from '../helpers/load-map';

it('外側步道依格裁切，單留骨架仍可還原，不改變柏油', () => {
  const w = readMapJson('m0');
  const x = w.meta.chunkSize;
  Object.assign(w, {
    roads: [],
    buildings: [],
    landmarks: [],
    waterways: [],
    areas: [],
    street: undefined,
    furniture: undefined,
  });
  w.verges = [{ green: true, ring: [x - 20, 40, x + 20, 40, x + 20, 60, x - 20, 60].map((n) => 10 * n) }];
  const cells = [...decodeWorld(splitWorldIntoTiles(w).index).chunks.values()].filter((c) => c.verges);
  expect(cells).toHaveLength(2);
  for (const c of cells) {
    expect(Math.abs(signedArea(c.verges![0].ring))).toBeCloseTo(400);
    const m = buildChunk(c, false);
    expect(m.roadSurface!.index).toHaveLength(0);
    expect(m.ground.index.length).toBeGreaterThan(0);
  }
});

const gov = 'data/gov/roads';
it.runIf(existsSync(gov + '/shp/surface/114期末_R0003_1106.shp'))(
  '敦化兩段有配對的市府邊界才加外帶，不動車道，也不侵入新增建物',
  () => {
    const world = readMapJson('range-a', 'index.json');
    const roads = JSON.stringify(world.roads);
    const rings = buildBoulevardVerges(world, gov, world.meta.origin);
    expect(rings.length).toBeGreaterThan(80);
    expect(rings.filter((r) => r.green)).toHaveLength(rings.length / 2);
    expect(JSON.stringify(world.roads)).toBe(roads);
    world.buildings.push({ id: 1, t: 1, h: 30, rings: [[10130, -25086, 10140, -25086, 10140, -25096]] });
    expect(buildBoulevardVerges(world, gov, world.meta.origin)).toEqual([]);
  },
);
