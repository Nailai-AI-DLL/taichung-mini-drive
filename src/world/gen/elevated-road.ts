// 3D 立體高架道路與上下匝道網格生成(台 74 線快速道路、中山高速公路、光明陸橋、交流道匝道):
// - roadDeck:3D 瀝青路面與車道標線(物理摩擦係數 1.0,可平順行駛與爬坡;匝道匯流防 Z-fighting 微階);
// - roadBarrier:梯形斜腹箱梁底板、立體紐澤西防撞護欄(含斜腳、頂帽、開口封端面、南北雙向中央分隔帶與防眩板)與下方橋墩(避開地面車道)。
import { PALETTE, hexToRgb } from '../../config/palette';
import { PLAIN_CODE } from './extrude';
import { addBox, quad } from './furniture';
import type { Pt } from './geom';
import type { MeshBuilder } from './mesh';

type Rgb = [number, number, number];

export interface ElevatedRoadPiece {
  osmId?: number;
  pts: Pt[];
  elev: number[];
  width: number;
  lanes?: number;
  oneway?: boolean;
  highway?: string;
}

export const ELEVATED_ROAD_CFG = {
  /** 路面與標線相對高程基準的微小高度偏移(公尺,與平面 Y_ROAD / Y_MARK 對齊) */
  yRoad: 0.03,
  yMark: 0.05,
  /** 匝道在匯流重疊區相對主線微降量(公尺),徹底消除匯流三角區路面 Z-fighting 破圖 */
  rampGoreDrop: 0.015,
  /** 箱梁底板最大厚度、外緣垂直翼板高、箱梁腹板內縮量(公尺) */
  slabDepth: 0.95,
  fasciaH: 0.26,
  webInset: 0.85,
  /** 紐澤西防撞護欄高度、底座寬度、頂部護欄帽寬與綠框高(公尺) */
  barrierH: 1.02,
  barrierW: 0.56,
  railH: 0.18,
  /** 達到多少高度才開始生護欄、箱梁底板與下方橋墩(公尺) */
  minBarrierY: 0.35,
  minSlabY: 0.5,
  minPierY: 4.5,
  /** 橋墩間距、柱身半長×半寬、帽梁高度(公尺) */
  pierSpacing: 32,
  pierHalf: [1.0, 0.75] as readonly [number, number],
  capH: 1.1,
  /** 中央分隔島防眩板間距(公尺) */
  glareSpacing: 5.5,
  colors: {
    slabSide: '#D1D5D9',
    slabWeb: '#B6BDC4',
    slabBottom: '#899199',
    barrierKick: '#C4C8C0',
    barrierInner: '#E4E7E1',
    barrierOuter: '#CED2CA',
    barrierTop: '#EFF2EC',
    rail: '#4D8B55',
    railTop: '#60A369',
    motorwayRail: '#3C7250',
    glarePaddle: '#2E6B47',
    medianDeck: '#B8BEC4',
    pier: '#C5C7C2',
  },
};

function segNormal(a: Pt, b: Pt): Pt {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const l = Math.hypot(dx, dz) || 1;
  return [dz / l, -dx / l];
}

/** 計算折線各頂點的左右橫向偏移點與單位斜接向量 */
function miterEdges(line: Pt[], halfW: number): { left: Pt[]; right: Pt[]; miters: Pt[] } {
  const n = line.length;
  const left: Pt[] = [];
  const right: Pt[] = [];
  const miters: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const prev = line[Math.max(0, i - 1)];
    const next = line[Math.min(n - 1, i + 1)];
    const n1 = segNormal(i > 0 ? prev : line[i], i > 0 ? line[i] : next);
    const n2 = segNormal(i < n - 1 ? line[i] : prev, i < n - 1 ? next : line[i]);
    let mx = n1[0] + n2[0];
    let mz = n1[1] + n2[1];
    const ml = Math.hypot(mx, mz);
    if (ml < 1e-6) {
      mx = n1[0];
      mz = n1[1];
    } else {
      mx /= ml;
      mz /= ml;
    }
    const dot = mx * n1[0] + mz * n1[1];
    const scale = Math.min(halfW / Math.max(dot, 1e-3), halfW * 2.5);
    const p = line[i];
    left.push([p[0] + mx * scale, p[1] + mz * scale]);
    right.push([p[0] - mx * scale, p[1] - mz * scale]);
    miters.push([mx * (scale / Math.max(halfW, 1e-3)), mz * (scale / Math.max(halfW, 1e-3))]);
  }
  return { left, right, miters };
}

/** 判斷高架端點是否需要補轉角填縫圓盤:斜坡段或與鄰段近似直線相接時不補圓盤,避免斜坡上凸出半圓台階 */
function needsEndpointDisc(
  pt: Pt,
  tx: number,
  tz: number,
  slope: number,
  self: ElevatedRoadPiece,
  contextPieces: readonly ElevatedRoadPiece[],
): boolean {
  if (Math.abs(slope) > 0.005) return false;
  for (const other of contextPieces) {
    if (other === self || other.pts.length < 2) continue;
    const m = other.pts.length;
    const checks: [Pt, Pt][] = [
      [other.pts[0], other.pts[1]],
      [other.pts[m - 1], other.pts[m - 2]],
    ];
    for (const [ep, next] of checks) {
      if (Math.hypot(ep[0] - pt[0], ep[1] - pt[1]) > 0.5) continue;
      const dx = next[0] - ep[0];
      const dz = next[1] - ep[1];
      const l = Math.hypot(dx, dz);
      if (l < 1e-4) continue;
      if (Math.abs((dx / l) * tx + (dz / l) * tz) > 0.96) return false;
    }
  }
  return true;
}

