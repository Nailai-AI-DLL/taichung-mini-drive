import { describe, expect, it } from 'vitest';
import { chunkTileKey, TileStreamer } from '../../src/map/tiles';
import { decodeWorld, type World } from '../../src/world/chunks';
import { ChunkStreamer, distToChunk } from '../../src/world/streamer';
import { FLAT_ELEVATION } from '../../src/world/surface';

function sampleWorld(): World {
  const world = decodeWorld({
    version: 2,
    meta: {
      area: 'test', chunkSize: 250, bounds: [-1000, -1000, 7000, 1000],
      origin: { e: 0, n: 0 }, originLonLat: [0, 0], osmTimestamp: '', builtAt: '', stats: {},
    },
    spawn: { x: 0, z: 0, headingDeg: 0, label: '' },
    roads: [{
      osmId: 1, name: '跨格橋面', nameEn: '', highway: 'trunk', oneway: true,
      width: 12, sidewalk: 0, widthFrom: 'default', elev: [85, 85], pts: [-3000, 50, 3000, 50],
    }],
    buildings: [{ id: 1, t: 0, h: 110, rings: [[250, 250, 350, 250, 350, 350, 250, 350]] }],
    areas: [], waterways: [], landmarks: [],
  });
  world.elevation = FLAT_ELEVATION;
  world.chunks.get('0,0')!.furniture.lights.push({ p: [17, 18], a: 0 });
  return world;
}

function nearby(world: World, x: number, radius: number) {
  return [...world.chunks.values()].filter(c => distToChunk(c, x, 0) <= radius).map(c => c.key);
}

