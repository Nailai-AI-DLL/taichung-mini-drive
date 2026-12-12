import { expect, it } from 'vitest';
import { createJunctionPainter, isJunctionSymbolMap, JUNCTION_PAINT } from '../../src/world/gen/junction-symbols';
import marks from '../../src/world/gen/approach-marks.json';
import { MeshBuilder } from '../../src/world/gen/mesh';
import { FLAT_ELEVATION } from '../../src/world/surface';

const rect = { minX: -6, minZ: -6, maxX: 6, maxZ: 6 };
const height = (x: number, z: number) => 4 + 0.01 * x + 0.03 * z + 0.08 * Math.max(0, x + z);
function surface(side = 6) {
  const m = new MeshBuilder();
  for (const [x, z] of [
    [-side, -6],
    [-side, 6],
    [side, -6],
    [side, 6],
  ])
    m.vertex(x, height(x, z) + 0.03, z, 0, 1, 0, [90, 90, 90]);
  m.tri(0, 1, 2);
  m.tri(2, 1, 3);
  return m.toArrays();
}
const pavement = surface();
function area(mesh: MeshBuilder) {
  let sum = 0;
  for (let i = 0; i < mesh.idx.length; i += 3) {
    const [a, b, c] = mesh.idx.slice(i, i + 3).map((k) => 3 * k),
      p = mesh.pos;
    const d = (p[b + 2] - p[a + 2]) * (p[c] - p[a]) - (p[b] - p[a]) * (p[c + 2] - p[a + 2]);
    expect(d).toBeGreaterThan(0);
    sum += d / 2;
  }
  return sum;
}
function painted(mesh: MeshBuilder, x: number, z: number) {
  const p = mesh.pos;
  for (let i = 0; i < mesh.idx.length; i += 3) {
    const vs = mesh.idx.slice(i, i + 3).map((k) => 3 * k);
    if (
      vs.every((a, j) => {
        const b = vs[(j + 1) % 3];
        return (p[b + 2] - p[a + 2]) * (x - p[a]) - (p[b] - p[a]) * (z - p[a + 2]) >= -1e-8;
      })
    )
      return true;
  }
  return false;
}
function draw(mask: number) {
  const paint = createJunctionPainter({
    arrows: mask ? [[1, 0, 0, 0, -1, mask]] : [],
    boxes: mask ? [] : [[1, 0, 0, 0, -1, 2.8, 4]],
  });
  const m = new MeshBuilder();
  paint(m, rect, pavement, undefined, 0.045);
  return m;
}

it('只採同一快照與同一建圖時間的遊戲提示', () => {
  expect(isJunctionSymbolMap(marks)).toBe(true);
  expect(isJunctionSymbolMap({ ...marks, builtAt: 'previous' })).toBe(false);
  expect(isJunctionSymbolMap({ ...marks, osmTimestamp: 'previous' })).toBe(false);
});
it('複合方向由駕駛視角判斷，左右鏡射的形狀等面積，箭頭不超出預留框', () => {
  for (const mask of [1, 2, 3, 4, 5, 6, 7]) {
    const m = draw(mask),
      single = mask === 1 || mask === 4;
    const z = single ? -1.23 : mask & 2 ? 0.48 : -1.15;
    const center = mask === 3 ? 0.21 : mask === 6 ? -0.21 : 0;
    expect(painted(m, -0.88, z)).toBe(!!(mask & 1));
    expect(painted(m, center, -2.32)).toBe(!!(mask & 2));
    expect(painted(m, 0.88, z)).toBe(!!(mask & 4));
    for (let i = 0; i < m.pos.length; i += 3) {
      expect(Math.abs(m.pos[i])).toBeLessThanOrEqual(0.95);
      expect(Math.abs(m.pos[i + 2])).toBeLessThanOrEqual(2.5);
    }
    expect(area(m)).toBeGreaterThan(1);
  }
  expect(area(draw(3))).toBeCloseTo(area(draw(6)), 5);
  expect(area(draw(1))).toBeCloseTo(area(draw(4)), 5);
});
it('機車停等框保留輪圈和腳踏空間，輪胎接上車身，框內其餘區域露出柏油', () => {
  const m = draw(0);
  expect(painted(m, 1.36, 0)).toBe(true);
  expect(painted(m, 0, 1.96)).toBe(true);
  expect(painted(m, 1.13, 0)).toBe(false);
  expect(painted(m, 0.1, 0.04)).toBe(false);
  for (const x of [-0.33, 0.35]) {
    expect(painted(m, x * 1.75, 0.31 * 2.55)).toBe(false);
    expect(painted(m, x * 1.75, 0.2 * 2.55)).toBe(true);
  }
});
it('停等區跨斜面和格界仍貼同一柏油三角形，高程不重加，重疊柏油也只畫一次', () => {
  const paint = createJunctionPainter({ arrows: [], boxes: [[1, 0, 0, 0.6, -0.8, 2.4, 4]] });
  const draw = (r: typeof rect, duplicate = false) => {
    const m = new MeshBuilder();
    const road = duplicate
      ? { ...pavement, index: Uint32Array.from([...pavement.index, ...pavement.index]) }
      : pavement;
    paint(m, r, road, { ...FLAT_ELEVATION, sampleY: height }, 0.045, (s) => expect(s.triangles).toBeGreaterThan(0));
    for (let i = 0; i < m.idx.length; i += 3) {
      const center = (axis: number) => m.idx.slice(i, i + 3).reduce((sum, id) => sum + m.pos[3 * id + axis] / 3, 0);
      expect(center(1)).toBeCloseTo(height(center(0), center(2)) + 0.045, 5);
      expect(m.col.slice(m.idx[i] * 3, m.idx[i] * 3 + 3)).toEqual(JUNCTION_PAINT);
    }
    return area(m);
  };
  const total = draw(rect);
  expect(total).toBeGreaterThan(2);
  expect(draw({ ...rect, maxX: 0 }) + draw({ ...rect, minX: 0 })).toBeCloseTo(total, 5);
  expect(draw(rect, true)).toBeCloseTo(total, 5);
});
it('缺失柏油或方向錯誤時整筆放棄，原標線及其屬性不被破壞', () => {
  const paint = createJunctionPainter({
    arrows: [
      [1, 0, 0, 0, 0, 2],
      [2, 0, 0, 1, 0, 8],
    ],
    boxes: [[1, 0, 0, 0, -1, 2.8, 4]],
  });
  const m = new MeshBuilder({ wall: true });
  m.flatPolygon(
    [
      [0, 0],
      [0.1, 0.1],
      [0.1, 0],
    ],
    0.045,
    [255, 255, 255],
  );
  const previous = m.toArrays();
  paint(m, rect, surface(1.3), undefined, 0.045, () => {
    throw Error('不完整標線不應納入');
  });
  expect(m.toArrays()).toEqual(previous);
});