/** 在水平彎道相接端點補上微降 1.5 cm 的圓盤端蓋(從下方填補彎角楔形縫隙,絕不突出高架平面) */
function addTiltedDisc(
  mb: MeshBuilder,
  c: Pt,
  yCenter: number,
  r: number,
  rgb: Rgb,
  segments = 12,
) {
  const y = yCenter - 0.015;
  const center = mb.vertex(c[0], y, c[1], 0, 1, 0, rgb);
  const ring: number[] = [];
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    ring.push(mb.vertex(c[0] + Math.cos(a) * r, y, c[1] + Math.sin(a) * r, 0, 1, 0, rgb));
  }
  for (let i = 0; i < segments; i++) {
    const u = ring[i];
    const v = ring[(i + 1) % segments];
    if (mb.isUpward(center, u, v)) mb.tri(center, u, v);
    else mb.tri(center, v, u);
  }
}

/** 畫一條貼合 3D 坡面的標線帶(實線或虛線;可傳入 activeSegs 在匝道匯流口自動斷開邊線) */
function add3DMarkStrip(
  mb: MeshBuilder,
  pts: Pt[],
  elev: number[],
  miters: Pt[],
  lateralOffset: number,
  lineW: number,
  yOffAt: (e: number) => number,
  rgb: Rgb,
  dashed: boolean,
  activeSegs?: readonly boolean[],
) {
  const shifted: Pt[] = pts.map((p, i) => [
    p[0] + miters[i][0] * lateralOffset,
    p[1] + miters[i][1] * lateralOffset,
  ]);
  const emitSpan = (a: Pt, ya: number, b: Pt, yb: number) => {
    const n = segNormal(a, b);
    const hw = lineW / 2;
    const v0 = mb.vertex(a[0] + n[0] * hw, ya + yOffAt(ya), a[1] + n[1] * hw, 0, 1, 0, rgb);
    const v1 = mb.vertex(a[0] - n[0] * hw, ya + yOffAt(ya), a[1] - n[1] * hw, 0, 1, 0, rgb);
    const v2 = mb.vertex(b[0] - n[0] * hw, yb + yOffAt(yb), b[1] - n[1] * hw, 0, 1, 0, rgb);
    const v3 = mb.vertex(b[0] + n[0] * hw, yb + yOffAt(yb), b[1] + n[1] * hw, 0, 1, 0, rgb);
    if (mb.isUpward(v0, v1, v2)) {
      mb.tri(v0, v1, v2);
      mb.tri(v0, v2, v3);
    } else {
      mb.tri(v0, v2, v1);
      mb.tri(v0, v3, v2);
    }
  };

  if (!dashed) {
    for (let i = 0; i + 1 < shifted.length; i++) {
      if (activeSegs && !activeSegs[i]) continue;
      emitSpan(shifted[i], elev[i], shifted[i + 1], elev[i + 1]);
    }
    return;
  }

  // 虛線:畫 4 m、空 6 m(週期 10 m)
  const dashOn = 4, dashCycle = 10;
  let distAcc = 0;
  for (let i = 0; i + 1 < shifted.length; i++) {
    const a = shifted[i], b = shifted[i + 1];
    const ya = elev[i], yb = elev[i + 1];
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (segLen < 1e-3) continue;
    let s = 0;
    while (s < segLen - 1e-3) {
      const phase = (distAcc + s) % dashCycle;
      if (phase < dashOn) {
        const step = Math.min(segLen - s, dashOn - phase);
        const t0 = s / segLen, t1 = (s + step) / segLen;
        const p0: Pt = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0];
        const p1: Pt = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1];
        emitSpan(p0, ya + (yb - ya) * t0, p1, ya + (yb - ya) * t1);
        s += step;
      } else {
        s += Math.min(segLen - s, dashCycle - phase);
      }
    }
    distAcc += segLen;
  }
}

/**
 * 檢查高架路段側邊點 (px, py, pz) 是否落在另一條匯入/匯出的高架匝道或主線路面內。
 * 若落在另一條高架路面內,代表此處是匝道匯流開口(Gore Area),不立水泥護欄以免擋住匯入車流。
 */
