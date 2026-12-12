import { expect, it } from 'vitest';
import { addGroundPatch } from '../../src/world/gen/ground-patches';
import { MeshBuilder } from '../../src/world/gen/mesh';
import { terrainSurface, TERRAIN_CHUNK_DIVS } from '../../src/world/gen/terrain';
import type { Pt, Rect } from '../../src/world/gen/geom';
import type { ElevationSampler } from '../../src/world/surface';

const rgb: [number, number, number] = [65, 170, 87];
const layer = 0.024;
const box = (x: number, z: number, X: number, Z: number): Pt[] => [[x,z], [X,z], [X,Z], [x,Z]];
const rect = { minX: 0, minZ: 0, maxX: 250, maxZ: 250 };
const elevation: ElevationSampler = {
  sampleY: (x, z) => 8 * Math.sin(x / 12 + z / 15) + 4 * Math.cos(z / 8),
  sampleNormal: () => [0,1,0],
};

function check(m: MeshBuilder, r: Rect, surface?: ElevationSampler) {
  const { position: p, index } = m.toArrays();
  let area = 0, maxError = 0;
  const seam = new Set<string>();
  for (let i = 0; i < p.length; i += 3) {
    const x = p[i], z = p[i+2];
    if (x < r.minX || x > r.maxX || z < r.minZ || z > r.maxZ) throw Error('跨格頂點');
    if (x === 250) seam.add(z + ',' + p[i+1]);
  }
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i]*3, b = index[i+1]*3, c = index[i+2]*3;
    const cross = (p[b+2]-p[a+2])*(p[c]-p[a]) - (p[b]-p[a])*(p[c+2]-p[a+2]);
    if (!(cross > 0)) throw Error('反面或退化');
    area += cross / 2;
    // 不能只檢查頂點。邊中點與重心能辨識跨過地形折線的三角形。
    for (const [u,v,w] of [[a,b,c],[a,b],[b,c],[c,a],[a,a]]) {
      const avg = (k: number) => w === undefined ? (p[u+k]+p[v+k])/2 : (p[u+k]+p[v+k]+p[w+k])/3;
      maxError = Math.max(maxError, Math.abs(avg(1) - layer - (surface?.sampleY(avg(0), avg(2)) ?? 0)));
    }
  }
  expect(maxError).toBeLessThan(0.00005);
  return { area, seam };
}

it('跨兩格的含孔面積與邊界座標、高程相符，外環與孔洞同向也保留缺口', () => {
  const rings = [box(-20,-20,540,290), box(215,80,285,160), box(20,10,80,50)];
  const run = (r: Rect) => {
    const m = new MeshBuilder(), surface = terrainSurface(r, elevation);
    addGroundPatch(m, r, rings, rgb, surface, layer);
    const data = check(m, r, surface);
    for (const point of data.seam) {
      const z = +point.split(',')[0];
      expect(z <= 80 || z >= 160).toBe(true);
    }
    return data;
  };
  const left = run(rect), right = run({ ...rect, minX: 250, maxX: 500 });
  expect(left.area).toBeCloseTo(250*250 - 35*80 - 60*40, 3);
  expect(right.area).toBeCloseTo(250*250 - 35*80, 3);
  expect(left.seam.size).toBeGreaterThan(8);
  expect(left.seam).toEqual(right.seam);
});

it('旋轉造成近零尾差的斜邊共點，跨世界原點仍共用相同的縫線', () => {
  const ring: Pt[] = [[0,35],[185,88],[1e-14,195],[-160,99]];
  const seam = (r: Rect) => {
    const m = new MeshBuilder(), surface = terrainSurface(r, elevation);
    addGroundPatch(m, r, [ring], rgb, surface, layer);
    const p = m.toArrays().position;
    const result = new Set<string>();
    for (let i = 0; i < p.length; i += 3) if (p[i] === 0) result.add(p[i+1] + ',' + p[i+2]);
    return result;
  };
  const right = seam(rect);
  expect(right.size).toBeGreaterThan(8);
  expect(seam({ ...rect, minX: -250, maxX: 0 })).toEqual(right);
});

it('跨地形對角線的四邊形精確落在兩個地形三角面，重複閉點不產生破面', () => {
  const d = 250 / TERRAIN_CHUNK_DIVS;
  const r = { minX: -250, maxX: 0, minZ: -250, maxZ: 0 };
  const m = new MeshBuilder(), surface = terrainSurface(r, elevation);
  const ring = box(-d, -d, 0, 0);
  addGroundPatch(m, r, [[...ring, ring[0]]], rgb, surface, layer);
  expect(check(m, r, surface).area).toBeCloseTo(d*d, 5);
  expect(m.vertexCount).toBeLessThanOrEqual(5);
  expect(m.idx.length).toBeLessThanOrEqual(12);
});

it('先三角化再裁切凹形，平面模式保留兩塊分離地面與既有網格', () => {
  const m = new MeshBuilder();
  const u: Pt[] = [[10,-40],[90,-40],[90,50],[80,50],[80,-10],[20,-10],[20,50],[10,50]];
  addGroundPatch(m, rect, [u], rgb, undefined, layer);
  expect(check(m, rect).area).toBeCloseTo(1000, 4);
  const before = m.vertexCount;
  addGroundPatch(m, rect, [box(100,100,110,120)], rgb, undefined, layer);
  expect(m.vertexCount).toBe(before + 4);
  expect(check(m, rect).area).toBeCloseTo(1200, 4);
  expect(m.col.slice(-3)).toEqual(rgb);
});

it('整格在孔內、只接觸邊界及零面積輸入皆不輸出三角形或孤立頂點', () => {
  const m = new MeshBuilder(), surface = terrainSurface(rect, elevation);
  for (const rings of [[], [box(250,0,260,250)], [box(2,5,2,15)], [box(-50,-50,300,300), box(-5,-5,255,255)]]) {
    addGroundPatch(m, rect, rings, rgb, surface, layer);
  }
  expect(m.idx).toEqual([]);
  expect(m.vertexCount).toBe(0);
});
