// 地圖分區(Region Tile)建置與載入/卸載單元測試:
// 驗證 index.json + tiles/<tx>_<tz>.json 組合後的每一個 Chunk 與單一 world.json 100% 一致,
// 且在未載入任何 Tile 時,全區知名地點的樓頂招牌仍能準確定位。
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { fetchWorld, validTile } from '../../src/map/load';
import { RoadIndex } from '../../src/map/road-index';
import {
  applyWorldTile,
  chunkTileKey,
  distToTile,
  parseTileKey,
  splitWorldIntoTiles,
  tileKey,
  TileStreamer,
  unloadWorldTile,
  type WorldIndexJson,
  type WorldTileJson,
} from '../../src/map/tiles';
import type { WorldJson } from '../../src/map/types';
import { buildChunk, decodeWorld } from '../../src/world/chunks';
import { ChunkStreamer, distToChunk } from '../../src/world/streamer';
import { computePlaceSignSpecs } from '../../src/world/surface';
import { mapFilePath, readMapJson } from '../helpers/load-map';

describe('地圖分區切分與還原 (m0)', () => {
  const fullJson = readMapJson<WorldJson>('m0', 'world.json');

  it('明訂開場半徑時保留零、負值、Infinity 及不分區整圖模式', async () => {
    const { index, tiles } = splitWorldIntoTiles(fullJson);
    const fetchFn: typeof fetch = async url => {
      const key = String(url).split('/').at(-1)!.replace('.json', '');
      return Response.json(key === 'index' ? index : key === 'world' ? fullJson : tiles.get(key));
    };
    for (const initialTileRadius of [-1, 0, Infinity]) {
      const world = await fetchWorld('m0', { fetchFn, initialTileRadius, search: '?terrain=off' });
      const expected = index.tiles.filter(k => distToTile(...parseTileKey(k), index.spawn.x, index.spawn.z, index.tileSize) <= initialTileRadius);
      expect(world.tiles!.loaded).toEqual(new Set(expected));
    }
    const world = await fetchWorld('m0', { fetchFn, search: '?terrain=off&tiles=off', initialTileRadius: -1 });
    expect(world.tiles).toBeUndefined();
    expect(world.json.buildings.length).toBe(fullJson.buildings.length);
  });

  it('splitWorldIntoTiles 將建築、標線、傢俱全部移入 tiles,index.json 本身不含一般建築', () => {
    const { index, tiles } = splitWorldIntoTiles(fullJson);
    expect(index.buildings).toHaveLength(0);
    expect(index.street).toBeUndefined();
    expect(index.furniture).toBeUndefined();
    expect(index.tiles.length).toBe(tiles.size);
    const totalBld = [...tiles.values()].reduce((s, t) => s + t.buildings.length, 0);
    expect(totalBld).toBe(fullJson.buildings.length);
  });

  it('decodeWorld(index) + applyWorldTile 全部套用後,所有格子的內容與網格頂點數跟 decodeWorld(world.json) 100% 一致', () => {
    const direct = decodeWorld(fullJson);
    const { index, tiles } = splitWorldIntoTiles(fullJson);
    const tiled = decodeWorld(index);
    for (const t of tiles.values()) applyWorldTile(tiled, t);

    expect([...tiled.chunks.keys()].sort()).toEqual([...direct.chunks.keys()].sort());
    for (const [k, dc] of direct.chunks) {
      const tc = tiled.chunks.get(k)!;
      expect(tc.buildings.map((b) => b.id)).toEqual(dc.buildings.map((b) => b.id));
      expect(tc.roads.length).toBe(dc.roads.length);
      expect(tc.street.strips.length).toBe(dc.street.strips.length);
      expect(tc.street.crosswalks.length).toBe(dc.street.crosswalks.length);
      expect(tc.street.medians.length).toBe(dc.street.medians.length);
      expect(tc.street.junctions.length).toBe(dc.street.junctions.length);
      expect(tc.furniture.trees.length).toBe(dc.furniture.trees.length);
      expect(tc.furniture.lights.length).toBe(dc.furniture.lights.length);
      expect(tc.furniture.signals.length).toBe(dc.furniture.signals.length);

      const dm = buildChunk(dc, true);
      const tm = buildChunk(tc, true);
      expect(tm.ground.position.length).toBe(dm.ground.position.length);
      expect(tm.buildings.position.length).toBe(dm.buildings.position.length);
      expect(tm.roofProps.position.length).toBe(dm.roofProps.position.length);
    }
  });

  it('applyWorldTile 重複套用具有冪等性(不會重複塞入建築),unloadWorldTile 可乾淨釋放該區建築與傢俱', () => {
    const { index, tiles } = splitWorldIntoTiles(fullJson);
    const tiled = decodeWorld(index);
    const firstTile = [...tiles.values()][0]!;
    applyWorldTile(tiled, firstTile);
    const countOnce = [...tiled.chunks.values()].reduce((s, c) => s + c.buildings.length, 0);
    expect(countOnce).toBe(firstTile.buildings.length);

    // 重複套用同一個 Tile,建築數量不變
    applyWorldTile(tiled, firstTile);
    const countTwice = [...tiled.chunks.values()].reduce((s, c) => s + c.buildings.length, 0);
    expect(countTwice).toBe(firstTile.buildings.length);

    // 卸載該 Tile 後,建築數量歸零,但道路骨架仍在
    unloadWorldTile(tiled, firstTile.tx, firstTile.tz);
    const countAfterUnload = [...tiled.chunks.values()].reduce((s, c) => s + c.buildings.length, 0);
    expect(countAfterUnload).toBe(0);
    expect([...tiled.chunks.values()].some((c) => c.roads.length > 0)).toBe(true);
  });
});