function isSideInMergeZone(
  px: number,
  py: number,
  pz: number,
  selfPiece: ElevatedRoadPiece,
  selfSegIdx: number,
  allPieces: readonly ElevatedRoadPiece[],
): boolean {
  const sa = selfPiece.pts[selfSegIdx], sb = selfPiece.pts[selfSegIdx + 1];
  const sdx = sb[0] - sa[0], sdz = sb[1] - sa[1];
  const sl = Math.hypot(sdx, sdz) || 1;
  for (const other of allPieces) {
    const n = other.pts.length;
    const pad = other.width * 0.5 + 4.5;
    for (let j = 0; j + 1 < n; j++) {
      if (other === selfPiece && Math.abs(j - selfSegIdx) <= 1) continue;
      const a = other.pts[j], b = other.pts[j + 1];
      if (px < Math.min(a[0], b[0]) - pad || px > Math.max(a[0], b[0]) + pad || pz < Math.min(a[1], b[1]) - pad || pz > Math.max(a[1], b[1]) + pad) continue;
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len2 = dx * dx + dz * dz;
      if (len2 < 1e-6) continue;
      const ol = Math.sqrt(len2);
      // 對向單行道(方向夾角 > 90°,即點積 < -0.2)之間必須保留中央分隔護欄,不可視為匯流開口!
      if ((sdx * dx + sdz * dz) / (sl * ol) < -0.2) continue;
      const rawT = ((px - a[0]) * dx + (pz - a[1]) * dz) / len2;
      const sharesEndpoint =
        Math.hypot(a[0] - sa[0], a[1] - sa[1]) < 0.2 ||
        Math.hypot(a[0] - sb[0], a[1] - sb[1]) < 0.2 ||
        Math.hypot(b[0] - sa[0], b[1] - sa[1]) < 0.2 ||
        Math.hypot(b[0] - sb[0], b[1] - sb[1]) < 0.2;
      if (sharesEndpoint) {
        const cos = Math.abs((sdx * dx + sdz * dz) / (sl * ol));
        if (cos > 0.985 && Math.abs(other.width - selfPiece.width) < 1.0) continue;
      }
      const t = Math.max(0, Math.min(1, rawT));
      const qx = a[0] + dx * t, qz = a[1] + dz * t;
      const d = Math.hypot(px - qx, pz - qz);
      const oy = (other.elev[j] ?? 0) + ((other.elev[j + 1] ?? 0) - (other.elev[j] ?? 0)) * t;
      // 同向主線與匝道已達同高（|py - oy| < 0.8 m）且緊鄰並排（邊緣間距 ≤ 4.2 m）：
      // 視為高架加速／減速車道匯流區，立即打開兩側護欄讓車輛直接匯入主線，不再被護欄困住數百公尺！
      const sameDir = (sdx * dx + sdz * dz) / (sl * ol) > 0.85;
      const oneIsLink = !!selfPiece.highway?.endsWith('_link') !== !!other.highway?.endsWith('_link');
      if (sameDir && oneIsLink && Math.abs(py - oy) < 0.8 && d <= other.width / 2 + 4.2) {
        return true;
      }
      if (d > other.width / 2 + 0.15) continue;
      if (Math.abs(py - oy) < 2.5) return true;
    }
  }
  return false;
}

/**
 * 偵測單行高架主線左側（side = 1，台灣靠右行駛的內側中央分隔帶）是否存在平行對向主線。
 * 回傳兩條對向車道內緣之間的淨空距離（公尺；負值代表微重疊）；若無對向主線則回傳 null。
 */
function findOppositeMedianGap(
  midX: number,
  midY: number,
  midZ: number,
  sn: Pt,
  dir: Pt,
  halfW: number,
  selfPiece: ElevatedRoadPiece,
  allPieces: readonly ElevatedRoadPiece[],
): number | null {
  let bestGap: number | null = null;
  for (const other of allPieces) {
    if (other === selfPiece || !other.oneway || other.pts.length < 2) continue;
    const otherHalfW = other.width * 0.5;
    const pad = halfW + otherHalfW + 6.0;
    for (let j = 0; j + 1 < other.pts.length; j++) {
      const a = other.pts[j], b = other.pts[j + 1];
      if (midX < Math.min(a[0], b[0]) - pad || midX > Math.max(a[0], b[0]) + pad || midZ < Math.min(a[1], b[1]) - pad || midZ > Math.max(a[1], b[1]) + pad) continue;
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len2 = dx * dx + dz * dz;
      if (len2 < 1e-6) continue;
      const ol = Math.sqrt(len2);
      // 必須是幾乎平行的對向車道（點積 < -0.75）
      if ((dir[0] * dx + dir[1] * dz) / ol > -0.75) continue;
      const t = Math.max(0, Math.min(1, ((midX - a[0]) * dx + (midZ - a[1]) * dz) / len2));
      const qx = a[0] + dx * t, qz = a[1] + dz * t;
      const vx = qx - midX, vz = qz - midZ;
      // 必須位於本車道左側（+sn 側）
      const lat = vx * sn[0] + vz * sn[1];
      if (lat <= 1.0) continue;
      const oy = (other.elev[j] ?? 0) + ((other.elev[j + 1] ?? 0) - (other.elev[j] ?? 0)) * t;
      if (Math.abs(midY - oy) > 1.8) continue;
      const edgeGap = lat - halfW - otherHalfW;
      if (edgeGap >= -1.2 && edgeGap <= 5.5) {
        if (bestGap === null || edgeGap < bestGap) bestGap = edgeGap;
      }
    }
  }
  return bestGap;
}

/** 點到平面道路折線的最近距離(避開橋墩落點用) */
function distToPolyline(p: Pt, line: Pt[]): number {
  let best = Infinity;
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], b = line[i + 1];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2));
    best = Math.min(best, Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dz * t)));
  }
  return best;
}

/** 計算紐澤西護欄 6 頂點立體截面（依高度 bh 縮放） */
interface JerseyProfile {
  /** 內側底部、內側斜腳膝部、內側頂部、外側頂部、外側斜腰、外側底部 */
  pts: [number, number, number][];
  /** 頂部綠框四點（內底、內頂、外頂、外底） */
  rail: [number, number, number][];
}

