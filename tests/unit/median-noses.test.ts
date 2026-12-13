import { describe, expect, it } from 'vitest';
import { hexToRgb } from '../../src/config/palette';
import { buildChunk, type ChunkSrc } from '../../src/world/chunks';
import { type Pt } from '../../src/world/gen/geom';
import { addMedianNoses, MEDIAN_NOSE_BASE } from '../../src/world/gen/median-noses';
import { MeshBuilder } from '../../src/world/gen/mesh';
import { FLAT_ELEVATION } from '../../src/world/surface';

function block(): ChunkSrc {
  const line: Pt[] = Array.from({ length: 31 }, (_, i) => [100 + i, 100]);
  return {
    key: '0,0',
    cx: 0,
    cz: 0,
    rect: { minX: 0, minZ: 0, maxX: 250, maxZ: 250 },
    roads: [90, 140].map((x) => ({
      pts: [
        [x, 80],
        [x, 120],
      ],
      width: 8,
      sidewalk: 1,
      curbs: [],
    })),
    street: { medians: [{ line, ws: line.map(() => 20) }], strips: [], junctions: [], crosswalks: [] },
    furniture: { trees: [], treeKinds: [], signals: [], lights: [], scooters: [], signs: [], busStops: [] },
    areas: [],
    waterways: [],
    buildings: [],
    landmarks: [],
  };
}
function make(c: ChunkSrc, road = new MeshBuilder()) {
  const m = new MeshBuilder();
  const noses = addMedianNoses(m, c, road, 0.045);
  return { m, noses };
}

