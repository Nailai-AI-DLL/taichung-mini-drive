// 分隔島端部的黃黑導引與低矮反光片。只沿用既有分隔島的標線批次，不改道路或碰撞。
import { hexToRgb } from '../../config/palette';
import { BAR_LEN } from '../../config/street';
import { QUANT } from '../../map/quant';
import type { ChunkSrc } from '../chunks';
import type { ElevatedRoadPiece } from './elevated-road';
import type { ElevationSampler } from '../surface';
import { pointInPolygon, type Pt } from './geom';
import type { MeshBuilder } from './mesh';
import { miterNormals } from './polyline';
import { pierFeet } from './viaduct';

export const MEDIAN_NOSE_BASE = '#282C30';
const base = hexToRgb(MEDIAN_NOSE_BASE),
  yellow = hexToRgb('#F9BE24');
const amber = hexToRgb('#DD7618'),
  lens = hexToRgb('#FFF7C6');
const depth = 2,
  inset = 0.12;

interface Nose {
  front: Pt;
  dir: Pt; // 從路口朝島內
  half: number;
}
const at = ({ front, dir: [dx, dz] }: Nose, s: number, w: number): Pt => [
  front[0] + s * dx + w * dz,
  front[1] + s * dz - w * dx,
];

// 投影到島頭的縱橫軸，檢查線段與保護框。內縮不夠的彎折、夾尖或斷片直接略過。
function intersects(n: Nose, a: Pt, b: Pt, margin: number) {
  const [x, z] = n.front,
    [dx, dz] = n.dir;
  const u = (a[0] - x) * dx + (a[1] - z) * dz,
    v = (a[0] - x) * dz - (a[1] - z) * dx;
  const du = (b[0] - a[0]) * dx + (b[1] - a[1]) * dz,
    dv = (b[0] - a[0]) * dz - (b[1] - a[1]) * dx;
  let lo = 0,
    hi = 1;
  if (Math.abs(du) < 1e-8) {
    if (u < -margin || u > depth + margin) return false;
  } else {
    const t0 = (-margin - u) / du,
      t1 = (depth + margin - u) / du;
    lo = Math.max(lo, Math.min(t0, t1));
    hi = Math.min(hi, Math.max(t0, t1));
    if (lo > hi) return false;
  }
  if (Math.abs(dv) < 1e-8) return Math.abs(v) <= n.half + margin;
  const t0 = (-n.half - margin - v) / dv,
    t1 = (n.half + margin - v) / dv;
  return Math.max(lo, Math.min(t0, t1)) <= Math.min(hi, Math.max(t0, t1));
}

function cutsEdge(n: Nose, ring: Pt[], margin: number) {
  return ring.some((p, i) => intersects(n, p, ring[(i + 1) % ring.length], margin));
}

// 保留未裁切的真正端點，與 streetGeometry 的斜接法向、分米寬度和前 3 格端面一致。
function shape(line: Pt[], ws: number[]): Nose | undefined {
  const p = line[0],
    x = line[3][0] - p[0],
    z = line[3][1] - p[1],
    len = Math.hypot(x, z);
  if (len < 2.6 || len > 3.5 || Math.min(...ws) < 12 || Math.max(...ws) > 60) return;
  const dir: Pt = [x / len, z / len];
  const n: Nose = {
    dir,
    front: [p[0] + inset * dir[0], p[1] + inset * dir[1]],
    half: Math.min(1.25, Math.min(...ws) / 20 - 0.14),
  };
  const nm = miterNormals(line);
  const edge = (i: number, sign: number): Pt => {
    const f = (sign * nm[i].k * ws[i]) / 20;
    return [line[i][0] + nm[i].n[0] * f, line[i][1] + nm[i].n[1] * f];
  };
  const ring = [0, 1, 2, 3].map((i) => edge(i, 1)).concat([3, 2, 1, 0].map((i) => edge(i, -1)));
  // 島兩側均需向內延伸，排除急彎內側斜接反折。
  for (const i of [1, 2, 3, 5, 6, 7]) {
    const run = (ring[i][0] - ring[i - 1][0]) * dir[0] + (ring[i][1] - ring[i - 1][1]) * dir[1];
    if (run * (i < 4 ? 1 : -1) < 0.18) return;
  }
  if (!pointInPolygon(at(n, 1, 0), ring) || cutsEdge(n, ring, 0.045)) return;
  return n;
}

