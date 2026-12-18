// 3D DTM 地形網格生成與平順貼地輔助工具(不依賴 DOM 與 three.js,可在 Node 測試中使用)。
import { PALETTE, hexToRgb } from '../../config/palette';
import type { ElevationSampler } from '../surface';
import { pointInPolygon, type Pt, type Rect } from './geom';
import { MeshBuilder } from './mesh';
import type { MeshArrays } from '../../map/types';

/** 單一 250 m 分塊地形網格細分格數(每格 250 / 16 ≈ 15.6 m,山區可能有較大曲面誤差:289 點 / 512 三角形) */
export const TERRAIN_CHUNK_DIVS = 16;

// 一般分塊共用相同的剖分對角線與底色。只保留這一份樣板，不按座標快取地形。
const gridTemplate = (() => {
  const n = TERRAIN_CHUNK_DIVS, side = n + 1;
  const color = new Uint8Array(side * side * 3);
  const rgb = hexToRgb(PALETTE.ground);
  for (let i = 0; i < color.length; i += 3) color.set(rgb, i);
  const index = new Uint32Array(n * n * 6);
  for (let z = 0; z < n; z++) for (let x = 0; x < n; x++) {
    const a = z * side + x, b = a + side;
    index.set([a, b, a + 1, a + 1, b, b + 1], (z * n + x) * 6);
  }
  return { color, index };
})();

/**
 * 平面道路與標線使用物理地形的同一條對角線與三角面插值。
 * 路口、路緣可跨格，故沿用鄰格規則格點，不把座標夾到本格。
 * 僅快取碰到的格點，保留原始 DTM 給建物與高架等其他系統。
 */
type PavementSurface = ElevationSampler & { grid?: { x: number; z: number; dx: number; dz: number } };

export function terrainSurface(rect: Rect, elevation: ElevationSampler): PavementSurface {
  const dx = (rect.maxX - rect.minX) / TERRAIN_CHUNK_DIVS;
  const dz = (rect.maxZ - rect.minZ) / TERRAIN_CHUNK_DIVS;
  // 格線外多兩列，涵蓋跨格道路的大部分端帽。更遠的路口直接重算。
  const side = TERRAIN_CHUNK_DIVS + 5;
  const heights = new Float64Array(side * side).fill(NaN);
  const height = (i: number, j: number): number => {
    if (i < -2 || j < -2 || i + 2 >= side || j + 2 >= side) {
      return elevation.sampleY(rect.minX + i * dx, rect.minZ + j * dz);
    }
    const key = (j + 2) * side + i + 2;
    if (Number.isNaN(heights[key])) heights[key] = elevation.sampleY(rect.minX + i * dx, rect.minZ + j * dz);
    return heights[key];
  };
  return {
    grid: { x: rect.minX, z: rect.minZ, dx, dz },
    sampleNormal: (x, z) => elevation.sampleNormal(x, z),
    sampleY(x, z) {
      const u = (x - rect.minX) / dx, v = (z - rect.minZ) / dz;
      const i = Math.floor(u), j = Math.floor(v);
      const a = u - i, b = v - j;
      const right = height(i + 1, j), bottom = height(i, j + 1);
      return a + b <= 1
        ? height(i, j) * (1 - a - b) + right * a + bottom * b
        : height(i + 1, j + 1) * (a + b - 1) + right * (1 - b) + bottom * (1 - a);
    },
  };
}

/**
 * 柏油跨越地形折線時，即使頂點貼齊，邊的中段仍可能被山坡截斷。
 * 檢查 X、Z 與對角折線的交點。只拆分有穿透風險或懸空的邊，相鄰面共用分點。
 */