function jerseySection(
  origin: Pt,
  miter: Pt,
  baseY: number,
  bh: number,
  rh: number,
  halfW: number,
  side: 1 | -1,
  outShift = 0,
): JerseyProfile {
  const s = Math.max(0.2, Math.min(1, bh / ELEVATED_ROAD_CFG.barrierH));
  const kickH = 0.28 * s;
  const pt = (off: number, y: number): [number, number, number] => [
    origin[0] + miter[0] * (halfW + off + outShift) * side,
    baseY + y,
    origin[1] + miter[1] * (halfW + off + outShift) * side,
  ];
  return {
    pts: [
      pt(-0.14, 0),       // 0: 內側底腳（貼路面）
      pt(-0.02, kickH),   // 1: 內側斜腳轉折（紐澤西踢腳）
      pt(0.06, bh),       // 2: 內側頂緣
      pt(0.36, bh),       // 3: 外側頂緣（厚實 30 cm 頂面）
      pt(0.42, kickH),    // 4: 外側收腰
      pt(0.46, 0),        // 5: 外側底緣（對齊橋面翼板）
    ],
    rail: [
      pt(0.11, bh),
      pt(0.11, bh + rh),
      pt(0.31, bh + rh),
      pt(0.31, bh),
    ],
  };
}

/** 封閉紐澤西護欄與頂部綠框的實心端蓋（開口處與路段起訖端不再空心單面） */
function emitJerseyEndCap(
  mb: MeshBuilder,
  sec: JerseyProfile,
  nrm: [number, number, number],
  concreteRgb: Rgb,
  railRgb: Rgb,
) {
  const p = sec.pts;
  // 紐澤西護欄分成下梯形(0-1-4-5)與上梯形(1-2-3-4)兩個實心四邊形
  quad(mb, [p[0], p[1], p[4], p[5]], nrm, concreteRgb);
  quad(mb, [p[1], p[2], p[3], p[4]], nrm, concreteRgb);
  // 頂部綠框封端
  const r = sec.rail;
  quad(mb, [r[0], r[1], r[2], r[3]], nrm, railRgb);
}

/**
 * 生成一格內所有高架道路與匝道的 3D 網格:
 * - deckMb:3D 路面 + 標線(也供物理 addStaticRoadDeck 使用);
 * - barrierMb:梯形斜腹箱梁 + 立體紐澤西防撞護欄(含封端與中央分隔島防眩板) + 橋墩(也供物理 addStaticTrimesh 碰撞使用)。
 */
