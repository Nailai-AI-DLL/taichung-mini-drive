import R from '@dimforge/rapier3d-compat';
import { addStaticTrimesh } from '../../src/physics/world';
import { describe, expect, it } from 'vitest';
import { Ray, Vector3 } from 'three';
import { KIND } from '../../src/config/buildings';
import { buildChunk, buildingCode, colliderMeshes, decodeWorld, extrudeBuilding, planBuildings, type ChunkSrc } from '../../src/world/chunks';
import { FRONTAGE_LIMIT, FrontageIndex } from '../../src/world/gen/frontage';
import { CODE_DISTRICT, MeshBuilder, unpackBuildingCode } from '../../src/world/gen/mesh';
import type { Pt } from '../../src/world/gen/geom';
import { readMapJson } from '../helpers/load-map';

const box = (left: number, top: number, right: number, bottom: number): Pt[] => [[left, top], [right, top], [right, bottom], [left, bottom]];
const street = { pts: [[-60, 0], [90, 0]] as Pt[], width: 10, sidewalk: 2.5, osmId: 1234, curbs: [] };
const house = {
  id: 100, h: 12.8, t: KIND.House, s: true, rings: [box(0, 8, 12, 18)], sharp: [true, true, true, true],
};
const code = buildingCode(house.id, house.t, house.s);
function fixture(building = house) {
  const mb = new MeshBuilder({ wall: true });
  const index = new FrontageIndex([street], [building]);
  extrudeBuilding(mb, building, { id: building.id, baseY: -12, index });
  return { mb, index };
}

// 只打正面，逆向的三角形和沒有退縮的舊牆都會使測試失敗。
function firstSurface(mb: MeshBuilder, x: number, y: number) {
  const ray = new Ray(new Vector3(x, y, 0), new Vector3(0, 0, 1));
  const vert = (i: number) => new Vector3().fromArray(mb.pos, 3 * mb.idx[i]);
  let nearest = Infinity;
  for (let i = 0; i < mb.idx.length; i += 3) {
    const hit = ray.intersectTriangle(vert(i), vert(i + 1), vert(i + 2), true, new Vector3());
    if (hit) nearest = Math.min(nearest, hit.z);
  }
  return nearest;
}