export function drapePavement(mb: MeshBuilder, surface: PavementSurface, layer: number): void {
  const p = mb.pos;
  const y = (x: number, z: number) => surface.sampleY(x, z) + layer;
  for (let i = 0; i < p.length; i += 3) p[i + 1] = y(p[i], p[i + 2]);
  const splitPoints = new Map<string, number>();
  const grid = surface.grid;
  const split = (a: number, b: number): number => {
    // 固定取樣方向，避免相鄰面在浮點門檻兩側做出不同決定。
    if (a > b) [a,b] = [b,a];
    const ax = p[3*a], az = p[3*a+2], ay = p[3*a+1];
    const bx = p[3*b], bz = p[3*b+2], by = p[3*b+1];
    let x = 0, z = 0, h = 0;
    // 路面原本高於未下移地形 3 cm，為 2 cm 驗收限值保留 2 mm 緩衝。
    const limit = layer + 0.018;
    if (grid) {
      const u = (ax-grid.x)/grid.dx, v = (az-grid.z)/grid.dz;
      const r = (bx-grid.x)/grid.dx, s = (bz-grid.z)/grid.dz;
      let peak = 1;
      for (let axis=0; axis<3; axis++) {
        const start = axis === 0 ? u : axis === 1 ? v : u+v;
        const end = axis === 0 ? r : axis === 1 ? s : r+s;
        for (let k=Math.floor(Math.min(start,end))+1; k<Math.max(start,end); k++) {
          const t = (k-start)/(end-start);
          const tx = ax+t*(bx-ax), tz = az+t*(bz-az), height = y(tx,tz);
          const error = height - (ay+t*(by-ay));
          const severity = error > 0 ? error/limit : -error/0.08;
          if (severity > peak) {
            peak = severity;
            x = tx; z = tz; h = height;
          }
        }
      }
      // 每段內地形及柏油皆為線性，極值必在折點或端點。
      if (peak === 1) return -1;
    } else {
      x = (ax+bx)/2; z = (az+bz)/2; h = y(x,z);
      const delta = h - (ay+by)/2;
      if (delta <= limit && delta >= -0.08) return -1;
    }
    const key = a + '/' + b;
    const hit = splitPoints.get(key);
    if (hit !== undefined) return hit;
    const k = 3 * a;
    const mid = mb.vertex(x, h, z, 0, 1, 0, [mb.col[k], mb.col[k + 1], mb.col[k + 2]]);
    splitPoints.set(key, mid);
    return mid;
  };
  const refine = (i: number, depth: number) => {
    if (depth >= 16) return;
    for (let side = 0; side < 3; side++) {
      const a = mb.idx[i + side], b = mb.idx[i + (side + 1) % 3], c = mb.idx[i + (side + 2) % 3];
      const m = split(a, b);
      if (m === -1) continue;
      mb.idx[i + (side + 1) % 3] = m;
      const j = mb.idx.length;
      mb.tri(m, b, c);
      refine(i, depth + 1);
      refine(j, depth + 1);
      return;
    }
  };
  const size = mb.idx.length;
  for (let i = 0; i < size; i += 3) refine(i, 0);
}

/** 將落入下沉洞多邊形內的地形網格頂點貼齊至洞口最近邊界，避免粗糙格點三角形凸出蓋住下沉地標（BUG-014） */
function snapToPolygonEdge(p: Pt, ring: readonly Pt[]): Pt {
  let bestD = Infinity;
  let best: Pt = p;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const l2 = dx * dx + dz * dz;
    if (l2 < 1e-8) continue;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2));
    const qx = a[0] + dx * t, qz = a[1] + dz * t;
    const d = Math.hypot(p[0] - qx, p[1] - qz);
    if (d < bestD) {
      bestD = d;
      best = [qx, qz];
    }
  }
  return best;
}

/**
 * 為一個 250 m 分塊生成 3D 地表網格(作為視覺地面 + Rapier 物理碰撞面)。
 * 若分塊內有下沉地標外框(sunkHoles,如秋紅谷),外框內部的三角形會自動挖空,讓下沉模型露出來。
 */