describe('分隔島端部黃黑導引', () => {
  it('兩端各有一組朝路口的導引與反光片，全部在島上且頂面向上', () => {
    const c = block(),
      { m, noses } = make(c);
    expect(noses.map((n) => n.dir[0])).toEqual([1, -1]);
    expect(m.vertexCount).toBe(2 * 44);
    expect(m.idx.length / 3).toBe(2 * 22);
    expect(m.pos).toEqual(make(c).m.pos);
    expect(m.col.slice(0, 12)).toEqual(Array(4).fill(hexToRgb(MEDIAN_NOSE_BASE)).flat());
    for (let i = 0; i < m.pos.length; i += 3) {
      expect(m.pos[i]).toBeGreaterThan(100);
      expect(m.pos[i]).toBeLessThan(130);
      expect(Math.abs(m.pos[i + 2] - 100)).toBeLessThan(1);
    }
    for (let i = 0; i < m.idx.length; i += 3) expect(m.isUpward(m.idx[i], m.idx[i + 1], m.idx[i + 2])).toBe(true);
  });

  it('整合原有標線批次，地形只套用一次，柏油和碰撞網格不變', () => {
    const c = block(),
      terrain = { ...FLAT_ELEVATION, sampleY: (x: number) => x * 0.005 };
    const mesh = buildChunk(c, false, terrain),
      m = mesh.roadMarks!;
    const base = hexToRgb(MEDIAN_NOSE_BASE);
    const tips = [];
    for (let i = 0; i < m.color.length; i += 3)
      if (base.every((v, j) => v === m.color[i + j])) {
        tips.push(i);
        expect(m.position[i + 1]).toBeCloseTo(terrain.sampleY(m.position[i]) + 0.053, 5);
      }
    expect(tips).toHaveLength(8);
    c.street.medians = [];
    const clean = buildChunk(c, false, terrain);
    expect(mesh.roadSurface).toEqual(clean.roadSurface);
    expect(mesh.terrain).toEqual(clean.terrain);
    expect(mesh.roadBarrier).toEqual(clean.roadBarrier);
    expect(mesh.roadDeckCollision).toEqual(clean.roadDeckCollision);
  });

  it('端點沒有相鄰路口、島太窄或太短、彎折或碰到格界均不補畫', () => {
    const c = block(),
      md = c.street.medians[0];
    c.roads = [];
    expect(make(c).noses).toHaveLength(0);
    c.roads = block().roads;
    md.ws.fill(8);
    expect(make(c).noses).toHaveLength(0);
    md.ws.fill(20);
    c.rect.minX = 95;
    expect(make(c).noses.map((n) => n.dir[0])).toEqual([-1]);
    c.rect.minX = 0;
    md.line[1] = [101, 102];
    expect(make(c).noses.map((n) => n.dir[0])).toEqual([-1]);
    md.line = md.line.slice(0, 5);
    md.ws = md.ws.slice(0, 5);
    expect(make(c).noses).toHaveLength(0);
  });

  it('柏油三角形只穿過邊角也避讓，整塊被路口覆蓋同樣避讓', () => {
    const road = new MeshBuilder();
    road.flatPolygon(
      [
        [100.1, 100.8],
        [100.3, 102],
        [99, 102],
      ],
      0.03,
      [1, 2, 3],
    );
    expect(make(block(), road).noses.map((n) => n.dir[0])).toEqual([-1]);
    road.flatPolygon(
      [
        [115, 90],
        [145, 90],
        [130, 120],
      ],
      0.03,
      [1, 2, 3],
    );
    expect(make(block(), road).noses).toHaveLength(0);
  });

  function rampCase() {
    const c = block();
    const ramp = {
      osmId: 123,
      pts: [
        [101, 70],
        [101, 130],
      ] as Pt[],
      elev: [8.5, 8.5],
      width: 5.5,
      highway: 'trunk_link',
      oneway: true,
    };
    c.elevatedContext = [ramp];
    c.roads.push({ ...ramp, curbs: [], sidewalk: 0 });
    const surface = { ...FLAT_ELEVATION, sampleY: () => 30 };
    const bridge = { deck: new MeshBuilder(), structure: new MeshBuilder(), trim: new MeshBuilder() };
    function slab(m: MeshBuilder, h: number, x = 101) {
      m.flatPolygon(
        [
          [x - 2, 98],
          [x + 2, 98],
          [x + 2, 102],
          [x - 2, 102],
        ],
        h,
        [0, 0, 0],
      );
    }
    slab(bridge.deck, 38.5);
    const run = () =>
      addMedianNoses(new MeshBuilder(), c, new MeshBuilder(), 0.045, surface, bridge).map((n) => n.dir[0]);
    return { c, bridge, run, slab };
  }

  it('高架匝道只在俯視投影重疊時，保留有實際淨空的地面島頭', () => {
    const { c, run, bridge, slab } = rampCase();
    slab(bridge.structure, 37.55);
    expect(run()).toEqual([1, -1]);
    // 只有鄰格高程，沒有本格對應網格。
    c.roads.pop();
    expect(run()).toEqual([-1]);
  });

  it('以貼地後的高度檢查低橋、橋墩與飾板，包含只擦到保護區邊緣的面', () => {
    for (const part of ['deck', 'structure', 'trim'] as const) {
      const { run, bridge, slab } = rampCase();
      // 島頭沿 x 延伸至 102.12，面從 102.50 開始，仍落在外側 0.5 m 內。
      slab(bridge[part], 33.3, 104.5);
      expect(run()).toEqual([-1]);
    }
    const { run, bridge } = rampCase();
    bridge.deck.idx.length = 0;
    expect(run()).toEqual([-1]);
  });

  it('遇到不完整或無法驗證的匝道高程不補畫，其他橋面仍避讓', () => {
    const { c, run } = rampCase();
    const local = c.roads.at(-1)!;
    local.elev = [8.5, NaN];
    expect(run()).toEqual([-1]);
    local.elev = [8.5];
    expect(run()).toEqual([-1]);
    local.elev = [8.5, 8.5];
    local.highway = 'trunk';
    expect(run()).toEqual([-1]);
  });

  it('裁切後貼地的匝道不能借用同格其他橋面通過檢查', () => {
    const { c, run } = rampCase();
    c.roads.at(-1)!.elev = [0, 0.05];
    expect(run()).toEqual([-1]);
  });

  it('保護橋面、明渠、水面、斑馬線和街道物件', () => {
    const cases: ((c: ChunkSrc) => void)[] = [
      (c) =>
        c.roads.push({
          ...c.roads[0],
          name: '測試橋',
          pts: [
            [101, 70],
            [101, 130],
          ],
        }),
      (c) =>
        c.roads.push({
          ...c.roads[0],
          elev: [8, 8],
          pts: [
            [101, 70],
            [101, 130],
          ],
        }),
      (c) =>
        c.waterways.push({
          w: 3,
          pts: [
            [104, 75],
            [104, 130],
          ],
        }),
      (c) =>
        c.areas.push({
          k: 2,
          ring: [
            [96, 92],
            [104, 92],
            [104, 110],
            [96, 110],
          ],
        }),
      (c) => c.street.crosswalks.push({ p: [1000, 1000], u: 0, v: 1571, h: 40 }),
      (c) => c.furniture.trees.push([101, 100]),
      (c) => c.furniture.signals.push({ p: [101, 100], a: 0, arm: 4 }),
      (c) => (c.furniture.viaduct = { piers: [{ p: [101, 100], a: 0 }], spans: [], stations: [] }),
    ];
    for (const mutate of cases) {
      const c = block();
      mutate(c);
      expect(make(c).noses.map((n) => n.dir[0])).toEqual([-1]);
    }
    const steep = { ...FLAT_ELEVATION, sampleY: (x: number) => 0.25 * x };
    expect(addMedianNoses(new MeshBuilder(), block(), new MeshBuilder(), 0.045, steep)).toHaveLength(0);
  });
});
