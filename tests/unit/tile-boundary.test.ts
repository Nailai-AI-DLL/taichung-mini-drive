import { describe, expect, it } from 'vitest';
import { applyWorldTile, ensureTerrainChunks, unloadWorldTile, type WorldTileJson } from '../../src/map/tiles';
import { buildChunk, decodeWorld, type ChunkSrc } from '../../src/world/chunks';
import { FLAT_ELEVATION } from '../../src/world/surface';

function fixture() {
  const world = decodeWorld(
    {
      version: 2,
      meta: {
        area: 'edge',
        chunkSize: 250,
        bounds: [-250, -250, 251, 250],
        origin: { e: 0, n: 0 },
        originLonLat: [0, 0],
        osmTimestamp: '',
        builtAt: '',
        stats: {},
      },
      spawn: { x: 0, z: 0, headingDeg: 0, label: '' },
      roads: [],
      buildings: [],
      areas: [],
      waterways: [],
      landmarks: [],
    },
    FLAT_ELEVATION,
  );
  ensureTerrainChunks(world);
  return world;
}

function tileFor(cx: number, cz: number): WorldTileJson {
  const x = cx * 2500 + 100,
    z = cz * 2500 + 100;
  return {
    tx: Math.floor(cx / 4),
    tz: Math.floor(cz / 4),
    buildings: [
      {
        id: 9,
        t: 1,
        h: 96,
        s: 1,
        rings: [[x, z, x + 100, z, x + 100, z + 100, x, z + 100]],
      },
    ],
  };
}

describe('圖磚外緣卸載', () => {
  it.each([
    [2, 0],
    [-2, 0],
    [0, 1],
    [0, -2],
  ])('圖框外的空格會移除，保留內部、只交疊 1 m 的地形格及碰撞 (%i,%i)', (x, z) => {
    const w = fixture(),
      tile = tileFor(x, z);
    const base = new Map(w.chunks),
      key = x + ',' + z;
    applyWorldTile(w, tile);
    expect(w.chunks.get(key)?.buildings).toHaveLength(1);
    const affected = unloadWorldTile(w, tile.tx, tile.tz);
    expect(affected).toContain(key);
    expect(w.chunks.has(key)).toBe(false);
    expect(w.chunks.size).toBe(base.size);
    for (const [k, c] of base) expect(w.chunks.get(k)).toBe(c);
    expect(buildChunk(w.chunks.get('1,0')!, false, w.elevation).terrain!.index.length).toBeGreaterThan(0);
  });
  it('鄰路可從骨架恢復時，重載的外框店面及碰撞位置相同', () => {
    const w = fixture(),
      t = tileFor(2, 0);
    const roads: ChunkSrc['roads'] = [
      {
        pts: [
          [490, 2],
          [560, 2],
        ],
        width: 10,
        sidewalk: 2.5,
        curbs: [],
      },
    ];
    w.frontageAtEmpty!.set('2,0', roads);
    applyWorldTile(w, t);
    const first = buildChunk(w.chunks.get('2,0')!, false, w.elevation);
    expect(first.shopfronts).toHaveLength(1);
    unloadWorldTile(w, 0, 0);
    expect(w.chunks.has('2,0')).toBe(false);
    expect(w.frontageAtEmpty!.get('2,0')).toBe(roads);
    applyWorldTile(w, t);
    const next = buildChunk(w.chunks.get('2,0')!, false, w.elevation);
    expect(next.shopfronts).toEqual(first.shopfronts);
    expect(next.buildings).toEqual(first.buildings);
  });
  it.each(['roads', 'frontageContext', 'pierContext'] as const)('外圍仍有 %s 參照時保留原物件', (layer) => {
    const w = fixture();
    applyWorldTile(w, tileFor(2, 0));
    const c = w.chunks.get('2,0')!;
    const roads: ChunkSrc['roads'] = [
      {
        pts: [
          [510, 2],
          [560, 2],
        ],
        width: 10,
        sidewalk: 2.5,
        curbs: [],
      },
    ];
    c[layer] = roads;
    unloadWorldTile(w, 0, 0);
    expect(w.chunks.get('2,0')).toBe(c);
    expect(c[layer]).toBe(roads);
    expect(c.buildings).toHaveLength(0);
  });
});