export function buildChunkTerrain(
  rect: Rect,
  elevation: ElevationSampler,
  sunkHoles: readonly Pt[][] = [],
  divs = TERRAIN_CHUNK_DIVS,
): MeshArrays {
  const { minX, minZ, maxX, maxZ } = rect;
  const dx = (maxX - minX) / divs;
  const dz = (maxZ - minZ) / divs;

  // 先過濾可能與這個分塊重疊的下沉地標外框
  const holes = sunkHoles.filter((ring) =>
    ring.some(([hx, hz]) => hx >= minX - 200 && hx <= maxX + 200 && hz >= minZ - 200 && hz <= maxZ + 200),
  );

  // 無洞時直接填入定長陣列，省去 289 組暫存座標、動態陣列及逐面繞序判斷。
  // 下游可以獨立修改或轉移各格的緩衝區，不把樣板本身交給渲染與碰撞系統。
  if (!holes.length && divs === TERRAIN_CHUNK_DIVS && dx > 0 && dz > 0) {
    const position = new Float32Array(gridTemplate.color.length);
    const normal = new Float32Array(position.length);
    let k = 0;
    for (let r = 0; r <= divs; r++) {
      const z = minZ + r * dz;
      for (let c = 0; c <= divs; c++, k += 3) {
        const x = minX + c * dx;
        position[k] = x;
        position[k + 1] = elevation.sampleY(x, z);
        position[k + 2] = z;
        const n = elevation.sampleNormal(x, z);
        normal[k] = n[0];
        normal[k + 1] = n[1];
        normal[k + 2] = n[2];
      }
    }
    return { position, normal, color: gridTemplate.color.slice(), index: gridTemplate.index.slice() };
  }

  const mb = new MeshBuilder();
  const rgb = hexToRgb(PALETTE.ground);
  const verts: number[] = new Array((divs + 1) * (divs + 1));
  const coords: Pt[] = new Array((divs + 1) * (divs + 1));
  for (let r = 0; r <= divs; r++) {
    const z = minZ + r * dz;
    for (let c = 0; c <= divs; c++) {
      const x = minX + c * dx;
      const y = elevation.sampleY(x, z);
      const [nx, ny, nz] = elevation.sampleNormal(x, z);
      const idx = r * (divs + 1) + c;
      verts[idx] = mb.vertex(x, y, z, nx, ny, nz, rgb);
      coords[idx] = [x, z];
    }
  }

  const emitTri = (a: number, pa: Pt, b: number, pb: Pt, c: number, pc: Pt) => {
    if (Math.abs((pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0])) < 1e-3) return;
    if (mb.isUpward(a, b, c)) mb.tri(a, b, c);
    else mb.tri(a, c, b);
  };

  for (let r = 0; r < divs; r++) {
    for (let c = 0; c < divs; c++) {
      const k00 = r * (divs + 1) + c;
      const k10 = r * (divs + 1) + c + 1;
      const k01 = (r + 1) * (divs + 1) + c;
      const k11 = (r + 1) * (divs + 1) + c + 1;

      const i00 = verts[k00], i10 = verts[k10], i01 = verts[k01], i11 = verts[k11];
      if (holes.length) {
        const ks = [k00, k10, k01, k11];
        const inHole = ks.map((k) => holes.find((h) => pointInPolygon(coords[k], h)));
        const inCount = inHole.filter(Boolean).length;
        if (inCount === 4) continue;
        if (inCount === 0) {
          const cx = minX + (c + 0.5) * dx;
          const cz = minZ + (r + 0.5) * dz;
          if (holes.some((h) => pointInPolygon([cx, cz], h))) continue;
        } else {
          // 跨洞口格點：將落入洞內的頂點貼齊洞口邊界，既不留縫隙也不凸出成灰三角
          const snap = (k: number, h: Pt[] | undefined): [number, Pt] => {
            if (!h) return [verts[k], coords[k]];
            const p = snapToPolygonEdge(coords[k], h);
            const sy = elevation.sampleY(p[0], p[1]);
            const [nx, ny, nz] = elevation.sampleNormal(p[0], p[1]);
            return [mb.vertex(p[0], sy, p[1], nx, ny, nz, rgb), p];
          };
          const [s00, p00] = snap(k00, inHole[0]);
          const [s10, p10] = snap(k10, inHole[1]);
          const [s01, p01] = snap(k01, inHole[2]);
          const [s11, p11] = snap(k11, inHole[3]);
          emitTri(s00, p00, s01, p01, s10, p10);
          emitTri(s10, p10, s01, p01, s11, p11);
          continue;
        }
      }

      // 確保法向量朝上(+Y)
      if (mb.isUpward(i00, i01, i10)) {
        mb.tri(i00, i01, i10);
        mb.tri(i10, i01, i11);
      } else {
        mb.tri(i00, i10, i01);
        mb.tri(i10, i11, i01);
      }
    }
  }

  return mb.toArrays();
}

