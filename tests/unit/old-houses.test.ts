import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { KIND, type BuildingKind } from '../../src/config/buildings';
import { DISTRICT, MIYAHARA_KEEP, OPERA_KEEP, districtAt, districtFacade, generalLook, tiledRoof } from '../../src/world/gen/district';
import { pointInPolygon, signedArea, type Pt } from '../../src/world/gen/geom';
import { FrontageIndex } from '../../src/world/gen/frontage';
import { buildChunk, decodeWorld, extrudeBuilding, planBuildings } from '../../src/world/chunks';
import { CODE_DISTRICT, MeshBuilder } from '../../src/world/gen/mesh';
import { addRoofProps, TILE_CODE } from '../../src/world/gen/roof-props';
import { buildingUse } from '../../src/world/gen/market-streets';
import { oldStructure } from '../../tools/map-build/lib/gov-buildings';

const WALL: [number, number, number] = [200, 200, 200];
const DAYUAN: Pt = [6625, 2625], NANTUN: Pt = [-2125, 3125], ORDINARY: Pt = [4300, -700];
const OLD = [DISTRICT.brick, DISTRICT.plaster] as number[];
const rect = (w: number, d: number): Pt[] => [[0, 0], [w, 0], [w, d], [0, d]];
const look = (p: Pt, id: number, old?: 1 | 2, h = 3.2, kind: BuildingKind = KIND.House) => districtFacade(p, kind, h, id, WALL, false, old)?.style;

test('地圖欄位只記木造與磚造，解碼後保留', () => {
  expect(['', '1', '2', '3', '4', '5'].map(oldStructure)).toEqual([{}, { m: 1 }, { m: 2 }, {}, {}, {}]);
  expect(buildingUse({ t: KIND.House, h: 32, m: 2 }, rect(9, 7)).old).toBe(2);
  expect(buildingUse({ t: KIND.House, h: 32, s: 1, m: 1 }, rect(9, 7)).old).toBe(1);
  expect('old' in buildingUse({ t: KIND.House, h: 32 }, rect(9, 7))).toBe(false);
});

test('磚造老屋紅磚與灰泥約各半，木造用老宿舍外觀', () => {
  let brick = 0, n = 0;
  for (let i = 0; i < 6000; i++) {
    const s = look([4300 + (i % 80) * 61, -700 + Math.floor(i / 80) * 61], i * 64 + 8e9, 2)!;
    expect(OLD).toContain(s);
    n++;
    if (s === DISTRICT.brick) brick++;
  }
  expect(Math.abs(brick / n - 0.5)).toBeLessThan(0.05);
  for (const p of [DAYUAN, NANTUN]) expect(OLD).toContain(look(p, 77, 2));
  expect(look(DAYUAN, 77, 1)).toBe(DISTRICT.dorm);
});

test('中區、逢甲、歌劇院與宮原眼科周邊，以及學校廟宇，不因結構欄位改變', () => {
  const kept: Pt[] = [[2070, 2730], [-1460, -1310], [OPERA_KEEP.x + 60, OPERA_KEEP.z], [MIYAHARA_KEEP.x, MIYAHARA_KEEP.z]];
  for (const p of kept) for (let id = 0; id < 200; id++) for (const h of [3.2, 6.4])
    expect(districtFacade(p, KIND.House, h, id, WALL, id % 2 > 0, 2)).toEqual(districtFacade(p, KIND.House, h, id, WALL, id % 2 > 0));
  for (const k of [KIND.School, KIND.Temple, KIND.Public]) expect(OLD).not.toContain(districtFacade(DAYUAN, k, 6.4, 5, WALL, false, 2)?.style);
  expect(OLD).not.toContain(look(DAYUAN, 5, 2, 16));
  expect(OLD).not.toContain(look(DAYUAN, 5));
});

