import { describe, expect, it } from 'vitest';
import { Ray, Vector3 } from 'three';
import { KIND } from '../../src/config/buildings';
import { buildChunk, buildingCode, colliderMeshes, decodeWorld, extrudeBuilding, type ChunkSrc } from '../../src/world/chunks';
import { FRONTAGE_LIMIT, FrontageIndex } from '../../src/world/gen/frontage';
import { MeshBuilder, unpackBuildingCode } from '../../src/world/gen/mesh';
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
    expect(index.select([box(0, 10, 12, 20)], code, house.h)).toMatchObject({ depth: 1.05, gap: 2.5 });
    expect(index.select([box(0, 14, 12, 24)], code, house.h)).toBeUndefined();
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
    expect(index.shopfronts).toEqual([{ id: 100, code, a: [0, 8], b: [12, 8], normal: [0, -1], baseY: -12, roadId: 1234, depth: 1.75, bays: 3 }]);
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