/**
 * 將一個 2D 折線依 maxStep(預設 25 m)做共線細分,讓貼地道路與標線能平順貼合 3D 地形起伏而不穿地。
 */
export function subdivideLine2D(line: Pt[], maxStep = 25): Pt[] {
  if (line.length < 2) return line;
  const out: Pt[] = [line[0]];
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], b = line[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(len / maxStep));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

/**
 * 將已生成於基準 y = 0 平面的網格(如平面道路、標線、高架橋、街道傢俱)所有頂點沿 Y 軸抬升至對應地表高程 elevation.sampleY(x, z)。
 * recordLayer = true 時會先將貼地前的原始層高(例如 0.01–0.045)存到 m.layer,供地面材質做與海拔無關的深度偏移。
 */
export function drapeMeshArrays(m: MeshArrays, elevation: ElevationSampler, recordLayer = false): void {
  const pos = m.position;
  const layer = recordLayer ? new Float32Array(pos.length / 3) : null;
  for (let i = 0, v = 0; i < pos.length; i += 3, v++) {
    if (layer) layer[v] = pos[i + 1];
    pos[i + 1] += elevation.sampleY(pos[i], pos[i + 2]);
  }
  if (layer) m.layer = layer;
}

/**
 * 取單棟建築外框頂點與形心的地表高程範圍 [minY, maxY]。
 * 以 maxY 作為建築一樓基準面,並將裙腳往下延伸到 minY - 2.5 m,確保高坡側不被地形埋沒、低坡側不懸空。
 */
export function buildingElevationRange(ring: readonly Pt[], elevation: ElevationSampler, ctr: Pt): { minY: number; maxY: number } {
  let minY = elevation.sampleY(ctr[0], ctr[1]);
  let maxY = minY;
  for (const p of ring) {
    const y = elevation.sampleY(p[0], p[1]);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { minY, maxY };
}

/**
 * 將已生成於基準 y = 0 的剛體物件(例如單棟建築、地標量體、屋頂附加物)整體沿 Y 軸平移固定高度 dy。
 */
export function shiftMeshRangeY(pos: number[], startVertex: number, endVertex: number, dy: number): void {
  if (dy === 0) return;
  for (let i = startVertex * 3 + 1; i < endVertex * 3; i += 3) {
    pos[i] += dy;
  }
}

/**
 * 將單棟建築的外牆底部頂點(y ≈ 0)向下延伸 skirtDepth 公尺,避免在斜坡地形上出現底座懸空縫隙。
 * 若提供 wall(aWall = [u, code, localY]),同步將裙腳底點的 localY 設為 -skirtDepth,
 * 確保線性插值後地表處(baseY)的 localY 精準等於 0,窗格與一樓騎樓絕不會往下偏移或插進地面。
 */
export function extendBuildingSkirt(
  pos: number[],
  startVertex: number,
  endVertex: number,
  baseY: number,
  skirtDepth = 3.0,
  wall?: number[] | null,
): void {
  for (let v = startVertex; v < endVertex; v++) {
    const i = v * 3 + 1;
    if (pos[i] <= 0.01) {
      pos[i] = baseY - skirtDepth;
      if (wall) wall[v * 3 + 2] = -skirtDepth;
    } else {
      pos[i] += baseY;
    }
  }
}