// 必須正對真實橫向道路或路口鋪面，防止 OSM 切割點和島中缺口反覆出現島頭。
function facesStreet(c: ChunkSrc, n: Nose) {
  const [dx, dz] = n.dir;
  for (const r of c.roads) {
    if (r.elev || r.layer || r.width < 4) continue;
    for (let i = 1; i < r.pts.length; i++) {
      const a = r.pts[i - 1],
        b = r.pts[i],
        u = b[0] - a[0],
        v = b[1] - a[1],
        det = u * dz - v * dx;
      if (Math.abs(det) < 0.5 * Math.hypot(u, v) || !det) continue;
      const x = n.front[0] - a[0],
        z = n.front[1] - a[1];
      const t = (x * dz - z * dx) / det,
        s = (u * z - v * x) / det;
      if (t >= 0 && t <= 1 && s > 0 && s < r.width / 2 + 15) return true;
    }
  }
  return c.street.junctions.some((ring) => [2, 6, 10, 14].some((d) => pointInPolygon(at(n, -d, 0), ring)));
}

// 檢查整個島頭，包括未覆蓋中心點的邊角穿插。橋體只排除三個頂點都高於保護區的面。
function overlaps(m: MeshBuilder, n: Nose, margin: number, ceiling = Infinity) {
  const p = m.pos,
    ix = m.idx,
    mid = at(n, 1, 0),
    R = Math.hypot(depth / 2 + margin, n.half + margin);
  for (let i = 0; i < ix.length; i += 3) {
    const a = 3 * ix[i],
      b = 3 * ix[i + 1],
      c = 3 * ix[i + 2];
    if (
      Math.min(p[a + 1], p[b + 1], p[c + 1]) > ceiling ||
      Math.min(p[a], p[b], p[c]) > mid[0] + R ||
      Math.max(p[a], p[b], p[c]) < mid[0] - R ||
      Math.min(p[a + 2], p[b + 2], p[c + 2]) > mid[1] + R ||
      Math.max(p[a + 2], p[b + 2], p[c + 2]) < mid[1] - R
    )
      continue;
    const tri: Pt[] = [
      [p[a], p[a + 2]],
      [p[b], p[b + 2]],
      [p[c], p[c + 2]],
    ];
    if (cutsEdge(n, tri, margin) || pointInPolygon(mid, tri)) return true;
  }
  return false;
}

interface BridgeMeshes {
  deck: MeshBuilder;
  structure: MeshBuilder;
  trim: MeshBuilder;
}

