import { afterEach, describe, expect, it } from 'vitest';
import { furnitureShow, setFurnitureShow } from '../../src/config/furniture';
import { propsMode, setPropsMode } from '../../src/config/props';
import { buildChunk, buildFurniture, furnitureCollision, type ChunkSrc } from '../../src/world/chunks';
import { addStreetDetails } from '../../src/world/gen/street-details';
import { GLOW_CODE, MeshBuilder } from '../../src/world/gen/mesh';
import { terrainSurface } from '../../src/world/gen/terrain';
import type { ElevationSampler } from '../../src/world/surface';

const settings = { ...furnitureShow }, mode = propsMode();
afterEach(() => {
  setFurnitureShow(settings);
  setPropsMode(mode);
});

function block(): ChunkSrc {
  return {
    key: '0,0', cx: 0, cz: 0, rect: { minX: 0, minZ: 0, maxX: 250, maxZ: 250 },
    roads: [{ pts: [[0, 100], [250, 100]], width: 10, sidewalk: 3.5, curbs: [], highway: 'secondary' }],
    areas: [], waterways: [], buildings: [], landmarks: [],
    street: { strips: [], medians: [], crosswalks: [], junctions: [] },
    furniture: {
      trees: [[165, 106.2]], treeKinds: [1],
      signals: [{ p: [85, 105.7], a: -Math.PI / 2, arm: 4 }],
      lights: [{ p: [185, 106], a: -Math.PI / 2 }],
      scooters: [{ p: [40, 107.4], a: 0, n: 6, f: Math.PI / 2 }],
      signs: [{ p: [125, 109], a: -Math.PI / 2, y0: 3, y1: 6, c: 2 }],
      busStops: [{ p: [205, 106], a: -Math.PI / 2, shelter: false }],
    },
  };
}

function generate(c: ChunkSrc, surface?: ElevationSampler) {
  const mb = new MeshBuilder();
  const count = addStreetDetails(mb, c, 0.045, surface);
  return { count, mb };
}

