import { expect, it } from 'vitest';
import { KIND } from '../../src/config/buildings';
import { applyWorldTile, splitWorldIntoTiles, unloadWorldTile, type WorldTileJson } from '../../src/map/tiles';
import { buildChunk, decodeWorld, type ChunkMeshes } from '../../src/world/chunks';
import { ChunkStreamer } from '../../src/world/streamer';
import { readMapJson } from '../helpers/load-map';

function fixture(z = 108) {
  const json = readMapJson('m0');
  const world = decodeWorld({ ...json, roads: [], buildings: [], landmarks: [], areas: [], waterways: [],
    street: undefined, furniture: undefined, viaduct: undefined });
  const available = new Set(['-1_0', '0_0']);
  const loaded = new Set<string>();
  world.tiles = { area: 'test', tileSize: 1000, available, loaded, fetchTile: async () => { throw Error('不需網路'); } };
  const left = '-1,0', right = '0,0';
  const tiles: WorldTileJson[] = [-1, 0].map(tx => {
    const x = tx * 120, p = z * 10;
    return { tx, tz: 0, buildings: [{ id: 2 + tx, t: KIND.House, h: 96, s: 1, c: [0,1,2,3],
      rings: [[x,p, x+120,p, x+120,p+100, x,p+100]] }] };
  });
  function load(t: WorldTileJson) {
    const touched = applyWorldTile(world, t);
    loaded.add(t.tx + '_' + t.tz);
    for (const c of world.chunks.values()) if (!c.roads.length) c.roads.push({
      pts: [[-50, z-8], [50, z-8]], osmId: 7, width: 10, sidewalk: 2.5, curbs: [],
    });
    return touched;
  }
  function drop(t: WorldTileJson) {
    loaded.delete(t.tx + '_' + t.tz);
    return unloadWorldTile(world, t.tx, t.tz);
  }
  const mesh = (key: string) => buildChunk(world.chunks.get(key)!, false);
  const openings = () => [!!mesh(left).shopfronts?.[0].openEnd, !!mesh(right).shopfronts?.[0].openStart];
  return { world, left, right, tiles, load, drop, mesh, openings, available };
}

it('兩磚相反載入順序、重複套用和地形高差不產生單邊開口', () => {
  const a = fixture(), b = fixture();
  for (const t of a.tiles) a.load(t);
  for (const t of [...b.tiles].reverse()) b.load(t);
  expect(a.openings()).toEqual([true, true]);
  expect(b.openings()).toEqual([true, true]);
  const slope = { sampleY: (x: number) => x * 0.03, sampleNormal: (): [number,number,number] => [0,1,0] };
  for (const key of [a.left, a.right]) {
    expect(a.mesh(key).buildings).toEqual(b.mesh(key).buildings);
    expect(buildChunk(a.world.chunks.get(key)!, false, slope).arcadePeers).toBeUndefined();
  }
  const before = a.mesh(a.left).buildings;
  expect(a.load(a.tiles[1])).toContain(a.left);
  expect(a.mesh(a.left).buildings).toEqual(before);
  const wall = { id: 3, t: KIND.Low, h: 35, rings: [[-1,1084, 3,1084, 3,1095, -1,1095]] };
  a.load({ ...a.tiles[1], buildings: [...a.tiles[1].buildings, wall] });
  expect(a.openings()).toEqual([false, false]);
  a.load({ ...a.tiles[1], furniture: {
    trees: [], scooters: [], signs: [], lights: [1, 1089, 0], signals: [], busStops: [],
  } });
  expect(a.openings()).toEqual([false, false]);
  a.load(a.tiles[1]);
  expect(a.openings()).toEqual([true, true]);
});

it('靠近磚角等待第三磚，遮擋、替換與卸載皆使兩側重新判斷', () => {
  const { load, drop, openings, available, tiles, left, right } = fixture(2);
  available.add('0_-1');
  for (const t of tiles) load(t);
  expect(openings()).toEqual([false, false]);
  const third: WorldTileJson = { tx: 0, tz: -1, buildings: [] };
  expect(load(third)).toEqual(expect.arrayContaining([left, right]));
  expect(openings()).toEqual([true, true]);
  load({ ...third, buildings: [{ id: 3, t: KIND.Low, h: 60, rings: [[-1,-80, 3,-80, 3,32, -1,32]] }] });
  expect(openings()).toEqual([false, false]);
  load(third);
  expect(openings()).toEqual([true, true]);
  expect(drop(third)).toEqual(expect.arrayContaining([left, right]));
  expect(openings()).toEqual([false, false]);
});

