import { describe, expect, it, vi } from 'vitest';
import { Mesh, Scene } from 'three';
import { KIND } from '../../src/config/buildings';
import { addChunkMeshes, removeChunkMeshes } from '../../src/render/scene';
import { streetGlow } from '../../src/render/street-glow';
import { buildChunk, colliderMeshes, planBuildings, type ChunkSrc } from '../../src/world/chunks';
import { alignDuplicateShopDoors, hiddenShells, visibleShops } from '../../src/world/gen/building-visibility';
import { FrontageIndex } from '../../src/world/gen/frontage';

type Building = ChunkSrc['buildings'][number];
const house = (id: number): Building => ({
  id,
  h: 12.8,
  t: KIND.House,
  s: true,
  rings: [
    [
      [30, 108],
      [42, 108],
      [42, 118],
      [30, 118],
    ],
  ],
  sharp: [true, true, true, true],
});
function cell(...buildings: Building[]): ChunkSrc {
  return {
    key: '0,0',
    cx: 0,
    cz: 0,
    rect: { minX: 0, minZ: 0, maxX: 250, maxZ: 250 },
    roads: [
      {
        pts: [
          [0, 100],
          [250, 100],
        ],
        width: 10,
        sidewalk: 2.5,
        curbs: [],
        highway: 'secondary',
      },
    ],
    areas: [],
    waterways: [],
    landmarks: [],
    buildings,
    street: { strips: [], medians: [], crosswalks: [], junctions: [] },
    furniture: { trees: [], treeKinds: [], signals: [], lights: [], scooters: [], signs: [], busStops: [] },
  };
}
describe('共址建物的繪圖索引', () => {
  it('旋轉起點或倒轉外環仍只畫一份，保留原碰撞與所有店面，圖層卸載時也移除燈光', () => {
    const a = house(100),
      b = house(200),
      c = house(300);
    const r = b.rings[0];
    r.push(r.shift()!);
    c.rings[0].reverse();
    const once = buildChunk(cell(a), false);
    const src = cell(b, a, c);
    const m = buildChunk(src, false);
    expect(src.buildings.map((b) => b.id)).toEqual([200, 100, 300]);
    expect(colliderMeshes(m)[0]).toBe(m.buildings);
    expect(m.buildings.index.length).toBe(once.buildings.index.length * 3);
    expect(m.buildingDrawIndex).toHaveLength(once.buildings.index.length);
    expect(m.buildingDrawIndex).toEqual(once.buildings.index.map((i) => i + once.buildings.position.length / 3));
    expect(m.shopfronts?.map((s) => s.id)).toEqual([200, 100, 300]);
    expect(m.visibleShops).toEqual(once.shopfronts);
    expect(m.roofProps).toEqual(once.roofProps);
    const scene = new Scene();
    const light = vi.spyOn(streetGlow(scene), 'setShops');
    const objects = addChunkMeshes(scene, m);
    const mesh = objects.find((o) => o.userData.solid) as Mesh;
    expect(mesh.geometry.index?.count).toBe(once.buildings.index.length + once.roofProps.index.length);
    expect(light).toHaveBeenCalledWith(objects, m.visibleShops);
    removeChunkMeshes(scene, objects);
    expect(light).toHaveBeenLastCalledWith(objects);
    expect(scene.children).toHaveLength(0);
    light.mockRestore();
  });
  it('共址矮樓和高樓都保留，只合併同一水平的橫招', () => {
    const low = house(101),
      high = { ...house(2), h: 16 };
    const m = buildChunk(cell(low, high), false);
    expect(m.buildingDrawIndex).toBeUndefined();
    expect(m.buildings.index.length).toBe(
      buildChunk(cell(low), false).buildings.index.length + buildChunk(cell(high), false).buildings.index.length,
    );
    expect(m.shopfronts).toHaveLength(2);
    expect(m.visibleShops?.[0].id).toBe(2);
    const [a, b] = m.shopfronts!;
    for (const replacement of [{ baseY: 0.01 }, { depth: 1.2 }, { openStart: true as const }, { bays: 2 }]) {
      expect(visibleShops([a, { ...b, ...replacement }])).toHaveLength(2);
    }
  });
  it('相同來源 id、相近輪廓、中庭、圓角、指定色、廟宇或用途不同的建築不合併', () => {
    const a = house(9);
    for (const b of [
      {
        ...a,
        rings: [
          [
            [30, 108],
            [42, 108],
            [42, 118.001],
            [30, 118],
          ],
        ],
      },
      {
        ...a,
        rings: [
          ...a.rings,
          [
            [33, 112],
            [35, 112],
            [35, 114],
            [33, 114],
          ],
        ],
      },
      { ...a, sharp: undefined },
      { ...a, col: [254, 254, 254] },
      { ...a, t: KIND.Low },
      { ...a, s: false },
    ] satisfies Building[])
      expect(buildChunk(cell(a, b), false).buildingDrawIndex).toBeUndefined();
    const temple = { ...a, t: KIND.Temple };
    expect(buildChunk(cell(temple, { ...temple, id: 20 }), false).buildingDrawIndex).toBeUndefined();
  });
  it('核對最終柱位、開口與地形基座，避免門廊預算與跨格連接影響顯示', () => {
    const c = cell(house(1), house(2));
    const plans = planBuildings(c.buildings, new FrontageIndex(c.roads, c.buildings));
    const second = plans[1],
      wall = second.plan.walls,
      front = wall.front!;
    expect(hiddenShells(plans)).toEqual(new Set([1]));
    wall.front = undefined;
    expect(hiddenShells(plans).size).toBe(0);
    wall.front = { ...front, left: { post: [30, 108.4], back: [30, 109.75] } };
    expect(hiddenShells(plans).size).toBe(0);
    wall.front = front;
    second.terrain = { minY: 0, maxY: 0.01 };
    expect(hiddenShells(plans).size).toBe(0);
  });
  it('已覆核的異高組只隱藏較矮的外殼，樓高、柱位或基座不再相合時保留原樣', () => {
    const a = { ...house(8029275904), s: false, h: 6.4 },
      b = { ...house(8029277184), s: false, h: 3.2 };
    for (const rows of [
      [a, b],
      [b, a],
    ]) {
      const c = cell(...rows);
      c.roads = [];
      const plans = planBuildings(c.buildings, new FrontageIndex(c.roads, c.buildings));
      expect(hiddenShells(plans)).toEqual(new Set([rows.indexOf(b)]));
      plans[0].terrain = { minY: 0, maxY: 0.05 };
      expect(hiddenShells(plans).size).toBe(0);
      plans[0].terrain = undefined;
      plans[1].plan.passages = [];
      expect(hiddenShells(plans).size).toBe(0);
    }
    expect(buildChunk(cell(a, { ...b, h: 3.25 }), false).buildingDrawIndex).toBeUndefined();
  });
  it('民權路兩份模型共用既有門缺，旋轉起點也能對準，排除跨棟柱位與不同道路', () => {
    const make = () => {
      const c = cell(house(8023138880), house(8023356992));
      const plans = planBuildings(c.buildings, new FrontageIndex(c.roads, c.buildings));
      const [a, b] = plans.map((p) => p.plan.walls);
      const r = b.rings[0];
      r.push(r.shift()!);
      a.front = { edge: 0, roadId: 898487486, shop: true, depth: 1.75, bays: 1, gap: 2 };
      b.front = undefined;
      return { a, b, plans };
    };
    const { a, b, plans } = make();
    alignDuplicateShopDoors(plans);
    expect(b.front!.edge).toBe(b.rings[0].length - 1);
    expect(b.rings[0][b.front!.edge]).toEqual(a.rings[0][0]);
    expect(hiddenShells(plans)).toEqual(new Set([1]));
    for (const change of [{ roadId: 123 }, { bays: 2 }, { left: { post: [30, 109], back: [30, 110] } }]) {
      const { a, b, plans } = make();
      Object.assign(a.front!, change);
      alignDuplicateShopDoors(plans);
      expect(b.front).toBeUndefined();
    }
  });
});
