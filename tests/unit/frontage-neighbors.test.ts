import R from '@dimforge/rapier3d-compat';
import { expect, it } from 'vitest';
import { KIND } from '../../src/config/buildings';
import { applyWorldTile, unloadWorldTile, type WorldTileJson } from '../../src/map/tiles';
import { addStaticTrimesh } from '../../src/physics/world';
import { bindFrontageTiles, buildChunk, decodeWorld, type ChunkSrc } from '../../src/world/chunks';
import { FRONTAGE_LIMIT } from '../../src/world/gen/frontage';
import { readMapJson } from '../helpers/load-map';

function fixture(x = 250) {
  const world = decodeWorld(readMapJson('m0'));
  world.chunks.clear();
  const cells: ChunkSrc[] = [x / 250 - 1, x / 250].map(cx => ({
    cx, cz: 0, key: cx + ',0', rect: { minX: cx * 250, maxX: cx * 250 + 250, minZ: 0, maxZ: 250 },
    roads: [{ pts: [[x - 175, 100], [x + 175, 100]], width: 10, sidewalk: 2.5, osmId: 33, curbs: [] }],
    street: { strips: [], medians: [], junctions: [], crosswalks: [] },
    buildings: [], landmarks: [], areas: [], waterways: [],
    furniture: { trees: [], treeKinds: [], scooters: [], lights: [], signals: [], signs: [], busStops: [] },
  }));
  for (const c of cells) world.chunks.set(c.key, c);
  const house = (id: number, left: number) => ({
    id, t: KIND.House, s: 1 as const, h: 96, c: [0, 1, 2, 3],
    rings: [[left * 10, 1080, left * 10 + 120, 1080, left * 10 + 120, 1180, left * 10, 1180]],
  });
  const tile: WorldTileJson = {tx: 0, tz: 0, buildings: [house(1, x - 12), house(2, x)]};
  return { world, cells, tile, house };
}

it('同磚跨格雙向開通，依 DTM、重新掛載和生成順序保持碰撞一致', async () => {
  const { world, cells: [a, b], tile } = fixture();
  applyWorldTile(world, tile);
  const right = buildChunk(b, false), left = buildChunk(a, false);
  expect(left.shopfronts?.[0].openEnd).toBe(true);
  expect(right.shopfronts?.[0].openStart).toBe(true);
  await R.init();
  const scene = new R.World({ x:0, y:0, z:0 });
  try {
    for (const m of [left, right]) addStaticTrimesh({ R, world:scene }, m.buildings.position, m.buildings.index);
    scene.step();
    for (const d of [1, -1]) {
      const origin = { x:250 - d, y:0.9, z:108.9 };
      const hit = scene.castShape(origin, { x:0, y:0, z:0, w:1 }, { x:d*2, y:0, z:0 }, new R.Capsule(0.55,0.30), 0, 1, true);
      expect(hit).toBeNull();
      expect(scene.castRay(new R.Ray({ ...origin, y:3.4 }, { x:d, y:0, z:0 }), 2, true)).toBeTruthy();
    }
  } finally { scene.free(); }
  const slope = { sampleY: (x: number) => x * 0.03, sampleNormal: (): [number,number,number] => [0,1,0] };
  expect(buildChunk(a, false, slope).shopfronts?.[0].openEnd).toBeUndefined();
  expect(buildChunk(b, false, slope).shopfronts?.[0].openStart).toBeUndefined();
  unloadWorldTile(world, 0, 0);
  expect(buildChunk(a, false).shopfronts).toBeUndefined();
  applyWorldTile(world, { ...tile, buildings: tile.buildings.slice(0, 1) });
  expect(buildChunk(a, false).shopfronts?.[0].openEnd).toBeUndefined();
  applyWorldTile(world, tile);
  expect(buildChunk(a, false).buildings).toEqual(left.buildings);
  expect(buildChunk(b, false).buildings).toEqual(right.buildings);
});

it('負座標仍依 floor 歸磚，缺磚時保留牆，齊磚才雙向開通', () => {
  const { world, cells: [a,b], tile } = fixture(0);
  applyWorldTile(world, { ...tile, tx:-1 });
  expect(buildChunk(a,false).shopfronts?.[0].openEnd).toBeUndefined();
  expect(applyWorldTile(world, tile)).toContain(a.key);
  expect(buildChunk(a,false).shopfronts?.[0].openEnd).toBe(true);
  expect(buildChunk(b,false).shopfronts?.[0].openStart).toBe(true);
  expect(unloadWorldTile(world, -1, 0)).toContain(b.key);
  expect(buildChunk(b,false).shopfronts?.[0].openStart).toBeUndefined();
});

it('各自保有 48 筆預算，對方未取得門面或第三格有遮擋時兩端均維持封閉', () => {
  const { world, cells: [a,b], tile, house } = fixture();
  applyWorldTile(world, { ...tile, buildings: [...Array.from({ length: FRONTAGE_LIMIT }, (_,i) => house(100+i,280)), ...tile.buildings] });
  expect(buildChunk(b,false).shopfronts).toHaveLength(FRONTAGE_LIMIT);
  expect(buildChunk(a,false).shopfronts?.[0].openEnd).toBeUndefined();
  applyWorldTile(world, tile);
  const other = { ...b, cx: 2, key:'2,0', buildings:[{ ...b.buildings[0], id:999,
    rings:[[[249.9,108.4],[250.1,108.4],[250.1,109.5],[249.9,109.5]] as [number,number][]] }] };
  bindFrontageTiles([other,b,a],250);
  expect(buildChunk(a,false).shopfronts?.[0].openEnd).toBeUndefined();
  expect(buildChunk(b,false).shopfronts?.[0].openStart).toBeUndefined();
});

it('整面受阻才改派同棟其他臨街面，沒有其他合適牆面時保留原店面', () => {
  const { world, cells: [a], tile } = fixture();
  applyWorldTile(world, { ...tile, buildings: [tile.buildings[0], {
    id: 12, t: KIND.Low, h: 29, rings:[[2399,1084,2481,1084,2481,1090,2399,1090]],
  }] });
  expect(buildChunk(a,false).shopfronts?.[0]).toMatchObject({ roadId:33, bays:3 });
  a.roads.push({ pts:[[230,10],[230,180]], width:10, sidewalk:2.5, osmId:34, curbs:[] });
  expect(buildChunk(a,false).shopfronts?.[0]).toMatchObject({ roadId:34, bays:3 });
  a.buildings[1].rings[0][1][0] = a.buildings[1].rings[0][2][0] = 246;
  expect(buildChunk(a,false).shopfronts?.[0]).toMatchObject({ roadId:33, bays:3 });
});
