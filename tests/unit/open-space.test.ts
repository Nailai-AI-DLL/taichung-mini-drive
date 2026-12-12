import { expect, it } from 'vitest';
import { buildChunk, decodeWorld } from '../../src/world/chunks';
import { spacesFor, SPACE_COLORS, SPACE_LAYER } from '../../src/world/gen/open-space';
import patches from '../../src/world/gen/open-space.json';
import type { MapMeta, WorldJson } from '../../src/map/types';

const meta = {
  area: 'range-a',
  builtAt: patches.builtAt,
  osmTimestamp: patches.osmTimestamp,
  chunkSize: 250,
} as MapMeta;
it('鋪裝僅套用至相同版本及座標範圍的地圖', () => {
  expect(spacesFor(meta).length).toBeGreaterThan(0);
  expect(spacesFor({ ...meta, area: 'example' })).toEqual([]);
  expect(spacesFor({ ...meta, builtAt: 'other' })).toEqual([]);
  expect(spacesFor({ ...meta, osmTimestamp: 'older' })).toEqual([]);
});

it('地面批次在高程偏移後仍有正確層高，不增車道與碰撞', () => {
  const w = decodeWorld({
    meta,
    roads: [],
    waterways: [],
    buildings: [],
    areas: [],
    landmarks: [],
  } as unknown as WorldJson);
  const c = [...w.chunks.values()].find((c) => c.openSpaces?.some(([, k]) => k === 'plaza'))!;
  expect(c.roads).toHaveLength(0);
  const el = { sampleY: () => 65, sampleNormal: () => [0, 1, 0] as [number, number, number] };
  const m = buildChunk(c, false, el);
  expect(m.roadSurface!.index).toHaveLength(0);
  expect(m.buildings.index).toHaveLength(0);
  expect(m.ground.index.length).toBeGreaterThan(0);
  const colors = new Set(Object.values(SPACE_COLORS).map((c) => c.join()));
  for (let i = 0; i < m.ground.position.length; i += 3) {
    expect(m.ground.position[i + 1]).toBeCloseTo(65 + SPACE_LAYER, 4);
    expect(colors.has(m.ground.color.subarray(i, i + 3).join())).toBe(true);
  }
});
