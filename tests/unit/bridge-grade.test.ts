import { expect, it } from 'vitest';
import { RoadIndex } from '../../src/map/road-index';
import { fitBridgeGrades } from '../../src/map/bridge-grade';
import type { WorldJson } from '../../src/map/types';
import { Traffic } from '../../src/traffic/traffic';
import { buildChunk, decodeWorld } from '../../src/world/chunks';
import { FLAT_ELEVATION, GridElevationSampler, roadSurfaceY, type ElevationGridSpec } from '../../src/world/surface';
import { readMapJson } from '../helpers/load-map';

const index = readMapJson<WorldJson>('range-a', 'index.json');
const grid = readMapJson<ElevationGridSpec & { quant: number }>('range-a', 'elevation.json');
const dtm = new GridElevationSampler({
  ...grid,
  heights: Float32Array.from(grid.heights, (v) => v / (grid.quant ?? 1)),
});
const source = {
  ...index,
  roads: index.roads.filter((r) => r.name === '光明陸橋'),
  areas: [],
  waterways: [],
  landmarks: [],
};
const before = decodeWorld(source);
const world = decodeWorld(source, dtm);

it('光明陸橋兩向沿完整三段分攤坡度，保留接地端、中央淨空與原圖', () => {
  expect(world.roads).toHaveLength(6);
  const hit = new RoadIndex(world.roads);
  expect(hit.near(-2370.329, -565.054, 1)[0].y).toBeCloseTo(8.5, 4);
  expect(world.elevation).toBe(dtm);
  for (const [i, r] of world.roads.entries()) {
    const e = r.elev!,
      p = r.points;
    const h = e.map((v, k) => v + dtm.sampleY(...r.bridge![k].anchor));
    for (let k = 1; k < h.length; k++) {
      const length = Math.hypot(p[k * 2] - p[k * 2 - 2], p[k * 2 + 1] - p[k * 2 - 1]);
      expect(Math.abs(h[k] - h[k - 1])).toBeLessThanOrEqual(0.07 * length);
    }
    if (before.roads[i].elev![0] === 0) expect(e.slice(0, 2)).toEqual(before.roads[i].elev!.slice(0, 2));
    if (before.roads[i].elev!.at(-1) === 0) expect(e.slice(-2)).toEqual(before.roads[i].elev!.slice(-2));
    const next = world.roads.find((w) => w.points[0] === p.at(-2) && w.points[1] === p.at(-1));
    if (next) expect(next.elev![0]).toBe(e.at(-1));
  }
  expect(decodeWorld(source).roads).toEqual(before.roads);
});

it('定位、車流、分塊碰撞與橋面使用相同擬合高程', () => {
  const way = world.roads.findIndex((r) => r.osmId === 1569911801);
  const r = world.roads[way],
    p = r.points;
  const x = p.at(-2)!,
    z = p.at(-1)!;
  const h = new RoadIndex(world.roads).near(x, z, 0.01).find((v) => v.way === r)!;
  const y = roadSurfaceY(h, dtm);
  expect(h.y).toBeLessThan(7);
  const t = new Traffic(world.roads, undefined, undefined, (x, z) => dtm.sampleY(x, z));
  const from = r.elev!.length - 2;
  const s = Math.hypot(x - p.at(-4)!, z - p.at(-3)!);
  expect(t.target({ way, from, s, dir: 1, lane: 0 }).y).toBeCloseTo(y, 5);
  const c = world.chunks.get([Math.floor(x / 250), Math.floor(z / 250)].join(','))!;
  const edge = c.roads.find((b) => b.osmId === r.osmId)!;
  expect(edge.elev!.at(-1)).toBeCloseTo(h.y, 5);
  const mesh = buildChunk(c, false, dtm);
  const vertices = mesh.roadDeck!.position;
  const heights = Array.from(mesh.roadDeckCollision!, (i) => vertices[3 * i + 1]);
  expect(heights.some((v) => Math.abs(v - y - 0.03) < 0.001)).toBe(true);
  expect(Array.from(vertices).some((v, i) => i % 3 === 1 && Math.abs(v - y - 0.065) < 0.001)).toBe(true);
});

it('坡段過短時保留接地與跨線平台，不以削低平台消除超限', () => {
  const bridge = {
    name: '測試橋',
    width: 8,
    highway: 'primary',
    elev: [0, 0.2, 3, 8.5, 8.5],
    pts: [0, 10, 20, 30, 40].map((x) => [x, 0] as [number, number]),
  };
  fitBridgeGrades([bridge], FLAT_ELEVATION);
  expect(bridge.elev).toEqual([0, 0.2, 3, 8.5, 8.5]);
});

it('台 74 進出口兩側車道、R 重置和橋面碰撞維持相同的 3 cm 基準', async () => {
  const { default: R } = await import('@dimforge/rapier3d-compat');
  const { WorldSurface } = await import('../../src/world/surface');
  await R.init();
  const w = decodeWorld(index, dtm);
  const surface = new WorldSurface(w, new RoadIndex(w.roads), dtm);
  const traffic = new Traffic(w.roads, undefined, undefined, (x, z) => dtm.sampleY(x, z));
  const m = buildChunk(w.chunks.get('-3,-15')!, false, dtm);
  const pw = new R.World({ x: 0, y: 0, z: 0 });
  try {
    pw.createCollider(R.ColliderDesc.trimesh(m.roadDeck!.position, m.roadDeckCollision!));
    pw.step();
    const check = ({ x, y, z }: { x: number; y: number; z: number }) => {
      const hit = pw.castRay(new R.Ray({ x, y: y + 1, z }, { x: 0, y: -1, z: 0 }), 2, true);
      expect(hit?.timeOfImpact).toBeCloseTo(0.97, 3);
    };
    const reset = surface.snapToRoad({ x: -527.6, z: -3679.9, y: 0 }, [0, -1]);
    expect(reset.y).toBeCloseTo(35.57975, 4);
    expect(surface.landingY(reset.x, reset.z)).toBeCloseTo(reset.y, 5);
    check(reset);
    for (const id of [667428330, 667428331]) {
      const way = w.roads.findIndex((r) => r.osmId === id);
      const r = w.roads[way];
      const from = id === 667428330 ? r.elev!.length - 2 : 0;
      for (const lane of [-3, 0, 3]) for (const s of [1, 3, 4]) check(traffic.target({ way, from, s, lane, dir: 1 }));
    }
  } finally {
    pw.free();
  }
});