describe('台灣路緣與街道設施', () => {
  it('紅線呼應公車站和號誌，黃線對應店面，停車格和樹穴留在路緣外。上表面朝上並可重現', () => {
    const c = block();
    const { mb, count } = generate(c);
    expect(count).toEqual({ red: 2, yellow: 1, stalls: 6, pits: 1 });
    expect(generate(c).mb.pos).toEqual(mb.pos);
    for (let i = 0; i < mb.pos.length; i += 3) {
      expect(mb.pos[i + 2]).toBeGreaterThan(105);
      expect(mb.pos[i + 2]).toBeLessThan(108.5);
    }
    for (let i = 0; i < mb.idx.length; i += 3) {
      const a = mb.idx[i] * 3, b = mb.idx[i + 1] * 3, d = mb.idx[i + 2] * 3;
      const p = mb.pos;
      expect((p[b + 2] - p[a + 2]) * (p[d] - p[a]) - (p[b] - p[a]) * (p[d + 2] - p[a + 2])).toBeGreaterThan(0);
    }
    const mesh = buildChunk(c, false);
    expect(mesh.roadMarks!.index.length).toBe(mb.idx.length);
    expect(mesh.roadDeck?.index.length ?? 0).toBe(0);
  });

  it('實際人行道比車道邊緣更外面時,紅黃線貼著真的路緣(0065)', () => {
    const c = block();
    c.furniture.scooters = [];
    c.furniture.trees = [];
    c.furniture.busStops = []; // 站旁的排水格柵不在路緣線上
    const at = (z: number[]) => [Math.min(...z), Math.max(...z)];
    const zs = () => generate(c).mb.pos.filter((_, i) => i % 3 === 2);
    const plain = at(zs());
    c.walks = [[[0, 107], [250, 107], [250, 109], [0, 109]]];
    const moved = at(zs());
    expect(plain[0]).toBeLessThan(105.2);
    expect(moved[0]).toBeGreaterThan(106.9);
    expect(moved[1]).toBeLessThan(107.3);
    // 車道邊緣已壓在人行道上時,不跑到建築側
    c.walks = [[[0, 104], [250, 104], [250, 107], [0, 107]]];
    expect(at(zs())).toEqual(plain);
  });

  it('不侵入橫交道路、斜向行穿線、路口外框及分隔島', () => {
    const c = block();
    c.roads.push({ pts: [[85, 5], [85, 245]], width: 14, sidewalk: 0, curbs: [] });
    c.street.crosswalks.push({ p: [418, 1000], v: 1450, u: 0, h: 85 });
    c.street.junctions.push([[164.5, 103], [170, 103], [170, 106], [164.5, 106]]);
    c.street.medians.push({ line: [[117, 105], [135, 105]], ws: [20, 20] });
    expect(generate(c).count).toEqual({ red: 1, yellow: 0, stalls: 0, pits: 0 });
    c.waterways.push({ pts: [[205, 90], [205, 130]], w: 18 });
    expect(generate(c).mb.idx).toHaveLength(0);
  });

  it('省略單向道路左側、橋梁、匝道、地下道、窄路及危險陡坡', () => {
    const c = block();
    for (const patch of [{ layer: 1 }, { layer: -1 }, { elev: [0.05, 4] }, { highway: 'primary_link' }, { highway: 'trunk' }, { width: 4 }, { sidewalk: 0 }]) {
      expect(generate({ ...c, roads: [{ ...c.roads[0], ...patch }] }).mb.idx).toHaveLength(0);
    }
    c.roads[0].oneway = true;
    c.roads[0].pts.reverse();
    expect(generate(c).mb.idx).toHaveLength(0);
    expect(generate(block(), { sampleY: x => x * 0.13, sampleNormal: () => [0, 1, 0] }).mb.idx).toHaveLength(0);
  });

  it('不在停車格旁重疊紅黃線或生成超出邊界的機車格，關閉樹與機車仍可見空格', () => {
    const c = block();
    c.furniture.signs[0].p = [42, 109];
    c.furniture.scooters.push({ p: [242, 107.4], a: 0, n: 9, f: 1.57 });
    setFurnitureShow({ trees: false, scooters: false });
    expect(generate(c).count).toEqual({ red: 2, yellow: 0, stalls: 6, pits: 0 });
    expect(buildFurniture(c).scooters).toHaveLength(0);
    expect(furnitureCollision(c).boxes).toHaveLength(0);
    c.roads[0].sidewalk = 1.9;
    expect(generate(c).count.stalls).toBe(0);
  });

  it('以樹幹碰撞半徑檢查格線外角，裁掉一個端格，保留其餘格線與機車中心', () => {
    const c = block();
    setFurnitureShow({ trees: true, scooters: true });
    const poses = buildFurniture(c).scooters;
    const row = furnitureCollision(c).boxes[0];
    c.furniture.trees[0] = [39.45, 108.38];
    const { count, mb } = generate(c);
    expect(count.stalls).toBe(5);
    expect(mb.pos[0]).toBeCloseTo(40.4);
    expect(count.red).toBe(2);
    expect(count.yellow).toBe(1);
    expect(buildFurniture(c).scooters).toEqual(poses);
    expect(furnitureCollision(c).boxes[0]).toEqual(row);
    for (let i = 1; i < 6; i++) expect(Math.abs(poses[4 * i] - 40 - 0.8 * i)).toBeLessThan(0.11);
    setFurnitureShow({ trees: true, scooters: false });
    expect(generate(c).mb.pos).toEqual(mb.pos);
    setFurnitureShow({ trees: false, scooters: false });
    expect(generate(c).count.stalls).toBe(6);
  });

  it('內側障礙保留最長連續段，窄於三格不畫。號誌、路燈及站牌也排除', () => {
    const c = block();
    c.furniture.lights[0].p = [41.6, 107.4];
    expect(generate(c).count.stalls).toBe(3);
    c.furniture.busStops[0].p = [44, 107.4];
    expect(generate(c).count.stalls).toBe(0);
    c.furniture.lights = [];
    c.furniture.signals[0].p = [40, 107.4];
    expect(generate(c).count.stalls).toBe(4);
  });

  it('旋轉車列仍在原格距上裁剪，稍離圓柱的相鄰格不受影響', () => {
    const c = block();
    c.roads[0].pts = [[100, 0], [100, 250]];
    c.furniture.scooters[0] = { p: [92.6, 40], a: Math.PI / 2, n: 6, f: Math.PI };
    c.furniture.lights[0].p = [93.79, 40];
    expect(generate(c).count.stalls).toBe(5);
    c.furniture.lights[0].p[0] = 93.82;
    expect(generate(c).count.stalls).toBe(6);
  });

  it('每格數量與三角形有上限，沒有資料線索就不加裝飾', () => {
    const c = block(), f = c.furniture;
    f.trees = []; f.signals = []; f.signs = []; f.scooters = []; f.busStops = [];
    expect(generate(c).mb.idx).toHaveLength(0);
    for (let i = 0; i < 15; i++) {
      const x = 15 + i * 15;
      f.signals.push({ p: [x, 105.7], a: -Math.PI / 2, arm: 4 });
      f.signs.push({ p: [x, 91], a: Math.PI / 2, y0: 3, y1: 6, c: 2 });
      f.scooters.push({ p: [x, 92.6], a: 0, n: 9, f: -1.57 });
      f.trees.push([x, 106.5]);
    }
    const { mb, count } = generate(c);
    expect(count).toEqual({ red: 6, yellow: 3, stalls: 18, pits: 8 });
    // 紅線 6 × 18、黃線 3 × 12、停車格 2 × 36、樹穴 8 × 10。
    expect(mb.idx.length / 3).toBeLessThanOrEqual(296);
  });

  it('沿物理地表貼合，號誌燈箱與懸臂整體平移，不隨坡面拉扯', () => {
    const c = block();
    const dtm: ElevationSampler = { sampleY: (x, z) => 2 + x * z / 3600, sampleNormal: () => [0, 1, 0] };
    const surface = terrainSurface(c.rect, dtm);
    const marks = buildChunk(c, false, dtm).roadMarks!.position;
    for (let i = 0; i < marks.length; i += 3) expect(marks[i + 1]).toBeCloseTo(surface.sampleY(marks[i], marks[i + 2]) + 0.045, 4);
    setPropsMode('gen');
    c.furniture.signs = []; c.furniture.busStops = []; c.furniture.trees = [];
    const flat = buildFurniture(c).furniture, draped = buildFurniture(c, dtm).furniture;
    expect(draped.index.length / 3).toBeLessThanOrEqual(58 + 114);
    const anchors = furnitureCollision(c, dtm).posts;
    expect(anchors.length).toBe(2);
    for (const anchor of anchors) expect(anchor.y).toBeCloseTo(surface.sampleY(anchor.x, anchor.z), 4);
    for (let i = 0; i < flat.position.length; i += 3) {
      const anchor = anchors[flat.position[i] > 120 ? 0 : 1];
      expect(draped.position[i + 1] - flat.position[i + 1]).toBeCloseTo(anchor.y!, 4);
    }
    const glowing = draped.wall!.filter((code, i) => i % 3 === 1 && code === GLOW_CODE);
    // 路燈一面 + 號誌雙面，各面只有一個亮燈。
    expect(glowing.length).toBe(4 + 2 * 8);
  });
});

it('站旁排水孔受入口保護，避開車道與路口', () => {
  const c = block();
  const normal = generate(c).mb;
  const protectedMesh = new MeshBuilder();
  addStreetDetails(protectedMesh, c, 0.045, undefined, [{
    id: 1, code: 0, a: [199,108], b: [211,108], depth: 3, bays: 3, normal: [0,-1], baseY: 0,
  }]);
  expect(normal.idx.length - protectedMesh.idx.length).toBe(14 * 3);
  for (let i = protectedMesh.pos.length; i < normal.pos.length; i += 3) {
    expect(normal.pos[i+2]).toBeGreaterThan(105.5);
    expect(normal.pos[i+2]).toBeLessThan(108.5);
  }
});

it('同側路燈配線與配電箱只加在一般道路，不改碰撞', () => {
  const c = block();
  c.roads[0].highway = 'residential';
  c.furniture.lights.push({p: [212,106], a: -Math.PI/2});
  const before = furnitureCollision(c);
  const withCable = buildFurniture(c).furniture;
  expect(furnitureCollision(c)).toEqual(before);
  c.roads[0].layer = 1;
  expect(withCable.index.length - buildFurniture(c).furniture.index.length).toBe(28*3);
});
