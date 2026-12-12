// 駕駛遊戲的路口提示，來源為遊戲車道與路網推估，不作現地轉向限制或法定停等區解讀。
import earcut from 'earcut';
import Flatbush from 'flatbush';
import type { MapMeta, MeshArrays } from '../../map/types';
import type { ElevationSampler } from '../surface';
import records from './approach-marks.json';
import { clipPolygon, type Pt, type Rect } from './geom';
import type { MeshBuilder } from './mesh';

export const JUNCTION_PAINT: [number, number, number] = [248, 247, 238];
export function isJunctionSymbolMap(meta: Pick<MapMeta, 'builtAt' | 'osmTimestamp'>) {
  return (
    !!records.builtAt &&
    !!records.osmTimestamp &&
    records.builtAt === meta.builtAt &&
    records.osmTimestamp === meta.osmTimestamp
  );
}

interface SymbolSpec {
  kind: 'arrow' | 'box';
  osmId: number;
  x: number;
  z: number;
  dx: number;
  dz: number;
  mask: number;
  width: number;
  length: number;
}
export type DrawnJunctionSymbol = SymbolSpec & { triangles: number };
type Glyph = Pt[][];
const polygon = (outer: Pt[], hole?: Pt[]): Glyph => {
  const p = hole ? outer.concat(hole) : outer;
  const indices = earcut(p.flat(), hole ? [outer.length] : undefined);
  const tris: Glyph = [];
  for (let i = 0; i < indices.length; i += 3) tris.push([p[indices[i]], p[indices[i + 1]], p[indices[i + 2]]]);
  return tris;
};

// 局部座標 +U 向右、+V 沿車行方向。分支與主幹共用一圈外框，避免重疊白線。
function arrow(mask: number): Glyph {
  const forward = !!(mask & 2),
    left = !!(mask & 1),
    right = !!(mask & 4);
  if (!forward && left !== right) {
    const turn: Pt[] = [
      [-0.52, -2.46],
      [-0.26, -2.46],
      [-0.26, 0.48],
      [-0.07, 0.98],
      [0.21, 0.98],
      [0.12, 0.42],
      [0.93, 1.23],
      [0.12, 2.32],
      [0.21, 1.52],
      [-0.22, 1.52],
      [-0.52, 0.78],
    ];
    return polygon(turn.map(([u, v]) => [right ? u : -u, v]));
  }
  // 組合箭頭把主幹讓向無分支側，轉向箭頭保留一段水平箭桿，兩個箭頭互不相切。
  const center = forward && left !== right ? (left ? 0.21 : -0.21) : 0;
  const edge = (sign: number, branch: boolean): Pt[] => {
    const x = (u: number) => center + u * sign;
    const points: Pt[] = [[x(0.12), -2.46]];
    if (branch) {
      const h = forward ? -0.48 : 1.15;
      points.push(
        [x(0.12), h - 0.88],
        [x(0.34), h - 0.22],
        [0.49 * sign, h - 0.22],
        [0.41 * sign, h - 0.77],
        [0.94 * sign, h],
        [0.41 * sign, h + 0.86],
        [0.49 * sign, h + 0.22],
        [x(0.27), h + 0.22],
        [x(0.12), h - 0.04],
      );
    }
    if (forward) points.push([x(0.12), 1.12], [x(0.52), 0.76]);
    return points;
  };
  const tip: Pt[] = forward ? [[center, 2.46]] : [];
  return polygon([...edge(1, right), ...tip, ...edge(-1, left).reverse()]);
}

const arrows = Array.from({ length: 8 }, (_, i) => (i ? arrow(i) : []));
// 安全帽、彎臂、曲膝和輪胎共用剪影，輪圈與騎士腿前方鏤空。以百等分繪製，畫面上方沿行車方向。
function scooterGlyph(): Glyph {
  const path = (points: Pt[]): Pt[] => points.map(([x, y]) => [(x - 50) / 100, (50 - y) / 100]);
  const wheel = (x: number): Pt[] =>
    Array.from({ length: 8 }, (_, i) => [
      x + Math.cos((i * Math.PI) / 4) * 6.4,
      81 + Math.sin((i * Math.PI) / 4) * 6.4,
    ]);
  const shell = path([
    [1, 68],
    [4, 56],
    [9, 51],
    [25, 51],
    [30, 31],
    [35, 24],
    [37, 22],
    [32, 17],
    [31, 10],
    [34, 5],
    [40, 2],
    [46, 3],
    [50, 6],
    [52, 11],
    [48, 11],
    [50, 17],
    [48, 20],
    [43, 20],
    [43, 24],
    [47, 27],
    [56, 36],
    [68, 35],
    [66, 31],
    [74, 31],
    [78, 40],
    [87, 60],
    [94, 66],
    [88, 68],
    [94, 72],
    [98, 81],
    [94, 90],
    [85, 94],
    [76, 90],
    [72, 81],
    [76, 72],
    [79, 69],
    [72, 69],
    [66, 77],
    [43, 77],
    [34, 70],
    [23, 70],
    [26, 72],
    [30, 81],
    [26, 90],
    [17, 94],
    [8, 90],
    [4, 81],
    [8, 72],
    [12, 68],
  ]);
  const leg = path([
    [43, 37],
    [53, 45],
    [69, 43],
    [69, 52],
    [63, 67],
    [55, 67],
    [58, 55],
    [54, 50],
    [41, 47],
  ]);
  const points = [...shell, ...leg, ...path(wheel(17)), ...path(wheel(85))];
  const i = earcut(points.flat(), [shell.length, shell.length + leg.length, shell.length + leg.length + 8]);
  const tris: Glyph = [];
  for (let k = 0; k < i.length; k += 3) tris.push([points[i[k]], points[i[k + 1]], points[i[k + 2]]]);
  return tris;
}
const scooter = scooterGlyph();

