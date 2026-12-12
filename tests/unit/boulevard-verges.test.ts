import { existsSync } from 'node:fs';
import { expect, it } from 'vitest';
import { decodeWorld, buildChunk } from '../../src/world/chunks';
import { signedArea } from '../../src/world/gen/geom';
import { splitWorldIntoTiles } from '../../src/map/tiles';
import { buildBoulevardVerges } from '../../tools/map-build/lib/boulevard-verges';
import { fitTaiyuanVerge } from '../../tools/map-build/lib/taiyuan-verge';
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
    const all = buildBoulevardVerges(world, gov, world.meta.origin);
    const rings = all.filter(r => r.ring[0] < 20000);
    expect(rings.length).toBeGreaterThan(80);
    expect(rings.filter((r) => r.green)).toHaveLength(rings.length / 2);
    expect(JSON.stringify(world.roads)).toBe(roads);
    world.buildings.push({ id: 1, t: 1, h: 30, rings: [[10130, -25086, 10140, -25086, 10140, -25096]] });
    expect(buildBoulevardVerges(world, gov, world.meta.origin)).toEqual(all.filter(r => r.ring[0] >= 20000));
  },
);

const len = Math.hypot(216.4, 60.5), u = 216.4 / len, v = 60.5 / len;
const point = (s: number, t: number) => [Math.round(66025 + 10 * (s * u - t * v)), Math.round(5090 + 10 * (s * v + t * u))];
const along = (x: number, z: number) => ((x - 66025) * u + (z - 5090) * v) / 10;
const right = (x: number, z: number) => ((z - 5090) * u - (x - 66025) * v) / 10;

it('太原路只在右側市府邊界明確時補外帶，缺口、穿越建物和側街各自斷開', () => {
  const w = readMapJson('m0');
  const road = {
    osmId: 1047453143, name: '太原路三段', nameEn: '', highway: 'secondary', oneway: true, lanes: 1,
    width: 7.52, sidewalk: 8.5, widthFrom: 'gov' as const, pts: [66025, 5090, 68189, 5695],
  };
  w.roads = [road];
  w.buildings = [];
  const edge = () => [{ dir: -1, offset: 14.5 }];
  const full = fitTaiyuanVerge(w, edge);
  expect(full.length).toBeGreaterThan(96);
  expect(fitTaiyuanVerge(w, () => [])).toEqual([]);
  expect(fitTaiyuanVerge(w, () => [{ dir: 1, offset: 14.5 }])).toEqual([]);
  expect(fitTaiyuanVerge(w, () => [{ dir: -1, offset: 12 }, ...edge()])).toEqual([]);
  // 外環頂點都在步道範圍之外，但建物穿過步道。
  w.buildings.push({ id: 2, t: 1, h: 60, rings: [[...point(60, 8), ...point(64, 8), ...point(64, 20), ...point(60, 20)]] });
  w.roads.push({ ...road, osmId: 3, name: '側街', width: 6, sidewalk: 1, pts: [...point(125, -20), ...point(125, 50)] });
  const before = JSON.stringify([w.roads, w.buildings]);
  const partial = fitTaiyuanVerge(w, (x, z) => Math.abs(along(10 * x, 10 * z) - 165) < 3 ? [] : edge());
  expect(partial.length).toBeGreaterThan(70);
  expect(partial.length).toBeLessThan(full.length);
  for (const { ring } of partial) {
    const a = along(ring[0], ring[1]), b = along(ring[2], ring[3]);
    expect(b < 60 || a > 64).toBe(true);
    expect(b < 121 || a > 129).toBe(true);
    expect(b < 162 || a > 168).toBe(true);
  }
  expect(JSON.stringify([w.roads, w.buildings])).toBe(before);
  road.pts[0]++;
  expect(fitTaiyuanVerge(w, edge)).toEqual([]);
});

it.runIf(existsSync(gov + '/shp/surface/114期末_R0003_1106.shp'))(
  '太原路 11897 依 R0003 補右側約兩公尺，保留太和路口及左側分隔',
  () => {
    const w = readMapJson('range-a', 'index.json');
    const verges = buildBoulevardVerges(w, gov, w.meta.origin).filter(r => r.ring[0] >= 60000);
    let length = 0;
    for (const { green, ring } of verges) {
      for (let i = 0; i < ring.length; i += 2) {
        const s = along(ring[i], ring[i + 1]), t = right(ring[i], ring[i + 1]);
        expect(s).toBeGreaterThan(15.9);
        expect(s).toBeLessThan(len - 3.9);
        expect(t).toBeGreaterThan(12.18);
        expect(t).toBeLessThan(15);
        if (!green && i >= 4) expect(t).toBeGreaterThan(13.9);
      }
      if (!green) length += along(ring[2], ring[3]) - along(ring[0], ring[1]);
    }
    expect(length).toBeGreaterThan(200);
    expect(length).toBeLessThan(206);
    expect(verges.filter(v => v.green)).toHaveLength(verges.length / 2);
  },
);