test('混凝土透天依樓層分配：矮房偏老式，三層以上才常見新式', () => {
  const share = (h: number, style: number) => {
    let hit = 0;
    for (let i = 0; i < 4000; i++) hit += +(generalLook([ORDINARY[0] + (i % 60) * 97, ORDINARY[1] + Math.floor(i / 60) * 97], KIND.House, h, i)!.style === style);
    return hit / 4000;
  };
  expect(share(6.4, DISTRICT.modern)).toBeLessThan(0.08);
  expect(share(12.8, DISTRICT.modern)).toBeGreaterThan(0.2);
  expect(share(6.4, DISTRICT.eave)).toBeGreaterThan(0.3);
  expect(share(12.8, DISTRICT.eave)).toBeLessThan(0.09);
});

test('斜瓦頂只給接近矩形、大小合理的老屋，面數少且不低於牆頂太多', () => {
  const ids = Array.from({ length: 400 }, (_, i) => i);
  const some = ids.filter(id => tiledRoof(DISTRICT.brick, rect(12, 8), id));
  expect(some.length).toBeGreaterThan(200);
  expect(some.length).toBeLessThan(300);
  const l: Pt[] = [[0, 0], [12, 0], [12, 4], [4, 4], [4, 12], [0, 12]];
  for (const id of ids) {
    expect(tiledRoof(DISTRICT.brick, l, id)).toBe(false);
    expect(tiledRoof(DISTRICT.brick, rect(16, 4.5), id)).toBe(false);
    expect(tiledRoof(DISTRICT.brick, rect(30, 20), id)).toBe(false);
    expect(tiledRoof(DISTRICT.grille, rect(12, 8), id)).toBe(false);
  }
  const m = new MeshBuilder();
  addRoofProps(m, { ring: rect(12, 8), y: 3.2 }, KIND.House, 1, some[0], { wall: WALL, shed: [WALL], tank: WALL, roof: WALL }, DISTRICT.brick);
  const { position, index } = m.toArrays();
  const ys = Array.from(position).filter((_, i) => i % 3 === 1);
  expect(Math.max(...ys)).toBeCloseTo(5.2, 1);
  expect(Math.min(...ys)).toBeGreaterThan(2.9);
  expect(index.length / 3).toBeLessThanOrEqual(16);
});

test('中區北側漸變帶不分樓層，維持 0067 之前的比例', () => {
  for (let id = 0; id < 1500; id++) {
    const p: Pt = [1700 + (id % 38) * 20, 1935 + (id % 9) * 19];
    if (districtAt(p)?.zone.id !== DISTRICT.central) continue;
    const low = districtFacade(p, KIND.House, 6.4, id, WALL), high = districtFacade(p, KIND.House, 12.8, id, WALL);
    expect(low).toEqual(high);
    expect(districtFacade(p, KIND.House, 6.4, id, WALL, false, 2)).toEqual(low);
  }
  // 固定一組結果，比例一改就會發現。
  const n = Array.from({ length: 4000 }, (_, id) => generalLook([id * 97, 1950], KIND.House, 6.4, id, true)!.style);
  const share = (s: number) => n.filter(v => v === s).length / n.length;
  expect(share(DISTRICT.grille)).toBeCloseTo(0.34, 1);
  expect(share(DISTRICT.modern)).toBeCloseTo(0.2, 1);
});

