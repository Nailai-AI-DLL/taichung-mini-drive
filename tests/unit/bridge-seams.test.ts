import R from '@dimforge/rapier3d-compat';
import { expect, it } from 'vitest';
import type { WorldJson } from '../../src/map/types';
import { buildChunk, decodeWorld } from '../../src/world/chunks';
import { addPierTrim } from '../../src/world/gen/bridge-seams';
import { addElevatedRoads, type ElevatedRoadPiece } from '../../src/world/gen/elevated-road';
import { MeshBuilder } from '../../src/world/gen/mesh';
import { FLAT_ELEVATION, GridElevationSampler, type ElevationGridSpec } from '../../src/world/surface';
import { readMapJson } from '../helpers/load-map';

function make(road: ElevatedRoadPiece, near = [road], details = true) {
  const deck = new MeshBuilder(),
    barrier = new MeshBuilder(),
    trim = new MeshBuilder({ wall: true });
  const collision = addElevatedRoads(
    deck,
    barrier,
    [road],
    near,
    [],
    undefined,
    undefined,
    FLAT_ELEVATION,
    FLAT_ELEVATION,
    details ? trim : undefined,
  );
  return { deck, barrier, trim, collision };
}

it('擋土牆與箱梁交界只補兩側斜腹，不擴大承載面或增加車身碰撞', () => {
  const road: ElevatedRoadPiece = {
    pts: [
      [0, 0],
      [6, 0],
      [12, 0],
    ],
    elev: [2.7, 3, 3.4],
    width: 8,
  };
  const a = make(road),
    b = make(road, [road], false);
  expect(a.collision).toEqual(b.collision);
  expect(a.deck).toEqual(b.deck);
  expect(a.barrier).toEqual(b.barrier);
  expect(a.trim.idx).toHaveLength(6);
  expect(a.trim.pos.filter((_, i) => i % 3 === 0).every((x) => x === 6)).toBe(true);
  expect(a.trim.nor.filter((_, i) => i % 3 === 0).every((x) => x === 1)).toBe(true);
  const reverse = make({ ...road, elev: [3.4, 3, 2.7] });
  expect(reverse.trim.nor.filter((_, i) => i % 3 === 0).every((x) => x === -1)).toBe(true);
});

it('護欄共構結束時只封兩個外露截面，不產生橫越開口的牆', () => {
  const a: ElevatedRoadPiece = {
    oneway: true,
    width: 8,
    pts: [
      [0, 0],
      [10, 0],
      [20, 0],
    ],
    elev: [6, 6, 6],
  };
  const b: ElevatedRoadPiece = {
    oneway: true,
    width: 8,
    pts: [
      [20, -16],
      [10, -14],
      [0, -12],
    ],
    elev: [6, 6, 6],
  };
  const { trim } = make(a, [a, b]);
  expect(trim.idx).toHaveLength(36);
  for (let i = 0; i < trim.idx.length; i += 3) {
    const z = trim.idx.slice(i, i + 3).map((k) => trim.pos[3 * k + 2]);
    expect(Math.max(...z) - Math.min(...z)).toBeLessThan(0.61);
  }
});

it('墩腳確實接入坡面，平地不畫重疊裙邊，承墊內縮在帽梁與箱梁之內', () => {
  const mesh = new MeshBuilder();
  const sample = { ...FLAT_ELEVATION, sampleY: (x: number) => x * 0.1 };
  addPierTrim(mesh, [0, 0], [1, 0], [1, 0.75], 0, sample, [100, 100, 100], 5, 4, 3, 6, 0.3);
  const heights = mesh.pos.filter((_, i) => i % 3 === 1);
  expect(Math.min(...heights)).toBeLessThan(-0.1);
  expect(Math.max(...heights)).toBeGreaterThan(5.05);
  for (let k = 0; k < mesh.pos.length; k += 3)
    if (mesh.pos[k + 1] > 5) expect(Math.abs(mesh.pos[k + 2])).toBeLessThan(3);
  const flat = new MeshBuilder();
  addPierTrim(flat, [0, 0], [1, 0], [1, 0.75], 0, FLAT_ELEVATION, [100, 100, 100], 5, 4, 3, 6, 0);
  expect(flat.idx).toHaveLength(0);
});