it('骨架空格因建物磚重建後保留鄰格道路，與整圖產生相同的共有壁', () => {
  const { world, tiles, left, right } = fixture(2);
  const json = world.json;
  json.buildings = tiles.flatMap(tile => tile.buildings);
  // 東端轉折使外框觸及左上格，路面本身仍在隔壁格。
  json.roads = [{ osmId: 7, name: '試驗路', nameEn: '', highway: 'primary', oneway: false,
    width: 10, sidewalk: 2.5, widthFrom: 'gov', pts: [-800,-60, 500,-60, 800,50] }];
  const full = decodeWorld(json);
  const split = splitWorldIntoTiles(json);
  const tiled = decodeWorld(split.index);
  expect(tiled.chunks.has(left)).toBe(false);
  for (const tile of split.tiles.values()) applyWorldTile(tiled, tile);
  for (const key of [left, right]) {
    const m = buildChunk(tiled.chunks.get(key)!, false);
    expect(m.arcadePeers?.size).toBe(1);
    expect(m.buildings).toEqual(buildChunk(full.chunks.get(key)!, false).buildings);
  }
});

it('預算耗盡仍成對換牆，距離卸載、缺磚與再載入不會留下開口或重複碰撞', () => {
  const { world, load, drop, tiles, left, right } = fixture();
  const live = new Map<string, ChunkMeshes>();
  const streamer = new ChunkStreamer(world, {
    onLoad(c, m) { expect(live.has(c.key)).toBe(false); live.set(c.key, m); },
    onUnload(c) { expect(live.delete(c.key)).toBe(true); },
  }, { budgetMs: 0, loadRadius: 30, unloadRadius: 50 });
  const state = () => [left, right].map(k => live.get(k)?.arcadePeers?.size ?? (live.has(k) ? 0 : -1));
  load(tiles[0]);
  streamer.update(0, 108);
  expect(state()).toEqual([0, -1]);
  streamer.invalidateChunks(load(tiles[1]));
  streamer.update(0, 108, 0, false);
  expect(state()).toEqual([0, -1]);
  expect(streamer.update(0, 108).pending).toBe(0);
  expect(state()).toEqual([1, 1]);
  streamer.update(60, 108, 0, false);
  expect(state()).toEqual([-1, 0]);
  streamer.update(0, 108);
  expect(state()).toEqual([1, 1]);
  streamer.invalidateChunks(drop(tiles[1]));
  streamer.update(0, 108, 0, false);
  expect(state()).toEqual([0, -1]);
  streamer.invalidateChunks(load(tiles[1]));
  streamer.prepareLanding(0, 108);
  expect(state()).toEqual([1, 1]);
  streamer.update(5000, 5000, 0, false);
  expect(live.size).toBe(0);
  expect(streamer.loaded.size).toBe(0);
});

it('12D 遠景跨格群組分幀預建並同物理步切換，失效或遠離時立即取消丟棄', () => {
  const { world, load, drop, tiles, left, right } = fixture();
  const live = new Map<string, ChunkMeshes>();
  let now = 0;
  const streamer = new ChunkStreamer(
    world,
    {
      onLoad(c, m) {
        expect(live.has(c.key)).toBe(false);
        live.set(c.key, m);
      },
      onUnload(c) {
        expect(live.delete(c.key)).toBe(true);
      },
    },
    { budgetMs: 4, loadRadius: 800, unloadRadius: 950 },
    () => (now += 3),
  );
  load(tiles[0]);
  load(tiles[1]);
  // 距離 (0, 108) 約 400 m (> LANDING_RADIUS 250 m)，第一幀只建第一格並暫存，不提前單側切換
  streamer.update(0, 520);
  expect(streamer.stagedChunks).toBe(1);
  expect(streamer.maxStagedChunks).toBe(1);
  expect(live.size).toBe(0);
  // 第二幀完成另一格並在同一物理步原子提交
  streamer.update(0, 520);
  expect(streamer.stagedChunks).toBe(0);
  expect(live.size).toBe(2);
  expect([left, right].map((k) => live.get(k)?.arcadePeers?.size)).toEqual([1, 1]);

  // 取消測試：卸載後重新進入遠景，第一幀暫存後觸發缺磚失效，必須立即清空暫存而不套用舊幾何
  streamer.update(5000, 5000, 4, false);
  expect(live.size).toBe(0);
  streamer.update(0, 520);
  expect(streamer.stagedChunks).toBe(1);
  streamer.invalidateChunks(drop(tiles[1]));
  expect(streamer.stagedChunks).toBe(0);
  expect(live.size).toBe(0);
});