describe('街道斷面與一樓騎樓', () => {
  it('一般車道有完整人行道時採深騎樓，已留退縮的街屋採淺門廊', () => {
    const index = new FrontageIndex([street]);
    expect(index.select(house.rings, code, house.h)).toMatchObject({ edge: 0, depth: 1.75, gap: 0.5, bays: 3, roadId: 1234 });
    expect(index.select([box(0, 10, 12, 20)], code, house.h)).toMatchObject({ depth: 1.55, gap: 2.5 });
    expect(index.select([box(0, 14, 12, 24)], code, house.h)).toBeUndefined();
  });

  it('加深後仍須完整落在外框內，不占用後牆、內院或重疊鄰棟', () => {
    const index = new FrontageIndex([street]);
    expect(index.select([box(0, 10, 12, 11.3)], code, house.h)?.depth).toBe(1.05);
    expect(index.select([box(0, 10, 12, 20), box(1, 11.4, 4, 13)], code, house.h)?.depth).toBe(1.05);
    const houses = [{ ...house, rings: [box(0, 10, 12, 20)] }, { ...house, id: 110, rings: [box(5, 11.4, 7, 18)] }];
    const streets = new FrontageIndex([street], houses);
    planBuildings(houses, streets);
    expect(streets.shopfronts[0].depth).toBe(1.05);
  });

  it('有限路段、高架、背向街牆、低附屬建物與廟宇不做店面騎樓', () => {
    const over = new FrontageIndex([{ ...street, elev: [8.5, 8.5] }]);
    expect(over.select(house.rings, code, house.h)).toBeUndefined();
    const index = new FrontageIndex([street]);
    expect(index.select([box(100, 8, 112, 18)], code, house.h)).toBeUndefined();
    expect(index.select(house.rings, code, 3.2)).toBeUndefined();
    expect(index.select(house.rings, buildingCode(1, KIND.Temple, true), 9.6)).toBeUndefined();
    expect(index.select(house.rings, buildingCode(1, KIND.Low, false), 9.6)).toBeUndefined();
    expect(index.select([box(-2, -18, 14, -8)], code, 9.6)?.edge).toBe(2);
  });

  it('另一排房屋擋住臨路方向、窄屋或內院進入預定開口時，保留完整牆體', () => {
    const blocked = new FrontageIndex([street], [{ rings: [box(-5, 5, 17, 7.7)] }]);
    expect(blocked.select(house.rings, code, house.h)).toBeUndefined();
    const index = new FrontageIndex([street]);
    expect(index.select([box(0, 8, 12, 9)], code, house.h)).toBeUndefined();
    expect(index.select([...house.rings, box(5, 8.9, 6, 12)], code, house.h)).toBeUndefined();
    expect(index.select([...house.rings, box(4, 11, 7, 13)], code, house.h)).toBeDefined();
  });

  it('內凹櫥窗、柱體與簷底共用實際建築碰撞面，外部不增加障礙', () => {
    const { mb, index } = fixture();
    expect(firstSurface(mb, 2, 1.1)).toBeCloseTo(9.75);
    expect(firstSurface(mb, 4, 1.1)).toBeCloseTo(8);
    expect(firstSurface(mb, 2, 3.5)).toBeCloseTo(8);
    expect(Math.min(...mb.pos.filter((_, i) => i % 3 === 2))).toBe(8);
    expect(mb.nor.filter((_, i) => i % 3 === 1)).toContain(-1);
    expect(mb.wall!.length).toBe(mb.pos.length);
    const reflected = mb.wall!.filter((v, i) => i % 3 === 0 && v < -3);
    expect(reflected.length).toBeGreaterThan(0);
    expect(Math.min(...reflected)).toBeGreaterThanOrEqual(-4);
    // 樣式位元由街區決定（0064），種類、店面與種子不變。
    expect(index.shopfronts[0].code % CODE_DISTRICT).toBe(code);
    expect(index.shopfronts).toEqual([{ id: 100, code: index.shopfronts[0].code, a: [0, 8], b: [12, 8], normal: [0, -1], baseY: -12, height: house.h, roadId: 1234, roadWidth: 10, depth: 1.75, bays: 3 }]);
  });

  it('外框繞向互換後，商店仍朝街面，內院與側牆不出現商店材質', () => {
    const { mb } = fixture({ ...house, rings: [[...house.rings[0]].reverse(), box(2, 12, 9, 16)] });
    expect(firstSurface(mb, 2, 1.1)).toBeCloseTo(9.75);
    for (let j = 0; j < mb.pos.length; j += 3) {
      if (mb.nor[j + 1] === 0 && unpackBuildingCode(mb.wall![j + 1]).shop) expect(mb.nor[j + 2]).toBe(-1);
    }
  });

  it('住宅有獨立退縮門廊，不發出商店招牌定位', () => {
    const { mb, index } = fixture({ ...house, s: false });
    expect(firstSurface(mb, 2, 1.1)).toBeCloseTo(8.68);
    expect(index.shopfronts).toHaveLength(0);
    expect(mb.wall!.some((v, i) => i % 3 === 0 && v < -3)).toBe(false);
    expect(mb.wall!.some((v, i) => i % 3 === 1 && unpackBuildingCode(v).shop)).toBe(false);
  });

  it('同一格有固定預算，重建時仍產生相同的街面', () => {
    const index = new FrontageIndex([street]);
    const fronts = Array.from({ length: 120 }, () => index.select(house.rings, code, house.h));
    expect(fronts.filter(Boolean)).toHaveLength(FRONTAGE_LIMIT);
    expect(fixture().mb.toArrays()).toEqual(fixture().mb.toArrays());
  });

  it('跨格參照可提供臨街斷面，坡地過陡則保留原牆，平地招牌與碰撞高度一致', () => {
    const map = decodeWorld(readMapJson('m0'));
    const c: ChunkSrc = { ...map.chunks.values().next().value!, buildings: [house], roads: [], frontageContext: [street] };
    const low = buildChunk(c, false, { sampleY: () => -19, sampleNormal: () => [0, 1, 0] });
    expect(low.shopfronts?.[0].baseY).toBe(-19);
    expect(colliderMeshes(low)).toContain(low.buildings);
    const steep = buildChunk(c, false, { sampleY: (x: number) => 0.2 * x, sampleNormal: () => [0, 1, 0] });
    expect(steep.shopfronts).toBeUndefined();
  });
});


