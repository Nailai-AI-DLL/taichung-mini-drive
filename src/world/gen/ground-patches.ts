// 先三角化完整外環和孔洞。裁切凸三角形時不會把跨越格界的孔洞或凹口補回去。
import earcut from 'earcut';
import type { ElevationSampler } from '../surface';
import { clipPolygon, type Pt, type Rect } from './geom';
import type { MeshBuilder } from './mesh';
import { TERRAIN_CHUNK_DIVS } from './terrain';

/** 將凸片沿 terrainSurface 使用的右上至左下對角線切開，兩側共用同一個交點。 */
function splitCell(poly: Pt[], x: number, z: number, dx: number, dz: number, emit: (p: Pt[]) => void) {
  const upper: Pt[] = [], lower: Pt[] = [];
  const distance = (p: Pt) => {
    const d = (p[0] - x) / dx + (p[1] - z) / dz - 1;
    return Math.abs(d) < 1e-12 ? 0 : d;
  };
  let a = poly[poly.length - 1], da = distance(a);
  for (const b of poly) {
    const db = distance(b);
    if (da * db < 0) {
      const t = da / (da - db);
      const cut: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      upper.push(cut);
      lower.push(cut);
    }
    if (db <= 0) upper.push(b);
    if (db >= 0) lower.push(b);
    a = b;
    da = db;
  }
  emit(upper);
  emit(lower);
}

/** surface 傳入該格的 terrainSurface。平面模式只需裁分塊邊界。 */
export function addGroundPatch(
  m: MeshBuilder, rect: Rect, rings: Pt[][], color: [number, number, number],
  surface: ElevationSampler | undefined, layer: number,
): void {
  if (!rings[0] || rings[0].length < 3 || rect.minX >= rect.maxX || rect.minZ >= rect.maxZ) return;
  const points: Pt[] = [], holes: number[] = [];
  for (const ring of rings) {
    if (ring.length < 3) continue;
    if (points.length) holes.push(points.length);
    // 旋轉後恰落在格界的座標可能只差 1e-14 m。先吸附再剖分，兩格才會共用同一條邊。
    for (const [x, z] of ring) points.push([
      Math.abs(x - rect.minX) < 1e-9 ? rect.minX : Math.abs(x - rect.maxX) < 1e-9 ? rect.maxX : x,
      Math.abs(z - rect.minZ) < 1e-9 ? rect.minZ : Math.abs(z - rect.maxZ) < 1e-9 ? rect.maxZ : z,
    ]);
  }
  const tris = earcut(points.flat(), holes);
  const n = surface ? TERRAIN_CHUNK_DIVS : 1;
  const dx = (rect.maxX - rect.minX) / n, dz = (rect.maxZ - rect.minZ) / n;

  // 以實際輸出至 GPU 的 Float32 精度共用頂點。切到邊或角時不輸出零面積三角形。
  const vertices = new Map<number, Map<number, number>>();
  function vertex([x, z]: Pt) {
    const key = Math.fround(x), row = Math.fround(z);
    let column = vertices.get(key);
    if (!column) vertices.set(key, column = new Map());
    let i = column.get(row);
    if (i === undefined) {
      i = m.vertex(x, (surface?.sampleY(x, z) ?? 0) + layer, z, 0, 1, 0, color);
      column.set(row, i);
    }
    return i;
  }
  function emit(poly: Pt[]) {
    for (let i = 2; i < poly.length; i++) {
      const a = poly[0], b = poly[i - 1], c = poly[i];
      const x = Math.fround(a[0]), z = Math.fround(a[1]);
      const up = (Math.fround(b[1]) - z) * (Math.fround(c[0]) - x) -
        (Math.fround(b[0]) - x) * (Math.fround(c[1]) - z);
      if (Math.abs(up) < 1e-10) continue;
      if (up > 0) m.tri(vertex(a), vertex(b), vertex(c));
      else m.tri(vertex(a), vertex(c), vertex(b));
    }
  }
  for (let k = 0; k < tris.length; k += 3) {
    const a = points[tris[k]], b = points[tris[k + 1]], c = points[tris[k + 2]];
    const x0 = Math.min(a[0], b[0], c[0]), x1 = Math.max(a[0], b[0], c[0]);
    const z0 = Math.min(a[1], b[1], c[1]), z1 = Math.max(a[1], b[1], c[1]);
    if (x1 <= rect.minX || z1 <= rect.minZ || x0 >= rect.maxX || z0 >= rect.maxZ) continue;
    const i0 = Math.max(0, Math.floor((x0 - rect.minX) / dx)), i1 = Math.min(n, Math.ceil((x1 - rect.minX) / dx));
    const j0 = Math.max(0, Math.floor((z0 - rect.minZ) / dz)), j1 = Math.min(n, Math.ceil((z1 - rect.minZ) / dz));
    const tri = [a, b, c];
    for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
      const minX = rect.minX + i * dx, minZ = rect.minZ + j * dz;
      const maxX = minX + dx, maxZ = minZ + dz;
      const poly = x0 >= minX && x1 <= maxX && z0 >= minZ && z1 <= maxZ
        ? tri : clipPolygon(tri, { minX, minZ, maxX, maxZ });
      if (poly.length < 3) continue;
      if (surface) splitCell(poly, minX, minZ, dx, dz, emit);
      else emit(poly);
    }
  }
}