function waitingBox(width: number, length: number): Glyph {
  const w = width / 2,
    l = length / 2,
    s = 0.12;
  const ring = (a: number, b: number): Pt[] => [
    [-a, -b],
    [a, -b],
    [a, b],
    [-a, b],
  ];
  const inkWidth = Math.min(width - 0.45, 1.75),
    inkLength = Math.min(length - 0.6, inkWidth * 1.8, 2.55);
  return polygon(ring(w, l), ring(w - s, l - s)).concat(
    scooter.map((tri) => tri.map(([x, z]): Pt => [x * inkWidth, z * inkLength])),
  );
}

interface Facet {
  x: number;
  z: number;
  y: number;
  sx: number;
  sz: number;
  points: Pt[];
}

// 依一條有向邊，把凸片切為正負兩側。交點共用，不靠放大符號蓋接縫。
function split(p: Pt[], a: Pt, b: Pt): [Pt[], Pt[]] {
  const inside: Pt[] = [],
    outside: Pt[] = [];
  const signed = ([x, z]: Pt) => (b[1] - a[1]) * (x - a[0]) - (b[0] - a[0]) * (z - a[1]);
  let prev = p[p.length - 1],
    d = signed(prev);
  for (const curr of p) {
    const e = signed(curr);
    if (d * e < 0) {
      const t = d / (d - e);
      const intersection: Pt = [prev[0] + t * (curr[0] - prev[0]), prev[1] + t * (curr[1] - prev[1])];
      inside.push(intersection);
      outside.push(intersection);
    }
    if (e >= 0) inside.push(curr);
    if (e <= 0) outside.push(curr);
    prev = curr;
    d = e;
  }
  return [inside, outside];
}