test('瓦面座標：坡距在屋脊為 0、屋簷為斜長，u 沿屋脊；紅磚山牆才帶磚紋代碼；店面屋簷不外伸', () => {
  const id = Array.from({ length: 50 }, (_, i) => i).find(i => tiledRoof(DISTRICT.brick, rect(12, 8), i))!;
  const draw = (style: number, shop: boolean) => {
    const m = new MeshBuilder({ wall: true });
    addRoofProps(m, { ring: rect(12, 8), y: 3.2 }, KIND.House, 1, id, { wall: WALL, shed: [WALL], tank: WALL, roof: WALL }, style, shop);
    return m.toArrays();
  };
  for (const [shop, eave] of [[false, 0.32], [true, 0.06]] as const) {
    const a = draw(DISTRICT.brick, shop);
    let tiles = 0;
    for (let i = 0; i < a.position.length / 3; i++) {
      if (a.wall![i * 3 + 1] !== TILE_CODE || a.normal[i * 3 + 1] < 0.5) continue;
      tiles++;
      const [x, , z] = a.position.slice(i * 3), run = Math.abs(z - 4);
      expect(a.wall![i * 3 + 2]).toBeCloseTo(run * Math.hypot(1, 0.5), 3);
      // 同一片坡面的四個頂點，u 的差要等於沿屋脊的距離。
      const first = i - (tiles - 1) % 4;
      expect(Math.abs(a.wall![i * 3] - a.wall![first * 3])).toBeCloseTo(Math.abs(x - a.position[first * 3]), 3);
      expect(Math.max(-x, x - 12)).toBeCloseTo(eave, 3);
    }
    expect(tiles).toBe(8);
  }
  const gable = (style: number) => { const a = draw(style, false); return Array.from({ length: a.position.length / 3 }, (_, i) => i).filter(i => Math.abs(a.normal[i * 3 + 1]) < 0.1).map(i => a.wall![i * 3 + 1]); };
  expect(new Set(gable(DISTRICT.brick))).toEqual(new Set([TILE_CODE]));
  expect(new Set(gable(DISTRICT.plaster))).toEqual(new Set([0]));
});