it('西屯三匝道 103304770 左偏 35 cm，跨兩格的主線外翼與斜腹不再侵入車身', async () => {
  await R.init();
  const index = readMapJson<WorldJson>('range-a', 'index.json');
  const raw = readMapJson<ElevationGridSpec & { quant: number; heights: number[] }>('range-a', 'elevation.json');
  const dtm = new GridElevationSampler({ ...raw, heights: raw.heights.map((h) => h / raw.quant) });
  const world = decodeWorld(index, dtm);
  const road = world.roads.find((r) => r.osmId === 103304770)!;
  const physics = new R.World({ x: 0, y: 0, z: 0 });
  try {
    for (const key of ['-11,-6', '-11,-7']) {
      const mesh = buildChunk(world.chunks.get(key)!, false, dtm, [], index.meta.bounds);
      const barrier = mesh.roadBarrier!;
      physics.createCollider(R.ColliderDesc.trimesh(barrier.position, barrier.index));
      physics.createCollider(R.ColliderDesc.trimesh(mesh.roadDeck!.position, mesh.roadDeckCollision!));
    }
    physics.step();
    const box = new R.Cuboid(0.85, 0.55, 1.63);
    const p = road.points,
      e = road.elev!;
    let samples = 0;
    for (let i = 2; i < p.length; i += 2) {
      const dx = p[i] - p[i - 2],
        dz = p[i + 1] - p[i - 1],
        angle = Math.atan2(dx, dz);
      const n = Math.ceil(Math.hypot(dx, dz));
      for (let j = 0; j < n; j++) {
        const t = j / n,
          x = p[i - 2] + t * dx,
          z = p[i - 1] + t * dz;
        if (z < -1515 || z > -1498) continue;
        const y = dtm.sampleY(x, z) + e[i / 2 - 1] * (1 - t) + e[i / 2] * t + 0.92;
        const point = { x: x + 0.35 * Math.cos(angle), y, z: z - 0.35 * Math.sin(angle) };
        const rotation = { x: 0, y: Math.sin(angle / 2), z: 0, w: Math.cos(angle / 2) };
        expect(physics.intersectionWithShape(point, rotation, box)).toBeNull();
        samples++;
      }
    }
    expect(samples).toBeGreaterThanOrEqual(17);
  } finally {
    physics.free();
  }
});

it('同高分流的端面有黑黃斜紋，分層平行橋與分格起點不畫，兩者都不增加碰撞', () => {
  const main: ElevatedRoadPiece = {
    pts: [[0, 0], [8, 0], [16, 0], [24, 0]],
    elev: [8.5, 8.5, 8.5, 8.5], width: 9.6, lanes: 3, highway: 'trunk', oneway: true, osmId: 101,
  };
  const ramp: ElevatedRoadPiece = {
    ...main, osmId: 102, width: 5.5, highway: 'trunk_link', lanes: 1,
    pts: [[0, 6], [8, 7], [16, 11], [24, 13]],
  };
  const close = make(main, [main, ramp]);
  const noTrim = make(main, [main, ramp], false);
  const split = make(main, [main, { ...ramp, elev: [7.5, 7.5, 7.5, 7.5] }]);
  const warnings = (out: typeof close) => out.trim.col.filter((v, i, a) =>
    i % 3 === 0 && v === 255 && a[i + 1] === 192 && a[i + 2] === 32,
  ).length;
  expect(warnings(close)).toBe(12);
  expect(warnings(split)).toBe(0);
  expect(warnings(make(main))).toBe(0);
  expect(close.barrier).toEqual(noTrim.barrier);
  expect(close.collision).toEqual(noTrim.collision);
  expect(close.deck).toEqual(noTrim.deck);
  expect(split.barrier.idx.length).toBeGreaterThan(close.barrier.idx.length);
});