export function addElevatedRoads(
  deckMb: MeshBuilder,
  barrierMb: MeshBuilder,
  pieces: readonly ElevatedRoadPiece[],
  contextPieces: readonly ElevatedRoadPiece[] = pieces,
  groundRoads: readonly { pts: Pt[]; width: number }[] = [],
  cfg = ELEVATED_ROAD_CFG,
) {
  if (!pieces.length) return;
  deckMb.code = PLAIN_CODE;
  barrierMb.code = PLAIN_CODE;

  const roadRgb = hexToRgb(PALETTE.road);
  const whiteRgb = hexToRgb(PALETTE.markWhite);
  const yellowRgb = hexToRgb(PALETTE.markYellow);
  const slabSideRgb = hexToRgb(cfg.colors.slabSide);
  const slabWebRgb = hexToRgb(cfg.colors.slabWeb);
  const slabBottomRgb = hexToRgb(cfg.colors.slabBottom);
  const barrierKickRgb = hexToRgb(cfg.colors.barrierKick);
  const barrierInnerRgb = hexToRgb(cfg.colors.barrierInner);
  const barrierOuterRgb = hexToRgb(cfg.colors.barrierOuter);
  const barrierTopRgb = hexToRgb(cfg.colors.barrierTop);
  const railRgb = hexToRgb(cfg.colors.rail);
  const railTopRgb = hexToRgb(cfg.colors.railTop);
  const motorwayRailRgb = hexToRgb(cfg.colors.motorwayRail);
  const glareRgb = hexToRgb(cfg.colors.glarePaddle);
  const medianDeckRgb = hexToRgb(cfg.colors.medianDeck);
  const pierRgb = hexToRgb(cfg.colors.pier);

  const placedPiers: Pt[] = [];

  for (const r of pieces) {
    const n = r.pts.length;
    if (n < 2 || r.elev.length < n) continue;
    const halfW = r.width / 2;
    const { left, right, miters } = miterEdges(r.pts, halfW);
    const isRamp = !!r.highway?.endsWith('_link');
    const isMotorway = r.highway === 'motorway';
    const activeRailRgb = isMotorway ? motorwayRailRgb : railRgb;

    // 匝道在懸空匯流高度(> 0.35 m)微降 1.5 cm,讓主線路面與標線乾淨壓過匯流重疊區、零 Z-fighting;落地端(e=0)平順歸零
    const goreDrop = (e: number) => (isRamp ? cfg.rampGoreDrop * Math.min(1, Math.max(0, e / 1.0)) : 0);
    const yRoadAt = (e: number) => cfg.yRoad - goreDrop(e);
    const yMarkAt = (e: number) => cfg.yMark - goreDrop(e);

    // 1. 3D 瀝青路面(deckMb)
    const up = (mb: MeshBuilder, a: number, b: number, c: number) =>
      mb.isUpward(a, b, c) ? mb.tri(a, b, c) : mb.tri(a, c, b);

    for (let i = 0; i + 1 < n; i++) {
      const y0 = r.elev[i] + yRoadAt(r.elev[i]);
      const y1 = r.elev[i + 1] + yRoadAt(r.elev[i + 1]);
      const dx = r.pts[i + 1][0] - r.pts[i][0];
      const dz = r.pts[i + 1][1] - r.pts[i][1];
      const segLen = Math.hypot(dx, dz) || 1;
      const slope = (y1 - y0) / segLen;
      const nl = Math.hypot(slope, 1);
      const nx = ((-dx / segLen) * slope) / nl;
      const ny = 1 / nl;
      const nz = ((-dz / segLen) * slope) / nl;

      const v0 = deckMb.vertex(left[i][0], y0, left[i][1], nx, ny, nz, roadRgb);
      const v1 = deckMb.vertex(right[i][0], y0, right[i][1], nx, ny, nz, roadRgb);
      const v2 = deckMb.vertex(right[i + 1][0], y1, right[i + 1][1], nx, ny, nz, roadRgb);
      const v3 = deckMb.vertex(left[i + 1][0], y1, left[i + 1][1], nx, ny, nz, roadRgb);
      up(deckMb, v0, v1, v2);
      up(deckMb, v0, v2, v3);

      // 僅在水平彎道相接端點補微降圓盤端蓋;斜坡或共線分塊交界不補圓盤,避免坡面凸出半圓台階
      if (i === 0 && r.elev[0] > 0.25 && needsEndpointDisc(r.pts[0], dx / segLen, dz / segLen, slope, r, contextPieces)) {
        addTiltedDisc(deckMb, r.pts[0], y0, halfW, roadRgb);
      }
      if (i === n - 2 && r.elev[n - 1] > 0.25 && needsEndpointDisc(r.pts[n - 1], dx / segLen, dz / segLen, slope, r, contextPieces)) {
        addTiltedDisc(deckMb, r.pts[n - 1], y1, halfW, roadRgb);
      }

      // 匝道（*_link）與主線在同高並排的加速／減速車道區（護欄已自動打開）：補齊兩者間的可行駛柏油橋面，讓車輛直接順暢切入主線！
      if (isRamp && Math.min(r.elev[i], r.elev[i + 1]) > 0.8) {
        const mx = (r.pts[i][0] + r.pts[i + 1][0]) * 0.5;
        const mz = (r.pts[i][1] + r.pts[i + 1][1]) * 0.5;
        const my = (r.elev[i] + r.elev[i + 1]) * 0.5;
        const rsn = segNormal(r.pts[i], r.pts[i + 1]);
        const rdx = dx / segLen, rdz = dz / segLen;
        for (const side of [1, -1] as const) {
          let bestGap: number | null = null;
          for (const other of contextPieces) {
            if (other === r || other.highway?.endsWith('_link') || other.pts.length < 2) continue;
            const ohw = other.width * 0.5;
            const pad = halfW + ohw + 5.0;
            for (let j = 0; j + 1 < other.pts.length; j++) {
              const oa = other.pts[j], ob = other.pts[j + 1];
              if (mx < Math.min(oa[0], ob[0]) - pad || mx > Math.max(oa[0], ob[0]) + pad || mz < Math.min(oa[1], ob[1]) - pad || mz > Math.max(oa[1], ob[1]) + pad) continue;
              const odx = ob[0] - oa[0], odz = ob[1] - oa[1];
              const ol2 = odx * odx + odz * odz;
              if (ol2 < 1e-6) continue;
              const ol = Math.sqrt(ol2);
              if ((rdx * odx + rdz * odz) / ol < 0.85) continue;
              const ot = Math.max(0, Math.min(1, ((mx - oa[0]) * odx + (mz - oa[1]) * odz) / ol2));
              const qx = oa[0] + odx * ot, qz = oa[1] + odz * ot;
              const lat = ((qx - mx) * rsn[0] + (qz - mz) * rsn[1]) * side;
              if (lat <= 0.5) continue;
              const oy = (other.elev[j] ?? 0) + ((other.elev[j + 1] ?? 0) - (other.elev[j] ?? 0)) * ot;
              if (Math.abs(my - oy) > 0.8) continue;
              const gap = lat - halfW - ohw;
              if (gap > 0.05 && gap <= 4.3 && (bestGap === null || gap < bestGap)) bestGap = gap;
            }
          }
          if (bestGap !== null) {
            const ext = halfW + bestGap + 0.15;
            const aIn = side === 1 ? left[i] : right[i];
            const bIn = side === 1 ? left[i + 1] : right[i + 1];
            const aOut: Pt = [r.pts[i][0] + miters[i][0] * ext * side, r.pts[i][1] + miters[i][1] * ext * side];
            const bOut: Pt = [r.pts[i + 1][0] + miters[i + 1][0] * ext * side, r.pts[i + 1][1] + miters[i + 1][1] * ext * side];
            const g0 = deckMb.vertex(aIn[0], y0, aIn[1], nx, ny, nz, roadRgb);
            const g1 = deckMb.vertex(aOut[0], y0, aOut[1], nx, ny, nz, roadRgb);
            const g2 = deckMb.vertex(bOut[0], y1, bOut[1], nx, ny, nz, roadRgb);
            const g3 = deckMb.vertex(bIn[0], y1, bIn[1], nx, ny, nz, roadRgb);
            up(deckMb, g0, g1, g2);
            up(deckMb, g0, g2, g3);
          }
        }
      }
    }

    // 預先判定各段左右匯流開口狀態、實際護欄繪製狀態與中央分隔帶間隙(供邊線斷開與封端使用)
    const segCount = n - 1;
    const edgeOpen: Record<1 | -1, boolean[]> = {
      1: new Array<boolean>(segCount).fill(true),
      '-1': new Array<boolean>(segCount).fill(true),
    };
    const sideActive: Record<1 | -1, boolean[]> = {
      1: new Array<boolean>(segCount).fill(false),
      '-1': new Array<boolean>(segCount).fill(false),
    };
    const medianGap: (number | null)[] = new Array<number | null>(segCount).fill(null);

    for (let i = 0; i < segCount; i++) {
      const e0 = r.elev[i], e1 = r.elev[i + 1];
      const maxE = Math.max(e0, e1);
      const a = r.pts[i], b = r.pts[i + 1];
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (segLen < 1e-3) continue;
      const sn = segNormal(a, b);
      const dir: Pt = [(b[0] - a[0]) / segLen, (b[1] - a[1]) / segLen];

      if (r.oneway && maxE >= cfg.minSlabY) {
        medianGap[i] = findOppositeMedianGap(
          (a[0] + b[0]) * 0.5,
          (e0 + e1) * 0.5,
          (a[1] + b[1]) * 0.5,
          sn,
          dir,
          halfW,
          r,
          contextPieces,
        );
      }

      for (const side of [1, -1] as const) {
        let inMerge = false;
        if (maxE >= cfg.minBarrierY) {
          for (const t of [0.2, 0.5, 0.8]) {
            const mx = miters[i][0] + (miters[i + 1][0] - miters[i][0]) * t;
            const mz = miters[i][1] + (miters[i + 1][1] - miters[i][1]) * t;
            const px = a[0] + (b[0] - a[0]) * t + mx * (halfW - 0.1) * side;
            const pz = a[1] + (b[1] - a[1]) * t + mz * (halfW - 0.1) * side;
            const py = e0 + (e1 - e0) * t;
            if (isSideInMergeZone(px, py, pz, r, i, contextPieces)) {
              inMerge = true;
              break;
            }
          }
        }
        edgeOpen[side][i] = !inMerge;
        if (maxE >= cfg.minBarrierY && !inMerge) {
          // 雙向平行緊貼（gap ≤ 2.2 m）時由固定單向（北上／東行）獨畫居中的單一中央分隔護欄，杜絕雙牆並列
          const tightMedian = side === 1 && medianGap[i] !== null && medianGap[i]! <= 2.2;
          const ownsCentral = dir[1] < -0.05 || (Math.abs(dir[1]) <= 0.05 && dir[0] > 0);
          sideActive[side][i] = !tightMedian || ownsCentral;
        }
      }
    }

    // 2. 路面標線(兩側邊線於匯流區自動斷開 + 依真實路肩寬配置車道分隔虛線)
    const edgeOff = Math.max(0.5, halfW - 0.42);
    add3DMarkStrip(deckMb, r.pts, r.elev, miters, edgeOff, 0.16, yMarkAt, r.oneway ? yellowRgb : whiteRgb, false, edgeOpen[1]);
    add3DMarkStrip(deckMb, r.pts, r.elev, miters, -edgeOff, 0.16, yMarkAt, whiteRgb, false, edgeOpen[-1]);
    const lanes = r.lanes ?? (r.width >= 13.5 ? 4 : r.width >= 9.0 ? 3 : r.width >= 6.5 ? 2 : 1);
    const innerShoulder = isMotorway && r.width >= 12 ? 0.75 : r.highway === 'trunk' && r.width >= 11 ? 0.5 : 0.35;
    const outerShoulder = isMotorway && r.width >= 12 ? 2.0 : r.highway === 'trunk' && r.width >= 11 ? 1.1 : 0.45;
    const travelSpan = Math.max(2.5, r.width - innerShoulder - outerShoulder);
    const startOff = halfW - innerShoulder;
    for (let k = 1; k < lanes; k++) {
      const laneOff = startOff - (k * travelSpan) / lanes;
      add3DMarkStrip(deckMb, r.pts, r.elev, miters, laneOff, 0.16, yMarkAt, whiteRgb, true);
    }

    // 3. 梯形斜腹箱梁底板、立體紐澤西防撞護欄(含封端與中央分隔島)與橋墩(barrierMb)
    let pierAcc = 0;
    let glareAcc = 0;
    const deckOuterExt = 0.46; // 與紐澤西護欄外側底緣對齊
    const webInset = Math.min(cfg.webInset, halfW * 0.28);

    for (let i = 0; i < segCount; i++) {
      const e0 = r.elev[i], e1 = r.elev[i + 1];
      const y0 = e0 + yRoadAt(e0), y1 = e1 + yRoadAt(e1);
      const maxE = Math.max(e0, e1);
      const a = r.pts[i], b = r.pts[i + 1];
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (segLen < 1e-3) continue;
      const sn = segNormal(a, b);
      const dir: Pt = [(b[0] - a[0]) / segLen, (b[1] - a[1]) / segLen];

      // 3a. 梯形斜腹箱梁與低段擋土牆
      if (maxE >= cfg.minSlabY) {
        const abutment0 = e0 < 3.2;
        const abutment1 = e1 < 3.2;
        const d0 = abutment0 ? y0 : Math.min(cfg.slabDepth, Math.max(0.24, e0 * 0.55));
        const d1 = abutment1 ? y1 : Math.min(cfg.slabDepth, Math.max(0.24, e1 * 0.55));
        const b0 = Math.max(0.0, y0 - d0);
        const b1 = Math.max(0.0, y1 - d1);
        const f0 = Math.max(b0, y0 - cfg.fasciaH);
        const f1 = Math.max(b1, y1 - cfg.fasciaH);

        const L0: Pt = [a[0] + miters[i][0] * (halfW + deckOuterExt), a[1] + miters[i][1] * (halfW + deckOuterExt)];
        const L1: Pt = [b[0] + miters[i + 1][0] * (halfW + deckOuterExt), b[1] + miters[i + 1][1] * (halfW + deckOuterExt)];
        const R0: Pt = [a[0] - miters[i][0] * (halfW + deckOuterExt), a[1] - miters[i][1] * (halfW + deckOuterExt)];
        const R1: Pt = [b[0] - miters[i + 1][0] * (halfW + deckOuterExt), b[1] - miters[i + 1][1] * (halfW + deckOuterExt)];

        const inL = abutment0 && abutment1 ? 0 : webInset;
        const BL0: Pt = [a[0] + miters[i][0] * (halfW - inL), a[1] + miters[i][1] * (halfW - inL)];
        const BL1: Pt = [b[0] + miters[i + 1][0] * (halfW - inL), b[1] + miters[i + 1][1] * (halfW - inL)];
        const BR0: Pt = [a[0] - miters[i][0] * (halfW - inL), a[1] - miters[i][1] * (halfW - inL)];
        const BR1: Pt = [b[0] - miters[i + 1][0] * (halfW - inL), b[1] - miters[i + 1][1] * (halfW - inL)];

        // 懸空箱梁底板(朝下)
        if (!abutment0 || !abutment1) {
          quad(barrierMb, [[BL0[0], b0, BL0[1]], [BL1[0], b1, BL1[1]], [BR1[0], b1, BR1[1]], [BR0[0], b0, BR0[1]]], [0, -1, 0], slabBottomRgb);
        }
        // 左側外翼垂直緣(fascia) + 梯形斜腹板(web)
        quad(barrierMb, [[L0[0], f0, L0[1]], [L0[0], y0, L0[1]], [L1[0], y1, L1[1]], [L1[0], f1, L1[1]]], [sn[0], 0, sn[1]], slabSideRgb);
        if (f0 > b0 + 0.02 || f1 > b1 + 0.02) {
          quad(barrierMb, [[BL0[0], b0, BL0[1]], [L0[0], f0, L0[1]], [L1[0], f1, L1[1]], [BL1[0], b1, BL1[1]]], [sn[0] * 0.7, -0.7, sn[1] * 0.7], slabWebRgb);
        }
        // 右側外翼垂直緣(fascia) + 梯形斜腹板(web)
        quad(barrierMb, [[R1[0], f1, R1[1]], [R1[0], y1, R1[1]], [R0[0], y0, R0[1]], [R0[0], f0, R0[1]]], [-sn[0], 0, -sn[1]], slabSideRgb);
        if (f0 > b0 + 0.02 || f1 > b1 + 0.02) {
          quad(barrierMb, [[BR1[0], b1, BR1[1]], [R1[0], f1, R1[1]], [R0[0], f0, R0[1]], [BR0[0], b0, BR0[1]]], [-sn[0] * 0.7, -0.7, -sn[1] * 0.7], slabWebRgb);
        }

        // 3b. 南北雙向主線中央分隔島補縫橋面板（消除對向車道中間的懸空漏縫）
        const gap = medianGap[i];
        if (gap !== null && gap > 0.15) {
          const bridgeOut = Math.min(gap * 0.5 + 0.08, 2.8);
          const M0: Pt = [a[0] + miters[i][0] * (halfW + bridgeOut), a[1] + miters[i][1] * (halfW + bridgeOut)];
          const M1: Pt = [b[0] + miters[i + 1][0] * (halfW + bridgeOut), b[1] + miters[i + 1][1] * (halfW + bridgeOut)];
          quad(barrierMb, [[L0[0], y0 - 0.02, L0[1]], [M0[0], y0 - 0.02, M0[1]], [M1[0], y1 - 0.02, M1[1]], [L1[0], y1 - 0.02, L1[1]]], [0, 1, 0], medianDeckRgb);
          quad(barrierMb, [[M0[0], f0, M0[1]], [L0[0], f0, L0[1]], [L1[0], f1, L1[1]], [M1[0], f1, M1[1]]], [0, -1, 0], slabBottomRgb);
        }
      }

      // 3c. 立體紐澤西防撞護欄（含斜腳、厚實頂帽、防眩板與開口封端）
      if (maxE >= cfg.minBarrierY) {
        const bh0 = Math.min(cfg.barrierH, Math.max(0.22, e0 * 1.15));
        const bh1 = Math.min(cfg.barrierH, Math.max(0.22, e1 * 1.15));
        const rh = cfg.railH;

        for (const side of [1, -1] as const) {
          if (!sideActive[side][i]) continue;
          const isMedianSide = side === 1 && medianGap[i] !== null;
          // 雙向緊貼（gap ≤ 2.2 m）時將獨畫的單一中央護欄精準置中在南北向正中央
          const outShift = isMedianSide && medianGap[i]! <= 2.2 ? medianGap[i]! * 0.5 - 0.16 : 0;

          const s0 = jerseySection(a, miters[i], y0, bh0, rh, halfW, side, outShift);
          const s1 = jerseySection(b, miters[i + 1], y1, bh1, rh, halfW, side, outShift);
          const p0 = s0.pts, p1 = s1.pts;
          const r0 = s0.rail, r1 = s1.rail;

          // 內外側法向量（side=1 左側護欄: 內朝右 -sn、外朝左 +sn; side=-1 右側護欄: 內朝左 +sn、外朝右 -sn）
          const inX = -sn[0] * side, inZ = -sn[1] * side;
          const outX = sn[0] * side, outZ = sn[1] * side;

          // 內側踢腳斜坡（0->1，斜向上受光、立體感關鍵）
          quad(barrierMb, [p0[0], p0[1], p1[1], p1[0]], [inX * 0.88, 0.47, inZ * 0.88], barrierKickRgb);
          // 內側主牆（1->2）
          quad(barrierMb, [p0[1], p0[2], p1[2], p1[1]], [inX * 0.99, 0.14, inZ * 0.99], barrierInnerRgb);
          // 混凝土頂帽平台（2->3）
          quad(barrierMb, [p0[2], p0[3], p1[3], p1[2]], [0, 1, 0], barrierTopRgb);
          // 外側主牆（3->4）
          quad(barrierMb, [p0[3], p0[4], p1[4], p1[3]], [outX * 0.99, 0.14, outZ * 0.99], barrierOuterRgb);
          // 外側底腳（4->5）
          quad(barrierMb, [p0[4], p0[5], p1[5], p1[4]], [outX * 0.98, -0.18, outZ * 0.98], barrierKickRgb);

          // 頂部快速道路／國道識別綠框（立體方管）
          quad(barrierMb, [r0[0], r0[1], r1[1], r1[0]], [inX, 0, inZ], activeRailRgb);
          quad(barrierMb, [r0[1], r0[2], r1[2], r1[1]], [0, 1, 0], railTopRgb);
          quad(barrierMb, [r0[2], r0[3], r1[3], r1[2]], [outX, 0, outZ], activeRailRgb);

          // 開口與起訖端實心封端面（End Cap）
          const prevOn = i > 0 && sideActive[side][i - 1];
          const nextOn = i + 1 < segCount && sideActive[side][i + 1];
          if (!prevOn) emitJerseyEndCap(barrierMb, s0, [-dir[0], 0, -dir[1]], barrierOuterRgb, activeRailRgb);
          if (!nextOn) emitJerseyEndCap(barrierMb, s1, [dir[0], 0, dir[1]], barrierOuterRgb, activeRailRgb);

          // 中央分隔島防眩板（每 glareSpacing 公尺立一片垂直綠色防眩葉片）
          if (isMedianSide && bh0 >= cfg.barrierH * 0.85) {
            glareAcc += segLen;
            if (glareAcc >= cfg.glareSpacing) {
              glareAcc = 0;
              const mx = (a[0] + b[0]) * 0.5 + (miters[i][0] + miters[i + 1][0]) * 0.5 * (halfW + 0.21 + outShift);
              const mz = (a[1] + b[1]) * 0.5 + (miters[i][1] + miters[i + 1][1]) * 0.5 * (halfW + 0.21 + outShift);
              const my = (y0 + y1) * 0.5 + (bh0 + bh1) * 0.5 + rh;
              addBox(barrierMb, [mx, mz], dir, 0.08, 0.18, my, my + 0.62, glareRgb, false);
            }
          }
        }
      }

      // 4. 下方混凝土橋墩(每 pierSpacing 一根,避開下方平面道路車道)
      pierAcc += segLen;
      if (pierAcc >= cfg.pierSpacing && (e0 + e1) * 0.5 >= cfg.minPierY) {
        pierAcc = 0;
        const mid: Pt = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
        const midY = (y0 + y1) * 0.5 - cfg.slabDepth;
        const onGroundRoad = groundRoads.some((gr) => distToPolyline(mid, gr.pts) < gr.width * 0.5 + 1.4);
        const tooCloseToPier = placedPiers.some((p) => Math.hypot(p[0] - mid[0], p[1] - mid[1]) < 14);
        if (!onGroundRoad && !tooCloseToPier && midY > 2.0) {
          placedPiers.push(mid);
          addBox(barrierMb, mid, dir, cfg.pierHalf[0], cfg.pierHalf[1], 0, midY - cfg.capH, pierRgb, false);
          addBox(barrierMb, mid, [-dir[1], dir[0]], Math.max(2.2, halfW * 0.78), cfg.pierHalf[0] + 0.15, midY - cfg.capH, midY, pierRgb);
        }
      }
    }
  }
}