const MAP = join(process.cwd(), 'public/map/range-a');
test.skipIf(!existsSync(join(MAP, 'world.json')))('實際地圖：老屋從圖資一路接到樣式，瓦頂不懸空，老屋沒有女兒牆', () => {
  const json = JSON.parse(readFileSync(join(MAP, 'world.json'), 'utf8'));
  expect(json.buildings.filter((b: { m?: number }) => b.m === 2).length).toBeGreaterThan(20000);
  const world = decodeWorld(json);
  let brick = 0, plaster = 0, tiled = 0, worst = 0, lowest = 0, holes = 0, triangles = 0, backwards = 0, inward = 0, bare = 0, shops = 0, shopEave = 0;
  for (const c of world.chunks.values()) for (const { bd, plan } of planBuildings(c.buildings.filter(b => b.old === 2), new FrontageIndex([], []))) {
    const style = Math.floor(plan.code / CODE_DISTRICT);
    if (!OLD.includes(style)) continue;
    if (style === DISTRICT.brick) brick++; else plaster++;
    if (bd.rings.length > 1) continue;
    const ring = plan.walls.rings[0];
    if (tiledRoof(style, ring, bd.id)) {
      tiled++;
      const m = new MeshBuilder({ wall: true });
      addRoofProps(m, { ring, y: bd.h }, bd.t, bd.h / 3.2, bd.id, { wall: WALL, shed: [WALL], tank: WALL, roof: WALL }, style, bd.s);
      triangles += m.idx.length / 3;
      let far = 0, low = Infinity;
      for (let i = 0; i < m.pos.length; i += 3) {
        const p: Pt = [m.pos[i], m.pos[i + 2]];
        low = Math.min(low, m.pos[i + 1] - bd.h);
        if (!pointInPolygon(p, ring)) far = Math.max(far, Math.min(...ring.map((s, k) => segment(p, s, ring[(k + 1) % ring.length]))));
      }
      worst = Math.max(worst, far);
      lowest = Math.min(lowest, low);
      // 坡面的水平投影面積不能小於房子本身，否則屋頂有破洞。
      let cover = 0;
      for (let i = 0; i < m.idx.length; i += 3) {
        const [a, b, c] = [m.idx[i], m.idx[i + 1], m.idx[i + 2]].map(v => v * 3);
        if (m.nor[a + 1] < 0.5) continue;
        cover += Math.abs((m.pos[b] - m.pos[a]) * (m.pos[c + 2] - m.pos[a + 2]) - (m.pos[c] - m.pos[a]) * (m.pos[b + 2] - m.pos[a + 2])) / 2;
      }
      if (cover < signedArea(ring) - 0.05) holes++;
      // 材質只畫正面：每片的繞向要和法向同側，補牆的法向要朝屋外，坡面底下要有朝下的面。
      let below = 0;
      for (let i = 0; i < m.idx.length; i += 3) {
        const [a, b, c] = [m.idx[i], m.idx[i + 1], m.idx[i + 2]].map(v => v * 3), P = m.pos, N = m.nor;
        const u = [0, 1, 2].map(k => P[b + k] - P[a + k]), v = [0, 1, 2].map(k => P[c + k] - P[a + k]);
        const g = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        if (Math.hypot(...g) < 1e-4) continue;
        if (g[0] * N[a] + g[1] * N[a + 1] + g[2] * N[a + 2] <= 0) backwards++;
        if (N[a + 1] < -0.5) below += Math.abs(g[1]) / 2;
        // 外框有近乎重疊的點時會有極窄的牆片，取樣點分不出內外，略過。
        const wide = Math.max(Math.hypot(u[0], u[2]), Math.hypot(v[0], v[2]));
        if (Math.abs(N[a + 1]) < 0.1 && wide > 0.05) {
          const x = (P[a] + P[b] + P[c]) / 3, z = (P[a + 2] + P[b + 2] + P[c + 2]) / 3;
          if (pointInPolygon([x + N[a] * 0.01, z + N[a + 2] * 0.01], ring) || !pointInPolygon([x - N[a] * 0.01, z - N[a + 2] * 0.01], ring)) inward++;
        }
      }
      if (Math.abs(below - cover) > 0.05) bare++;
      if (bd.s && shops++ < 12) {
        // 經過整格建構後，店面的屋簷仍然不外伸。
        const roof = buildChunk({ ...c, buildings: [bd] }).roofProps;
        for (let i = 0; i < roof.position.length; i += 3) {
          if (roof.wall![i + 1] !== TILE_CODE || roof.normal[i + 1] < 0.5) continue;
          const p: Pt = [roof.position[i], roof.position[i + 2]];
          if (!pointInPolygon(p, ring)) shopEave = Math.max(shopEave, Math.min(...ring.map((s, k) => segment(p, s, ring[(k + 1) % ring.length]))));
        }
      }
    }
    if (tiled % 50 === 0) {
      const m = new MeshBuilder({ wall: true });
      extrudeBuilding(m, bd);
      let top = 0;
      for (let i = 1; i < m.pos.length; i += 3) top = Math.max(top, m.pos[i]);
      expect(top).toBeCloseTo(bd.h, 3);
    }
  }
  expect(brick).toBeGreaterThan(8000);
  expect(plaster).toBeGreaterThan(8000);
  expect(tiled).toBeGreaterThan(6000);
  expect(worst).toBeLessThan(0.55);
  expect(lowest).toBeGreaterThan(-0.6);
  expect({ holes, backwards, inward, bare }).toEqual({ holes: 0, backwards: 0, inward: 0, bare: 0 });
  expect(shops).toBeGreaterThan(200);
  expect(shopEave).toBeGreaterThan(0.03);
  expect(shopEave).toBeLessThan(0.12);
  expect(triangles / tiled).toBeLessThan(110);
  if (process.env.SHOW) console.log({ brick, plaster, tiled, worst, lowest, holes, avg: triangles / tiled });
}, 60000);

function segment(p: Pt, s: Pt, e: Pt) {
  const dx = e[0] - s[0], dz = e[1] - s[1], t = Math.max(0, Math.min(1, ((p[0] - s[0]) * dx + (p[1] - s[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p[0] - s[0] - t * dx, p[1] - s[1] - t * dz);
}