describe('範圍 A 實際分區產物驗證 (public/map/range-a/)', () => {
  const fullJson = readMapJson<WorldJson>('range-a', 'world.json');
  const indexJson = readMapJson<WorldIndexJson>('range-a', 'index.json');

  it('索引原始大小 < 4 MiB、gzip < 1 MiB，所有分區檔案皆存在', () => {
    const data = readFileSync(mapFilePath('range-a', 'index.json'));
    expect(data.length).toBeLessThan(4 * 1024 ** 2);
    expect(gzipSync(data).length).toBeLessThan(1024 ** 2);
    expect(indexJson.buildings).toHaveLength(0);
    expect(indexJson.tiles.length).toBeGreaterThan(30);
    for (const k of indexJson.tiles) {
      expect(existsSync(mapFilePath('range-a', `tiles/${k}.json`)), `缺少 tiles/${k}.json`).toBe(true);
    }
  });

  it('整圖重切後，索引與每個分區逐位元組匹配發行圖資', () => {
    const digest = () => createHash('sha256').update(JSON.stringify(fullJson)).digest('hex');
    const before = digest();
    const verify = (path: string, generated: unknown) => {
      const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex');
      expect(sha(JSON.stringify(generated)), path).toBe(sha(readFileSync(mapFilePath('range-a', path))));
    };
    for (let pass = 0; pass < 2; pass++) {
      const { index, tiles } = splitWorldIntoTiles(fullJson, indexJson.tileSize);
      expect(digest()).toBe(before);
      verify('index.json', index);
      for (const [k, tile] of tiles) verify(`tiles/${k}.json`, tile);
    }
  }, 30_000);

  it('所有分區檔的建築、行道樹、路燈、號誌桿總數與單一 world.json 完全相等(零遺漏、零重複)', () => {
    let bld = 0, trees = 0, lights = 0, signals = 0, scooters = 0, signs = 0, busStops = 0;
    for (const k of indexJson.tiles) {
      const t = readMapJson<WorldTileJson>('range-a', `tiles/${k}.json`);
      expect(tileKey(t.tx, t.tz)).toBe(k);
      bld += t.buildings.length;
      if (t.furniture) {
        trees += t.furniture.trees.length;
        lights += t.furniture.lights.length;
        signals += t.furniture.signals.length;
        scooters += t.furniture.scooters.length;
        signs += t.furniture.signs.length;
        busStops += t.furniture.busStops.length;
      }
    }
    expect(bld).toBe(fullJson.buildings.length);
    expect(trees).toBe(fullJson.furniture!.trees.length);
    expect(lights).toBe(fullJson.furniture!.lights.length);
    expect(signals).toBe(fullJson.furniture!.signals.length);
    expect(scooters).toBe(fullJson.furniture!.scooters.length);
    expect(signs).toBe(fullJson.furniture!.signs.length);
    expect(busStops).toBe(fullJson.furniture!.busStops.length);
  });

  it('只載入 index.json(尚未下載任何 Tile)時,全區知名地點的樓頂與路邊招牌座標與完整 world.json 100% 一致', () => {
    const fullWorld = decodeWorld(fullJson);
    const indexWorld = decodeWorld(indexJson);
    const roadIndex = new RoadIndex(indexWorld.roads);
    expect(computePlaceSignSpecs(indexWorld, roadIndex)).toEqual(computePlaceSignSpecs(fullWorld, roadIndex));
  });

  it('執行端 fetchWorld:開場只下載 index.json 與出生點周圍 Tile(少於全區總數),開車到遠處時由 TileStreamer 按需下載並卸載舊區', async () => {
    const fetchedUrls: string[] = [];
    const localFetch = (async (url: string) => {
      fetchedUrls.push(url);
      // url 格式:/map/range-a/<file>
      const rel = url.replace(/^\/map\/range-a\//, '');
      const fullPath = mapFilePath('range-a', rel);
      if (!existsSync(fullPath)) return { ok: false, status: 404 } as Response;
      return {
        ok: true,
        status: 200,
        json: async () => readMapJson('range-a', rel),
      } as Response;
    }) as unknown as typeof fetch;

    const world = await fetchWorld('range-a', {
      baseUrl: '/',
      envMapUrl: '',
      search: '',
      fetchFn: localFetch,
    });

    expect(world.tiles).toBeDefined();
    const initLoadedCount = world.tiles!.loaded.size;
    // 以實際格子矩形獨立核對，避免首批少載一個擦到出生圈邊緣的圖磚。
    const { x, z } = world.json.spawn;
    const near = [...world.chunks.values()].filter(c => distToChunk(c, x, z) <= 800);
    expect(near).toHaveLength(45);
    expect(initLoadedCount).toBe(6);
    expect(world.tiles!.loaded).toEqual(new Set(near.map(c => chunkTileKey(c.cx, c.cz))));
    expect(world.tiles!.available.size).toBe(indexJson.tiles.length);
    expect(fetchedUrls[0]).toBe('/map/range-a/index.json');
    expect(fetchedUrls).toContain('/map/range-a/elevation.json');
    expect(fetchedUrls.length).toBe(2 + initLoadedCount);

    // 搭配 ChunkStreamer 與 TileStreamer:出生點周圍的 250 m 格子都有完整建築可生成
    const loadedChunkMeshes = new Map<string, number>();
    const chunkStreamer = new ChunkStreamer(world, {
      onLoad: (src, m) => {
        expect(m.terrain?.index.length).toBeGreaterThan(0);
        loadedChunkMeshes.set(src.key, m.buildings.position.length);
      },
      onFurniture() {},
      onUnload: (src) => loadedChunkMeshes.delete(src.key),
    });
    const tileStreamer = new TileStreamer(
      world,
      { onChunksChanged: (keys) => chunkStreamer.invalidateChunks(keys) },
      { loadRadius: 1200, unloadRadius: 2200 },
    );

    chunkStreamer.loadAll(world.json.spawn.x, world.json.spawn.z);
    expect(chunkStreamer.loaded).toEqual(new Set(near.map(c => c.key)));
    for (const c of near) {
      expect(chunkStreamer.isReady(c.key, true)).toBe(true);
      expect(loadedChunkMeshes.get(c.key)).toBeGreaterThan(0);
    }

    // 車子瞬移到東側遠處(台中車站以東:x = 2600, z = 2500,離出生點 > 4.9 km)
    const farX = 2600, farZ = 2500;
    // 第 1 次 update:卸載出生點絕大多數舊 Tile,並發起東側新 Tile 的非同步下載
    const step1 = tileStreamer.update(farX, farZ);
    expect(step1.unloaded).toBeGreaterThanOrEqual(initLoadedCount - 1);
    expect(step1.pendingFetches).toBeGreaterThan(0);

    // 等待背景 fetch 完成
    await new Promise((r) => setTimeout(r, 20));

    // 模擬後續幾幀:每幀最多套用 1 個 Tile,接著由 ChunkStreamer 生成 3D 網格
    let appliedCount = 0;
    for (let frame = 0; frame < 20; frame++) {
      const ts = tileStreamer.update(farX, farZ);
      if (ts.applied) appliedCount++;
      chunkStreamer.update(farX, farZ, Infinity, !ts.applied);
    }
    expect(appliedCount).toBeGreaterThanOrEqual(4);
    expect([...loadedChunkMeshes.values()].filter((v) => v > 0).length).toBeGreaterThan(15);
  });
});

it('高速前探只使用閒置下載名額，忽略瞬移與身後的外圈', () => {
  const run = (start: number, end: number, keys: string[], maxConcurrent = 6) => {
    const world = {tiles: {
      tileSize: 1000, loaded: new Set<string>(), available: new Set(keys),
      fetchTile: () => new Promise(() => {}),
    }} as unknown as ConstructorParameters<typeof TileStreamer>[0];
    const stream = new TileStreamer(world, {}, { maxConcurrent });
    stream.update(start, 500);
    stream.update(end, 500);
    return [...stream.inFlight];
  };
  expect(run(699, 700, ['2_0'])).toEqual(['2_0']);
  expect(run(701, 700, ['2_0'])).toEqual([]);
  expect(run(100, 700, ['2_0'])).toEqual([]);
  expect(run(699, 700, ['2_0'], 1)).toEqual([]);
  expect(run(699, 700, ['1_0', '2_0'])).toEqual(['1_0']);
});

it('瞬移立即釋出下載名額，忽略取消後遲到的回應', async () => {
  const signals: AbortSignal[] = [];
  const finish: (() => void)[] = [];
  const world = { tiles: {
    tileSize: 1000, loaded: new Set(), available: new Set(['0_0','9_0']),
    fetchTile: (tx: number, tz: number, signal: AbortSignal) => new Promise(resolve => {
      signals.push(signal);
      finish.push(() => resolve({ tx, tz }));
    }),
  }} as unknown as ConstructorParameters<typeof TileStreamer>[0];
  const stream = new TileStreamer(world, {}, { maxConcurrent: 1 });
  for (const x of [500,9500,500]) stream.update(x,500);
  expect(signals.map(s => s.aborted)).toEqual([true,true,false]);
  finish[0]();
  await Promise.resolve();
  expect(stream.update(500,500,false)).toMatchObject({ pendingFetches: 1, queued: 0 });
});

it('分區索引缺失時，退回整圖只取一次地形', async () => {
  const requests: string[] = [];
  const world = await fetchWorld('m0', {
    fetchFn: async input => {
      requests.push(String(input));
      return String(input).endsWith('world.json')
        ? Response.json(readMapJson('m0')) : new Response(null,{status:404});
    },
  });
  expect(world.roads.length).toBeGreaterThan(0);
  expect(requests.filter(url=>url.endsWith('elevation.json'))).toHaveLength(1);
});

it('驗證發行圖磚並拒絕截斷的座標或街道物件', () => {
  if (!existsSync(mapFilePath('range-a','index.json'))) return;
  for (const key of readMapJson<WorldIndexJson>('range-a','index.json').tiles) {
    const tile = readMapJson<WorldTileJson>('range-a',`tiles/${key}.json`);
    expect(validTile(tile,...parseTileKey(key)),key).toBe(true);
    if (tile.furniture) {
      tile.furniture.signals.push(0);
      expect(validTile(tile,tile.tx,tile.tz)).toBe(false);
    }
  }
});