describe('跨區移動與原地保留', () => {
  it('留給建模的幀仍可卸載、補送新請求，下次套磚以最新位置為準', async () => {
    const world = sampleWorld();
    const requested: number[] = [];
    world.tiles = {
      area: 'test', tileSize: 1000, available: new Set(['0_0', '1_0', '6_0']), loaded: new Set(['6_0']),
      fetchTile: async (tx, tz) => {
        requested.push(tx);
        return { tx, tz, buildings: [] };
      },
    };
    const tiles = new TileStreamer(world, {}, { loadRadius: 100, unloadRadius: 2000 });
    tiles.origin = { x: 6100, z: 100 };
    tiles.update(100, 100);
    await Promise.resolve();
    tiles.origin = null;
    expect(tiles.update(1500, 100, false)).toEqual({ applied: false, unloaded: 1, pendingFetches: 1, queued: 1 });
    expect(requested).toEqual([0, 1]);
    await Promise.resolve();
    expect(tiles.update(1500, 100).applied).toBe(true);
    expect(world.tiles.loaded).toEqual(new Set(['1_0']));
    expect(tiles.update(1500, 100).applied).toBe(true);
    expect(world.tiles.loaded).toEqual(new Set(['1_0', '0_0']));
  });

  it('圖磚同時抵達時，近格與街道物件不必等佇列排空，無待辦時仍可連續套磚', async () => {
    const world = sampleWorld();
    const requested: string[] = [];
    world.tiles = {
      area: 'test', tileSize: 1000, available: new Set(['-1_0', '0_-1', '0_0', '1_0']), loaded: new Set(),
      fetchTile: async (tx, tz) => {
        requested.push(tx + '_' + tz);
        return { tx, tz, buildings: [] };
      },
    };
    const events: string[] = [];
    const chunks = new ChunkStreamer(world, {
      onLoad: c => events.push('格 ' + c.key),
      onFurniture: c => events.push('街物 ' + c.key),
      onUnload() {},
    });
    const tiles = new TileStreamer(world, { onChunksChanged: keys => chunks.invalidateChunks(keys) });
    tiles.update(125, 125);
    await Promise.resolve();
    const tick = () => chunks.updateWithTiles(tiles, 125, 125, 0, 10);
    expect(tick().generated).toBe(0);
    expect(world.tiles.loaded).toEqual(new Set(['0_0']));
    expect(tick().generated).toBe(1);
    expect(events).toEqual(['格 0,0']);
    expect(world.tiles.loaded.size).toBe(1);
    expect(tick().furniturePending).toBe(1);
    expect(world.tiles.loaded.size).toBe(2);
    expect(tick().furniturePending).toBe(0);
    expect(events).toEqual(['格 0,0', '街物 0,0']);
    expect(world.tiles.loaded.size).toBe(2);
    tick();
    tick();
    expect(world.tiles.loaded).toEqual(world.tiles.available);
    expect(requested.length).toBe(4);
  });

  it('降落圈完整生成，遠景和先前排隊的遠處傢俱仍分幀完成', () => {
    const world = sampleWorld();
    let ticks = 0;
    const s = new ChunkStreamer(world, {
      onLoad(c, m) {
        ticks += 4;
        expect(m.terrain?.index.length).toBeGreaterThan(0);
        if (c.key === '0,0') expect(m.buildings.index.length).toBeGreaterThan(0);
      },
      onFurniture(c, f) {
        ticks += 4;
        if (c.key === '0,0') expect(f.furniture.index.length).toBeGreaterThan(0);
      },
      onUnload() {},
    }, undefined, () => ticks);
    s.update(625, 50, 0);
    expect(s.isReady('2,0')).toBe(true);
    const near = nearby(world, 0, 250);
    const distance = nearby(world, 0, 800);
    expect(s.prepareLanding(0, 0).generated).toBe(near.length);
    expect(near.every(key => s.isReady(key, true))).toBe(true);
    expect(s.isReady('2,0', true)).toBe(false);
    expect(s.prepareLanding(0, 0).ms).toBe(0);
    expect(s.update(0, 0).ms).toBe(4);
    expect(s.loaded.size).toBeLessThan(distance.length);
    for (let i = 0; i < 2 * distance.length; i++) s.update(0, 0);
    expect(distance.every(key => s.isReady(key, true))).toBe(true);
  });

  it('72 m/s 連續行駛 12 秒，每個物理步都具備前方一秒範圍的完整支撐', () => {
    const world = sampleWorld();
    let ticks = 0;
    const s = new ChunkStreamer(world, {
      onLoad: () => { ticks += 4; },
      onFurniture: () => { ticks += 4; },
      onUnload() {},
    }, undefined, () => ticks);
    s.prepareLanding(0, 0);
    for (let frame = 1; frame <= 720; frame++) {
      const x = frame * 72 / 60;
      expect(nearby(world, x, 72).every(key => s.isReady(key, true))).toBe(true);
      expect(s.update(x, 0).ms).toBeLessThanOrEqual(4);
    }
    expect(nearby(world, 864, 250).every(key => s.isReady(key, true))).toBe(true);
  });

  it('跨格高架不等 Tile，異動舊碰撞只在同一次替換時卸載', () => {
    const world = sampleWorld();
    const key = chunkTileKey(-1, 0);
    world.tiles = {
      area: 'test', tileSize: 1000, available: new Set([key]), loaded: new Set(),
      fetchTile: async () => { throw new Error('未下載分區'); },
    };
    const bridge = new Set<string>();
    const events: string[] = [];
    const s = new ChunkStreamer(world, {
      onLoad(c, m) {
        if (m.roadDeckCollision?.length) bridge.add(c.key);
        events.push('load ' + c.key);
      },
      onUnload(c) { events.push('unload ' + c.key); },
    });
    s.prepareLanding(0, 5);
    expect([...bridge]).toEqual(expect.arrayContaining(['-1,0', '0,0']));
    world.tiles.loaded.add(key);
    events.length = 0;
    s.invalidateChunks(['-1,0']);
    expect(s.loaded.has('-1,0')).toBe(true);
    expect(s.isReady('-1,0')).toBe(false);
    expect(events).toEqual([]);
    s.prepareLanding(0, 5);
    expect(events).toEqual(['unload -1,0', 'load -1,0']);
  });

  it('原地保留完整視野，取消只清除遠端，預載完成也無須重建核心格', () => {
    const world = sampleWorld();
    const s = new ChunkStreamer(world, { onLoad() {}, onFurniture() {}, onUnload() {} });
    s.loadAll(500, 0);
    const original = new Set(s.loaded);
    const key = chunkTileKey(-1, 0); // 原地向西 500 m，位於初始視距內
    world.tiles = {
      area: 'test', tileSize: 1000, available: new Set([key]), loaded: new Set([key]),
      fetchTile: async () => { throw new Error('原地不需重抓'); },
    };
    const tiles = new TileStreamer(world);
    const far = nearby(world, 6000, 350);
    for (const cancel of [true, false]) {
      tiles.origin = s.origin = { x: 500, z: 0, radius: s.opts.unloadRadius };
      tiles.update(6000, 0);
      expect(world.tiles.loaded.has(key)).toBe(true);
      s.update(6000, 0, Infinity, true, 350);
      expect(s.loaded).toEqual(new Set([...original, ...far]));
      tiles.origin = s.origin = null;
      expect(s.prepareLanding(cancel ? 500 : 6000, 0).generated).toBe(0);
      expect(s.loaded).toEqual(cancel ? original : new Set(far));
    }
  });
});
