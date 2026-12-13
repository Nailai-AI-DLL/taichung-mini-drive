import { describe, it, expect, vi } from 'vitest';
import { Scene, BatchedMesh } from 'three';
import type { MapMeta } from '../../src/map/types';
import { addChunkMeshes, removeChunkMeshes } from '../../src/render/scene';
import { streetGlow } from '../../src/render/street-glow';
import { buildChunk, colliderMeshes, type ChunkSrc } from '../../src/world/chunks';
import { buildLand, coverFor, landAxis, type LandPatch } from '../../src/world/gen/land-cover';
import data from '../../src/world/gen/land-cover.json';
import type { Pt } from '../../src/world/gen/geom';

const patch: LandPatch = [
  'w1',
  'rice',
  [
    [
      [180, 70],
      [330, 110],
      [300, 160],
      [160, 120],
    ],
    [
      [245, 110],
      [255, 110],
      [255, 120],
      [245, 120],
    ],
  ],
];
const cell: ChunkSrc = {
  key: '0,0',
  cx: 0,
  cz: 0,
  rect: { minX: 0, minZ: 0, maxX: 250, maxZ: 250 },
  roads: [],
  areas: [],
  waterways: [],
  buildings: [],
  landmarks: [],
  street: { strips: [], medians: [], crosswalks: [], junctions: [] },
  furniture: { trees: [], treeKinds: [], lights: [], signals: [], scooters: [], signs: [], busStops: [] },
};
const elevation = {
  sampleY: (x: number, z: number) => x / 100 + z / 80,
  sampleNormal: (): [number, number, number] => [0, 1, 0],
};
describe('地面用途底色', () => {
  it('版號、範圍、單位或定位變更時不沿用舊資料', () => {
    const meta = { area: 'range-a', chunkSize: 250, ...data } as unknown as MapMeta;
    expect(coverFor(meta)).toHaveLength(1542);
    for (const changes of [
      { area: 'm0' },
      { builtAt: '' },
      { osmTimestamp: 'other' },
      { chunkSize: 100 },
      { origin: { e: 10, n: 0 } },
      { bounds: [0, 0, 250, 250] as MapMeta['bounds'] },
    ])
      expect(coverFor({ ...meta, ...changes })).toEqual([]);
  });
  it('跨格長邊方向固定，保留穿過格界的內洞與坡度', () => {
    const r = patch[2][0];
    expect(landAxis(r)).toEqual(landAxis([...r].reverse()));
    const [u, v] = landAxis(r);
    expect(Math.hypot(u, v)).toBeCloseTo(1);
    let sum = 0;
    for (const x of [0, 250]) {
      const m = buildLand([patch], { ...cell.rect, minX: x, maxX: x + 250 }, elevation)!;
      expect(m.pattern.length).toBe(m.position.length);
      for (let i = 0; i < m.position.length; i += 3) {
        const [x, y, z] = m.position.slice(i, i + 3);
        expect(y).toBeCloseTo(elevation.sampleY(x, z), 5);
        expect(m.pattern[i]).toBeCloseTo(u);
        expect(m.pattern[i + 1]).toBeCloseTo(v);
        expect(m.pattern[i + 2]).toEqual(6);
      }
      for (let i = 0; i < m.index.length; i += 3) {
        const [a, b, c] = Array.from(m.index.slice(i, i + 3), (n) => m.position.slice(n * 3, n * 3 + 3));
        const x = (a[0] + b[0] + c[0]) / 3,
          z = (a[2] + b[2] + c[2]) / 3;
        expect(x > 245 && x < 255 && z > 110 && z < 120).toBe(false);
        sum += ((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])) / 2;
      }
    }
    const area = (ring: Pt[]) =>
      ring.reduce(
        (a, [x, z], i) => a + (x * ring[(i + 1) % ring.length][1] - z * ring[(i + 1) % ring.length][0]) / 2,
        0,
      );
    expect(sum).toBeCloseTo(area(r) - 100, 2);
  });
  it('底色在其他分格地表前畫，碰撞與地表批次不變，卸載釋放幾何', () => {
    const a = buildChunk(cell, false, elevation),
      b = buildChunk({ ...cell, land: [patch] }, false, elevation);
    expect(b.land?.index.length).toBeGreaterThan(0);
    expect(a.ground).toEqual(b.ground);
    expect(a.terrain).toEqual(b.terrain);
    expect(colliderMeshes(b)).toEqual(colliderMeshes(a));
    const scene = new Scene(),
      lighting = streetGlow(scene);
    const objects = addChunkMeshes(scene, b);
    const land = scene.getObjectByName('land-cover') as BatchedMesh;
    expect(land.material).toBe(lighting.land);
    expect(land.renderOrder).toBe(0.5);
    expect(lighting.land.depthWrite).toBe(false);
    expect(land.instanceCount).toBe(1);
    expect(land.geometry.getAttribute('aLand').array.slice(0, b.land!.pattern.length)).toEqual(b.land!.pattern);
    expect(land.perObjectFrustumCulled).toBe(true);
    const disposed = vi.spyOn(land.geometry, 'dispose');
    removeChunkMeshes(scene, objects);
    expect(disposed).toHaveBeenCalledOnce();
    expect(scene.children).toHaveLength(0);
  });

  it('同場景擴容、回收並重新使用批次，另一個場景的幾何不受影響', () => {
    const a = new Scene(),
      b = new Scene();
    const m = buildChunk({ ...cell, land: Array.from({ length: 6 }, () => patch) }, false, elevation);
    const fromB = addChunkMeshes(b, m);
    const layers = Array.from({ length: 71 }, () => addChunkMeshes(a, m));
    const land = a.getObjectByName('land-cover') as BatchedMesh;
    expect(land.instanceCount).toBe(71);
    for (let i = 0; i < layers.length; i += 2) removeChunkMeshes(a, layers[i]);
    expect(land.instanceCount).toBe(35);
    for (let i = 0; i < layers.length; i += 2) layers[i] = addChunkMeshes(a, m);
    expect(land.instanceCount).toBe(71);
    const vertexCount = m.land!.position.length / 3;
    expect(land.geometry.getAttribute('position').count).toBeGreaterThanOrEqual(vertexCount * 71);
    expect(land.geometry.getIndex()!.count).toBeGreaterThanOrEqual(m.land!.index.length * 71);
    for (const items of layers) removeChunkMeshes(a, items);
    expect(a.children).toHaveLength(0);
    expect((b.getObjectByName('land-cover') as BatchedMesh).instanceCount).toBe(1);
    removeChunkMeshes(b, fromB);
    expect(b.children).toHaveLength(0);
  });
});