function draw(
  m: MeshBuilder,
  s: SymbolSpec,
  rect: Rect,
  road: MeshArrays,
  surface: ElevationSampler | undefined,
  layer: number,
): number {
  const u = (Math.abs(s.dz) * s.width + Math.abs(s.dx) * s.length) / 2;
  const v = (Math.abs(s.dx) * s.width + Math.abs(s.dz) * s.length) / 2;
  const { index, position: p } = road;
  const faces: Facet[] = [];
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3,
      b = index[i + 1] * 3,
      c = index[i + 2] * 3;
    const x = p[a],
      z = p[a + 2];
    if (
      Math.max(x, p[b], p[c]) < s.x - u ||
      Math.min(x, p[b], p[c]) > s.x + u ||
      Math.max(z, p[b + 2], p[c + 2]) < s.z - v ||
      Math.min(z, p[b + 2], p[c + 2]) > s.z + v
    )
      continue;
    const dx = p[b] - x,
      dz = p[b + 2] - z,
      ex = p[c] - x,
      ez = p[c + 2] - z;
    const area = dz * ex - dx * ez;
    if (area <= 1e-8) continue;
    const y = p[a + 1],
      dy = p[b + 1] - y,
      ey = p[c + 1] - y;
    faces.push({
      x,
      z,
      y,
      sx: (ey * dz - dy * ez) / area,
      sz: (dy * ex - ey * dx) / area,
      points: [
        [x, z],
        [p[b], p[b + 2]],
        [p[c], p[c + 2]],
      ],
    });
  }
  if (!faces.length) return 0;
  const start = m.idx.length,
    base = m.vertexCount;
  const vertices = new Map<number, Map<number, number>>();
  const vertex = ([x, z]: Pt, f: Facet) => {
    const xx = Math.fround(x),
      zz = Math.fround(z);
    let row = vertices.get(xx);
    if (!row) vertices.set(xx, (row = new Map()));
    let k = row.get(zz);
    if (k === undefined) {
      // 已貼地柏油頂點的 Y 含 3 cm 基準。沿相同面內插，不再次加上整段地形高度。
      const h = f.y + (x - f.x) * f.sx + (z - f.z) * f.sz;
      const y = Math.max(h - 0.03, (surface?.sampleY(x, z) ?? -Infinity) - 0.2) + layer;
      k = m.vertex(xx, y, zz, 0, 1, 0, JUNCTION_PAINT);
      row.set(zz, k);
    }
    return k;
  };
  const glyph = s.kind === 'arrow' ? arrows[s.mask] : waitingBox(s.width, s.length);
  const local = ([a, b]: Pt): Pt => [s.x - s.dz * a + s.dx * b, s.z + s.dx * a + s.dz * b];
  const emit = (poly: Pt[], f: Facet) => {
    for (let i = 2; i < poly.length; i++) {
      const a = poly[0],
        b = poly[i - 1],
        c = poly[i];
      const x = Math.fround(a[0]),
        z = Math.fround(a[1]);
      const area =
        (Math.fround(b[1]) - z) * (Math.fround(c[0]) - x) - (Math.fround(b[0]) - x) * (Math.fround(c[1]) - z);
      if (Math.abs(area) < 1e-10) continue;
      const ia = vertex(a, f),
        ib = vertex(b, f),
        ic = vertex(c, f);
      if (area > 0) m.tri(ia, ib, ic);
      else m.tri(ia, ic, ib);
    }
  };
  for (const t of glyph) {
    const poly = clipPolygon(t.map(local), rect);
    if (poly.length < 3) continue;
    let pending = [poly];
    for (const f of faces) {
      const rest: Pt[][] = [];
      for (const part of pending) {
        let inside = part;
        const fragments: Pt[][] = [];
        for (let j = 0; j < 3 && inside.length >= 3; j++) {
          const [hit, miss] = split(inside, f.points[j], f.points[(j + 1) % 3]);
          if (miss.length >= 3) fragments.push(miss);
          inside = hit;
        }
        if (inside.length < 3) rest.push(part);
        else {
          emit(inside, f);
          rest.push(...fragments);
        }
      }
      pending = rest;
      if (!pending.length) break;
    }
    // 圓形端蓋或相鄰柏油重疊時只畫一次。任一筆畫懸空，整個圖案都不納入。
    for (const fragment of pending)
      for (let j = 2; j < fragment.length; j++) {
        const a = fragment[0],
          b = fragment[j - 1],
          c = fragment[j];
        if (Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) < 1e-7) continue;
        m.idx.length = start;
        m.pos.length = m.nor.length = m.col.length = base * 3;
        if (m.wall) m.wall.length = base * 3;
        return 0;
      }
  }
  return (m.idx.length - start) / 3;
}

export function createJunctionPainter(data: { arrows: number[][]; boxes: number[][] }) {
  const specs: SymbolSpec[] = [];
  for (const kind of ['arrow', 'box'] as const) {
    for (const row of kind === 'arrow' ? data.arrows : data.boxes) {
      const [osmId, x, z, dx, dz] = row;
      const mask = kind === 'arrow' ? row[5] : 0,
        width = mask ? 1.9 : row[5],
        length = mask ? 5 : row[6];
      const len = Math.hypot(dx, dz);
      if (
        !Number.isFinite(x + z + dx + dz + width + length) ||
        len < 0.99 ||
        len > 1.01 ||
        (kind === 'arrow' ? !Number.isInteger(mask) || mask < 1 || mask > 7 : width < 1.5 || length < 2.5)
      )
        continue;
      specs.push({ kind, osmId, x, z, dx: dx / len, dz: dz / len, mask, width, length });
    }
  }
  const index = specs.length ? new Flatbush(specs.length) : undefined;
  if (index) {
    for (const s of specs) {
      const d = Math.hypot(s.width, s.length) / 2;
      index.add(s.x - d, s.z - d, s.x + d, s.z + d);
    }
    index.finish();
  }
  return function addJunctionSymbols(
    m: MeshBuilder,
    rect: Rect,
    road: MeshArrays,
    surface: ElevationSampler | undefined,
    layer: number,
    onDraw?: (mark: DrawnJunctionSymbol) => void,
  ) {
    if (!index || !road.index.length) return;
    for (const k of index.search(rect.minX, rect.minZ, rect.maxX, rect.maxZ)) {
      const s = specs[k];
      const triangles = draw(m, s, rect, road, surface, layer);
      if (triangles) onDraw?.({ ...s, triangles });
    }
  };
}

export const addJunctionSymbols = createJunctionPainter(records);