const shop = (id: number, left: number, z = 10) =>
  ({ ...house, id, rings: [box(left, z, left + 12, z + 10)] });

function shops(batch: ChunkSrc['buildings'], roads = [street], slope = 0) {
  const index = new FrontageIndex(roads, batch);
  const mb = new MeshBuilder({ wall: true });
  const terrain = slope ? { sampleY: (x: number) => x * slope, sampleNormal: (): [number, number, number] => [0, 1, 0] } : undefined;
  for (const { bd, plan } of planBuildings(batch, index, terrain)) extrudeBuilding(mb, bd, plan);
  return { mb, fronts: index.shopfronts };
}

describe('同一街廓的共有壁', () => {
  it('三棟商店相接只開通內側兩處，膠囊穿過兩條共有壁，柱、後牆、外側和樓上仍可碰撞', async () => {
    await R.init();
    const { mb, fronts } = shops([shop(1, 0), shop(2, 12), shop(3, 24)]);
    expect(fronts.map(f => [!!f.openStart, !!f.openEnd])).toEqual([[false, true], [true, true], [true, false]]);
    expect(firstSurface(mb, 11.9, 1.1)).toBeCloseTo(10);
    expect(firstSurface(mb, 11.9, 3.5)).toBeCloseTo(10);
    expect(firstSurface(mb, 15, 1.1)).toBeCloseTo(11.55);
    const mesh = mb.toArrays();
    const world = new R.World({ x: 0, y: 0, z: 0 });
    try {
      addStaticTrimesh({ R, world }, mesh.position, mesh.index);
      world.step();
      const capsule = new R.Capsule(0.55, 0.30);
      const blocked = (x: number, y: number, z: number, dx: number, dz = 0) => !!world.castShape(
        { x, y, z }, { x: 0, y: 0, z: 0, w: 1 }, { x: dx, y: 0, z: dz }, capsule, 0, 1, true);
      expect(blocked(0.6, 0.9, 10.775, 34.8)).toBe(false);
      expect(blocked(35.4, 0.9, 10.775, -34.8)).toBe(false);
      expect(blocked(0.6, 0.9, 10.775, -1.2)).toBe(true);
      expect(blocked(35.4, 0.9, 10.775, 1.2)).toBe(true);
      expect(blocked(11.4, 0.9, 10.2, 1.2)).toBe(true);
      expect(blocked(11.9, 0.9, 10.9, 0, 1)).toBe(true);
      expect(blocked(11.4, 3.5, 10.9, 1.2)).toBe(true);
      const up = new R.Ray({ x: 12.1, y: 1, z: 10.8 }, { x: 0, y: 1, z: 0 });
      expect(world.castRay(up, 3, true)?.timeOfImpact).toBeCloseTo(1.32);
    } finally { world.free(); }
  });

  it('順序、反向外環與小高差不阻斷有效共有壁，不依賴 id 排序', () => {
    const a = shop(4, 0), b = shop(3, 12);
    b.rings[0].reverse();
    const { fronts } = shops([b, a], [street], 0.005);
    expect(fronts[0].openStart).toBe(true);
    expect(fronts[1].openEnd).toBe(true);
  });

  it('住宅、空隙、斜交、異路、高差、第三棟或未取得雙方預算時保留完整側牆', () => {
    const a = shop(1, 0), b = shop(2, 12);
    const noLink = (...args: Parameters<typeof shops>) =>
      expect(shops(...args).fronts.some(f => f.openStart || f.openEnd)).toBe(false);
    noLink([a, { ...b, s: false }]);
    noLink([a, shop(2, 12.1)]);
    noLink([a, { ...b, rings: [[[12, 10], [24, 10], [24, 20], [11.5, 20]]] }]);
    noLink([a, b], [{ ...street, pts: [[0, 0], [12, 0]] }, { ...street, osmId: 90, pts: [[12, 0], [30, 0]] }]);
    noLink([a, b], [street], 0.03);
    noLink([a, b, { ...shop(3, 12), rings: [box(11.9, 10.35, 12.1, 10.55)] }]);
    noLink([...Array.from({ length: FRONTAGE_LIMIT - 1 }, (_, i) => shop(i + 30, 49)), a, b]);
  });
});