function clear(c: ChunkSrc, n: Nose, own: Pt[], surface?: ElevationSampler, bridge?: BridgeMeshes) {
  const mid = at(n, 1, 0);
  const near = (line: Pt[], r: number) => line.some((p, i) => i > 0 && intersects(n, line[i - 1], p, r));
  // 高架匝道的平面投影可以經過地面島頭。只有本格有對應橋體時才改用三維判斷。
  // 其他橋面、僅在鄰格的路段及缺少高程的情況繼續避讓。
  let checkBridge = false;
  const blocks = (r: ChunkSrc['roads'][number] | ElevatedRoadPiece, pad: number) => {
    if (!near(r.pts, r.width / 2 + pad)) return false;
    if (
      !bridge ||
      !surface ||
      !r.osmId ||
      !r.oneway ||
      r.highway !== 'trunk_link' ||
      r.elev?.length !== r.pts.length ||
      !r.elev.every(Number.isFinite) ||
      // 與 buildChunk 的高架分流條件相同。裁切後可能只剩匝道貼地的起始段。
      !c.roads.some((p) => p.osmId === r.osmId && p.elev?.some((y) => y > 0.05) && near(p.pts, p.width / 2 + pad))
    )
      return true;
    checkBridge = true;
    return false;
  };
  if (
    c.areas.some((a) => a.k === 2 && (pointInPolygon(mid, a.ring) || cutsEdge(n, a.ring, 0.5))) ||
    c.waterways.some((w) => near(w.pts, w.w / 2 + 0.8)) ||
    c.elevatedContext?.some((r) => blocks(r, 1)) ||
    c.roads.some((r) => (r.layer || r.elev || r.name?.includes('橋')) && blocks(r, 2))
  )
    return false;
  const f = c.furniture;
  if (
    f.trees.some((p) => intersects(n, p, p, 0.55)) ||
    f.signals.some(({ p }) => intersects(n, p, p, 0.45)) ||
    f.lights.some(({ p }) => intersects(n, p, p, 0.45)) ||
    f.viaduct?.piers.some((pier) => pierFeet(pier).some((p) => intersects(n, p, p, 1.6)))
  )
    return false;
  for (const md of c.street.medians) if (md.line !== own && near(md.line, Math.max(...md.ws) / 20 + 0.4)) return false;
  for (const cw of c.street.crosswalks) {
    const cx = cw.p[0] / QUANT,
      cz = cw.p[1] / QUANT,
      h = cw.h / QUANT;
    const x = h * Math.cos(cw.v / 1000),
      z = h * Math.sin(cw.v / 1000);
    if (intersects(n, [cx - x, cz - z], [cx + x, cz + z], BAR_LEN / 2 + 0.1)) return false;
  }
  if (surface) {
    const heights = [0, depth].flatMap((s) => [-n.half, n.half].map((w) => surface.sampleY(...at(n, s, w))));
    if (Math.max(...heights) - Math.min(...heights) > 0.2) return false;
    if (checkBridge) {
      if (!bridge?.deck.idx.length) return false;
      // 檢查 3.25 m 公車高度及 0.25 m 餘裕。橋墩、箱梁和飾板均不可侵入島頭外 0.5 m。
      const ceiling = Math.max(...heights, surface.sampleY(...mid)) + 3.5;
      const meshes = [bridge.deck, bridge.structure, bridge.trim];
      if (!Number.isFinite(ceiling) || meshes.some((m) => overlaps(m, n, 0.5, ceiling))) return false;
    }
  }
  return true;
}

function draw(m: MeshBuilder, n: Nose, y: number) {
  const paint = (ring: Pt[], height: number, color: typeof base) =>
    m.flatPolygon(
      ring.map(([s, w]) => at(n, s, w)),
      height,
      color,
    );
  const h = n.half;
  // 底板四點按前左、前右、後右、後左排列，方便以成品網格重播。
  paint(
    [
      [0, h],
      [0, -h],
      [depth, -h],
      [depth, h],
    ],
    y,
    base,
  );
  for (const side of [-1, 1]) {
    const w = side * (h - 0.05);
    for (const s of [0.15, 0.72, 1.29])
      paint(
        [
          [s, 0],
          [s + 0.39, w],
          [s + 0.67, w],
          [s + 0.28, 0],
        ],
        y + 0.004,
        yellow,
      );
    // 前緣左右兩片琥珀色框，內嵌淺色反光面，無自發光或額外碰撞物。
    const x = side * h * 0.67;
    paint(
      [
        [0.04, x - 0.14],
        [0.04, x + 0.14],
        [0.26, x + 0.14],
        [0.26, x - 0.14],
      ],
      y + 0.008,
      amber,
    );
    paint(
      [
        [0.07, x - 0.11],
        [0.07, x + 0.11],
        [0.2, x + 0.11],
        [0.2, x - 0.11],
      ],
      y + 0.012,
      lens,
    );
  }
}

export function addMedianNoses(
  marks: MeshBuilder,
  c: ChunkSrc,
  road: MeshBuilder,
  y: number,
  surface?: ElevationSampler,
  bridge?: BridgeMeshes,
) {
  const noses: Nose[] = [];
  const { minX, minZ, maxX, maxZ } = c.rect;
  for (const { line, ws } of c.street.medians) {
    if (line.length < 10 || line.length !== ws.length) continue;
    for (const end of [false, true]) {
      const [x, z] = end ? line.at(-1)! : line[0];
      // 鄰格路口及水域可能未載入，跨格短段不補畫。
      if (Math.min(x - minX, z - minZ, maxX - x, maxZ - z) < 16) continue;
      const n = shape(end ? line.slice(-5).reverse() : line.slice(0, 5), end ? ws.slice(-4).reverse() : ws.slice(0, 4));
      if (!n || !facesStreet(c, n) || !clear(c, n, line, surface, bridge) || overlaps(road, n, 0.06)) continue;
      draw(marks, n, y + 0.008);
      noses.push(n);
    }
  }
  return noses;
}
