// 3D 立體高架道路與上下匝道網格生成(台 74 線快速道路、中山高速公路、光明陸橋、交流道匝道):
// - roadDeck:3D 瀝青路面與車道標線(物理摩擦係數 1.0,可平順行駛與爬坡;匝道匯流防 Z-fighting 微階);
// - roadBarrier:梯形斜腹箱梁底板、立體紐澤西防撞護欄(含斜腳、頂帽、開口封端面、南北雙向中央分隔帶與防眩板)與下方橋墩(避開地面車道)。
import { PALETTE, hexToRgb } from '../../config/palette';
import { bridgeLaneOffset, bridgeProfile, type BridgeStation } from '../../map/bridge-profile';
import type { ElevationSampler } from '../surface';
import type { RoadWay } from '../../map/types';
import { PLAIN_CODE } from './extrude';
import { addBridgeSkirt, addPierTrim, addWebEnd } from './bridge-seams';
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
  /** 路面與標線相對高程基準的微小高度偏移(公尺;標線高出路面 3.5 cm 防止起伏地形吞線) */
  yRoad: 0.03,
  yMark: 0.065,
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
  glareSpacing: 5.0,
  /** 雙向高架主線共用單一中央護欄與中央分隔島橋面板的最大內緣淨距（公尺；涵蓋西屯朝馬 2.36 m、南屯中段 4.65 m 與潭興段 3.7 m 共構單牆，交流道分岔寬段 ≥ 9 m 維持雙橋分離，BUG-008 / BUG-018） */
  maxMedianGap: 5.5,
  /** 外側隔音遮擋牆高度與立柱間距(公尺) */
  soundWallH: 1.65,
  soundWallPostSpacing: 4.5,
  /** 高架橋面路燈間距與門架方向指示牌間距(公尺) */
  lightSpacing: 36,
  gantrySpacing: 280,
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
    soundWallLower: '#9BB0A5',
    soundWallLowerMotorway: '#8FA39C',
    soundWallUpper: '#C4D8E3',
    soundWallFrame: '#55636C',
    lightPole: '#B4BCC4',
    lightHead: '#3E464E',
    lightLamp: '#FFF5D6',
    gantrySteel: '#78848E',
    signGreen: '#0E6B42',
    signWhite: '#F4F7F8',
    signBack: '#97A0A8',
    shieldRed: '#C92A2A',
    shieldBlue: '#1B56A8',
  },
};

function segNormal(a: Pt, b: Pt): Pt {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const l = Math.hypot(dx, dz) || 1;
  return [dz / l, -dx / l];
}

/** 在跨 250 m 分塊邊界或相鄰同級高架 OSM 路段銜接處尋找延續端點，讓兩端算出完全一致的斜接向量、徹底消除接縫細裂（BUG-007 / BUG-008） */
function findBoundaryContinuation(
  endPt: Pt,
  neighborPt: Pt,
  selfPiece: ElevatedRoadPiece,
  contextPieces: readonly ElevatedRoadPiece[],
): Pt | null {
  const dx = endPt[0] - neighborPt[0];
  const dz = endPt[1] - neighborPt[1];
  const dl = Math.hypot(dx, dz);
  if (dl < 1e-4) return null;
  const ux = dx / dl, uz = dz / dl;
  for (const ctx of contextPieces) {
    if (selfPiece.highway && ctx.highway && ctx.highway !== selfPiece.highway) continue;
    for (let i = 0; i < ctx.pts.length; i++) {
      if (Math.hypot(ctx.pts[i][0] - endPt[0], ctx.pts[i][1] - endPt[1]) > 1e-3) continue;
      for (const cand of [ctx.pts[i - 1], ctx.pts[i + 1]]) {
        if (!cand) continue;
        const cx = cand[0] - endPt[0], cz = cand[1] - endPt[1];
        const cl = Math.hypot(cx, cz);
        if (cl < 1e-3) continue;
        // 必須沿著同向往前延續（與原線段方向夾角 < 45°）
        if ((cx * ux + cz * uz) / cl > 0.7) return cand;
      }
    }
  }
  return null;
}

/** 計算折線各頂點的左右橫向偏移點與單位斜接向量（自動略過零長度重複頂點，並於分塊邊界延續鄰段法向量消除接縫） */
function miterEdges(
  line: Pt[],
  halfW: number,
  prevGhost?: Pt | null,
  nextGhost?: Pt | null,
): { left: Pt[]; right: Pt[]; miters: Pt[] } {
  const n = line.length;
  const left: Pt[] = [];
  const right: Pt[] = [];
  const miters: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const pPrev = i > 0 ? line[i - 1] : (prevGhost ?? null);
    const pNext = i + 1 < n ? line[i + 1] : (nextGhost ?? null);
    const hasPrev = !!pPrev && Math.hypot(line[i][0] - pPrev[0], line[i][1] - pPrev[1]) >= 1e-6;
    const hasNext = !!pNext && Math.hypot(pNext[0] - line[i][0], pNext[1] - line[i][1]) >= 1e-6;
    let nRef: Pt = [0, -1];
    let mx = 0;
    let mz = -1;
    if (hasPrev && hasNext) {
      const n1 = segNormal(pPrev!, line[i]);
      const n2 = segNormal(line[i], pNext!);
      nRef = n1;
      mx = n1[0] + n2[0];
      mz = n1[1] + n2[1];
      const ml = Math.hypot(mx, mz);
      if (ml < 1e-6) {
        mx = n1[0];
        mz = n1[1];
      } else {
        mx /= ml;
        mz /= ml;
      }
    } else if (hasNext) {
      nRef = segNormal(line[i], pNext!);
      mx = nRef[0];
      mz = nRef[1];
    } else if (hasPrev) {
      nRef = segNormal(pPrev!, line[i]);
      mx = nRef[0];
      mz = nRef[1];
    }
    const dot = mx * nRef[0] + mz * nRef[1];
    const scale = Math.min(halfW / Math.max(dot, 1e-3), halfW * 2.5);
    const p = line[i];
    left.push([p[0] + mx * scale, p[1] + mz * scale]);
    right.push([p[0] - mx * scale, p[1] - mz * scale]);
    miters.push([mx * (scale / Math.max(halfW, 1e-3)), mz * (scale / Math.max(halfW, 1e-3))]);
  }
  return { left, right, miters };
}

/** 判斷兩個高架路段分塊是否屬於同一條 OSM 道路（解決 pieces 與 elevatedContext 物件實例不同問題） */
function isSameRoad(a: ElevatedRoadPiece, b: ElevatedRoadPiece): boolean {
  return a === b || (a.osmId !== undefined && b.osmId === a.osmId);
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
    if (other.pts.length < 2) continue;
    // 在同一條路被分格切開的位置加水平圓盤會凸出另一格的坡面，蓋住標線並形成物理台階。
    if (isSameRoad(other, self)) {
      for (let i = 0; i + 1 < other.pts.length; i++) {
        const a = other.pts[i], b = other.pts[i + 1];
        const dx = b[0] - a[0], dz = b[1] - a[1];
        const t = ((pt[0] - a[0]) * dx + (pt[1] - a[1]) * dz) / (dx * dx + dz * dz || 1);
        if (t < 0 || t > 1 || (i === 0 && t === 0) || (i + 2 === other.pts.length && t === 1)) continue;
        if (Math.hypot(pt[0] - a[0] - t * dx, pt[1] - a[1] - t * dz) < 1e-3) return false;
      }
      continue;
    }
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

/** 畫一條貼合 3D 坡面的標線帶(實線或虛線;支援固定偏移或逐頂點偏移陣列，並可於匯流口斷開邊線) */
function add3DMarkStrip(
  mb: MeshBuilder,
  pts: Pt[],
  elev: number[],
  miters: Pt[],
  lateralOffset: number | readonly number[],
  lineW: number,
  mark: {
    lift: number;
    bank?: [number, number][];
    left: Pt[];
    right: Pt[];
    innerHalfW: number[];
    halfW: number;
  },
  rgb: Rgb,
  dashed: boolean,
  activeSegs?: readonly boolean[],
) {
  const offAt = (i: number) => (typeof lateralOffset === 'number' ? lateralOffset : lateralOffset[i]);
  const shifted: Pt[] = pts.map((p, i) => [
    p[0] + miters[i][0] * offAt(i),
    p[1] + miters[i][1] * offAt(i),
  ]);
  const markY = (i: number) => {
    if (!mark.bank) return elev[i] + mark.lift;
    const [l, r] = mark.bank[i];
    return elev[i] + mark.lift + r + (l - r) * (offAt(i) + mark.halfW) / (mark.innerHalfW[i] + mark.halfW);
  };
  const emitSpan = (a: Pt, ya: number, b: Pt, yb: number) => {
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-4) return;
    const n = segNormal(a, b);
    const hw = lineW / 2;
    const v0 = mb.vertex(a[0] + n[0] * hw, ya, a[1] + n[1] * hw, 0, 1, 0, rgb);
    const v1 = mb.vertex(a[0] - n[0] * hw, ya, a[1] - n[1] * hw, 0, 1, 0, rgb);
    const v2 = mb.vertex(b[0] - n[0] * hw, yb, b[1] - n[1] * hw, 0, 1, 0, rgb);
    const v3 = mb.vertex(b[0] + n[0] * hw, yb, b[1] + n[1] * hw, 0, 1, 0, rgb);
    if (mb.isUpward(v0, v1, v2)) {
      mb.tri(v0, v1, v2);
      mb.tri(v0, v2, v3);
    } else {
      mb.tri(v0, v2, v1);
      mb.tri(v0, v3, v2);
    }
  };

  // 橫坡改變時，一片橋板的兩個三角面不再共平面。標線沿實際對角線折一次，
  // 虛線仍沿原有里程取起訖，避免在接地端浮起或穿入柏油。
  const emit = (i: number, from: number, to: number) => {
    const a = shifted[i], b = shifted[i + 1], ya = markY(i), yb = markY(i + 1);
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const point = (t: number): Pt => [a[0] + dx * t, a[1] + dz * t];
    if (mark.bank) {
      const [l0, r0] = mark.bank[i], [l1, r1] = mark.bank[i + 1];
      if (Math.abs(l0 - r0 - l1 + r1) > 1e-4) {
        const p = mark.left[i], q = mark.right[i + 1];
        const u = q[0] - p[0], v = q[1] - p[1], x = p[0] - a[0], z = p[1] - a[1];
        const det = dx * v - dz * u;
        const t = det && (x * v - z * u) / det, s = det && (x * dz - z * dx) / det;
        if (t > 0 && t < 1 && s >= 0 && s <= 1) {
          const y = (elev[i] + l0) * (1 - s) + (elev[i + 1] + r1) * s + mark.lift;
          const first = (w: number) => ya + (y - ya) * w / t;
          const last = (w: number) => y + (yb - y) * (w - t) / (1 - t);
          if (from < t) emitSpan(point(from), first(from), point(Math.min(t, to)), first(Math.min(t, to)));
          if (to > t) emitSpan(point(Math.max(t, from)), last(Math.max(t, from)), point(to), last(to));
          return;
        }
      }
    }
    emitSpan(point(from), ya + (yb - ya) * from, point(to), ya + (yb - ya) * to);
  };
  if (!dashed) {
    for (let i = 0; i + 1 < shifted.length; i++) {
      if (activeSegs && !activeSegs[i]) continue;
      emit(i, 0, 1);
    }
    return;
  }

  // 虛線:畫 4 m、空 6 m(週期 10 m)；若傳入 activeSegs 則僅於指定區段繪製（如匯流口加速車道白色虛線）
  const dashOn = activeSegs ? 3 : 4;
  const dashCycle = activeSegs ? 6 : 10;
  let distAcc = 0;
  for (let i = 0; i + 1 < shifted.length; i++) {
    const a = shifted[i], b = shifted[i + 1];
    const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (segLen < 1e-3) continue;
    if (activeSegs && !activeSegs[i]) {
      distAcc += segLen;
      continue;
    }
    let s = 0;
    while (s < segLen - 1e-3) {
      const phase = (distAcc + s) % dashCycle;
      if (phase < dashOn) {
        const step = Math.min(segLen - s, dashOn - phase);
        emit(i, s / segLen, (s + step) / segLen);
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
  selfSegPts?: readonly [Pt, Pt],
): boolean {
  const sa = selfSegPts?.[0] ?? selfPiece.pts[selfSegIdx];
  const sb = selfSegPts?.[1] ?? selfPiece.pts[selfSegIdx + 1];
  const sdx = sb[0] - sa[0], sdz = sb[1] - sa[1];
  const sl = Math.hypot(sdx, sdz) || 1;
  for (const other of allPieces) {
    if (selfPiece.osmId !== undefined && other.osmId === selfPiece.osmId) continue;
    const n = other.pts.length;
    const pad = other.width * 0.5 + 0.5;
    for (let j = 0; j + 1 < n; j++) {
      if (other === selfPiece && Math.abs(j - selfSegIdx) <= 1) continue;
      const a = other.pts[j], b = other.pts[j + 1];
      if (px < Math.min(a[0], b[0]) - pad || px > Math.max(a[0], b[0]) + pad || pz < Math.min(a[1], b[1]) - pad || pz > Math.max(a[1], b[1]) + pad) continue;
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len2 = dx * dx + dz * dz;
      if (len2 < 1e-6) continue;
      const ol = Math.sqrt(len2);
      // 對向單行道(方向夾角 > 90°,即點積 < -0.2)之間必須保留中央分隔護欄,不可視為匯流開口!
      const dirDot = (sdx * dx + sdz * dz) / (sl * ol);
      if (dirDot < -0.2) continue;
      // 同向主線分段相接（明確為 trunk / motorway 主線，非 *_link 匝道）不可互相誤判為匯流開口，避免國道主線換寬處挖出隔音牆缺口（BUG-007）
      const isMainHw = (hw?: string) => hw === 'trunk' || hw === 'motorway';
      const bothMain = isMainHw(selfPiece.highway) && isMainHw(other.highway);
      if (bothMain && dirDot > 0.85) continue;
      const rawT = ((px - a[0]) * dx + (pz - a[1]) * dz) / len2;
      const sharesEndpoint =
        Math.hypot(a[0] - sa[0], a[1] - sa[1]) < 0.2 ||
        Math.hypot(a[0] - sb[0], a[1] - sb[1]) < 0.2 ||
        Math.hypot(b[0] - sa[0], b[1] - sa[1]) < 0.2 ||
        Math.hypot(b[0] - sb[0], b[1] - sb[1]) < 0.2;
      if (sharesEndpoint) {
        const cos = Math.abs(dirDot);
        if (cos > 0.88 && (bothMain || Math.abs(other.width - selfPiece.width) < 1.0)) continue;
      }
      const t = Math.max(0, Math.min(1, rawT));
      const qx = a[0] + dx * t, qz = a[1] + dz * t;
      const d = Math.hypot(px - qx, pz - qz);
      if (d > other.width / 2 + 0.15) continue;
      const oy = (other.elev[j] ?? 0) + ((other.elev[j + 1] ?? 0) - (other.elev[j] ?? 0)) * t;
      // 同向分匯流只有同高時可以切除護欄，否則側向換道會直接跌落下層。
      const link = selfPiece.highway?.endsWith('_link') || other.highway?.endsWith('_link');
      if (Math.abs(py - oy) < (link ? 0.05 : 2.5)) return true;
    }
  }
  return false;
}

/**
 * 偵測單行高架主線左側（side = 1，台灣靠右行駛的內側中央分隔帶）是否存在平行對向主線。
 * 要求縱向對位距離 ≤ 12 m、高程差 ≤ 0.35 m 且內緣淨空落於 [-3.5, maxGap]，避免抓到 200 m 外對向彎道或上下分層分岔高架。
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
  maxGap = ELEVATED_ROAD_CFG.maxMedianGap,
): { edgeGap: number; oppDir: Pt } | null {
  if (selfPiece.highway?.endsWith('_link')) return null;
  let best: { d2: number; edgeGap: number; oppDir: Pt } | null = null;
  for (const other of allPieces) {
    if (isSameRoad(other, selfPiece) || !other.oneway || other.pts.length < 2) continue;
    if (other.highway?.endsWith('_link')) continue;
    const otherHalfW = other.width * 0.5;
    const pad = halfW + otherHalfW + maxGap + 4.0;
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
      // 縱向距離必須接近正橫向對位，防止彎道上錯抓百公尺外的對向段
      if (Math.abs(vx * dir[0] + vz * dir[1]) > 12.0) continue;
      // 必須位於本車道左側（+sn 側）
      const lat = vx * sn[0] + vz * sn[1];
      if (lat <= 1.0) continue;
      const oy = (other.elev[j] ?? 0) + ((other.elev[j + 1] ?? 0) - (other.elev[j] ?? 0)) * t;
      // 高程分層拆橋處（例如雙層高架起爬分岔）不可共用中央護欄與平鋪蓋板，以免高層蓋板埋掉低層護欄
      if (Math.abs(midY - oy) > 0.35) continue;
      const edgeGap = lat - halfW - otherHalfW;
      if (edgeGap >= -3.5 && edgeGap <= maxGap) {
        const d2 = vx * vx + vz * vz;
        if (best === null || d2 < best.d2) {
          best = { d2, edgeGap, oppDir: [dx / ol, dz / ol] };
        }
      }
    }
  }
  return best ? { edgeGap: best.edgeGap, oppDir: best.oppDir } : null;
}

/**
 * 同一橫斷取一個地形基準，免得橫坡把標線、高架車流或共用中央護欄埋入橋板。
 * 雙橋分離時逐步回到各自中線。交叉處仍依原圖的相對高度選層。
 */
export function bridgeStations(
  road: ElevatedRoadPiece,
  contextAt: (p: Pt) => readonly ElevatedRoadPiece[],
  cfg = ELEVATED_ROAD_CFG,
): BridgeStation[] {
  const { pts, elev, width } = road;
  const half = width / 2;
  return pts.map((p, i) => {
    const e = elev[i];
    const near = contextAt(p);
    const sn = segNormal(pts[Math.max(0, i - 1)], pts[Math.min(pts.length - 1, i + 1)]);
    const dir: Pt = [-sn[1], sn[0]];
    const plain: BridgeStation = { anchor: p, innerHalfWidth: half };
    if (!road.oneway || e < cfg.minBarrierY) return plain;
    const median = (q: Pt, y: number, r: ElevatedRoadPiece, n: Pt, d: Pt) => {
      const hw = r.width / 2;
      const pair = findOppositeMedianGap(q[0], y, q[1], n, d, hw, r, near, cfg.maxMedianGap + 5);
      const gap = pair?.edgeGap ?? 0;
      const weight = pair ? Math.min(1, (cfg.maxMedianGap + 5 - gap) / 5, y / 2) : 0;
      const shift = (hw + gap / 2) * weight;
      const anchor: Pt = [q[0] + n[0] * shift, q[1] + n[1] * shift];
      return { anchor, innerHalfWidth: Math.max(2, hw + Math.min(0, gap / 2)) };
    };
    if (!road.highway?.endsWith('_link')) return median(p, e, road, sn, dir);
    // 匯流區的匝道跟隨同向主線，分離後平順回到自身路軸。
    let best = Infinity;
    for (const r of near) {
      if (r.highway !== 'trunk' && r.highway !== 'motorway') continue;
      for (let j = 0; j + 1 < r.pts.length; j++) {
        const a = r.pts[j], b = r.pts[j + 1];
        const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
        if (len < 1e-4 || (dx * dir[0] + dz * dir[1]) / len < 0.7) continue;
        const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (len * len)));
        const q: Pt = [a[0] + t * dx, a[1] + t * dz];
        const dy = r.elev[j] + t * (r.elev[j + 1] - r.elev[j]);
        const distance = Math.hypot(p[0] - q[0], p[1] - q[1]);
        const edge = distance - half - r.width / 2;
        const weight = Math.min(1, 1 - edge / 10, 1.35 - Math.abs(e - dy));
        if (weight <= 0 || distance >= best) continue;
        best = distance;
        const { anchor } = median(q, dy, r, [dz / len, -dx / len], [dx / len, dz / len]);
        plain.anchor = [p[0] + weight * (anchor[0] - p[0]), p[1] + weight * (anchor[1] - p[1])];
        // 匯流補齊兩側瀝青的夾縫，僅在內側既有 46 cm 翼板上鋪面，維持名義車道及護欄位置。
        const inside = (q[0] - p[0]) * sn[0] + (q[1] - p[1]) * sn[1];
        if (inside > 0 && Math.abs(e - dy) < 0.22) {
          const cover = Math.min(0.43, (1.6 - edge) * 0.65, edge + 0.38);
          plain.mergeApron = Math.max(0, cover);
        } else plain.mergeApron = 0;
      }
    }
    return plain;
  });
}

/** 橋墩與墩帽均不得侵入下層車道。用外接圓涵蓋斜交、折點及車道邊緣。 */
function crossesLowerRoad(
  mid: Pt,
  capBottom: number,
  shaftRadius: number,
  capRadius: number,
  road: { pts: Pt[]; width: number; elev?: number[] },
  terrain?: ElevationSampler,
): boolean {
  for (let i = 0; i + 1 < road.pts.length; i++) {
    const a = road.pts[i], b = road.pts[i + 1];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((mid[0] - a[0]) * dx + (mid[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    const x = a[0] + dx * t, z = a[1] + dz * t;
    const distance = Math.hypot(mid[0] - x, mid[1] - z) - road.width / 2;
    if (distance > capRadius) continue;
    const e = road.elev ? road.elev[i] + (road.elev[i + 1] - road.elev[i]) * t : 0;
    const clearance = capBottom - (terrain?.sampleY(x, z) ?? 0) - e;
    if (clearance >= -1.1 && (distance < shaftRadius || clearance < 4.5)) return true;
  }
  return false;
}

/** 計算紐澤西護欄 6 頂點立體截面（依高度 bh 縮放） */
interface JerseyProfile {
  /** 內側底部、內側斜腳膝部、內側頂部、外側頂部、外側斜腰、外側底部 */
  pts: [number, number, number][];
  /** 頂部綠框四點（內底、內頂、外頂、外底） */
  rail: [number, number, number][];
}

// 主線外側護欄已在匯出區開口時，原本承托護欄的 46 cm 翼板不能伸進下降中的匝道。
// 用未裁切的同向道路找鄰接點，跨格兩端都取柏油邊界，不調整承載面或外側護欄。
function besideExit(edge: Pt, direction: Pt, elevation: number, context: readonly ElevatedRoadPiece[]) {
  for (const other of context) {
    if (!other.highway?.endsWith('_link') || !other.oneway) continue;
    for (let i = 1; i < other.pts.length; i++) {
      const a = other.pts[i - 1], b = other.pts[i];
      const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
      if (length < 1e-3 || dx * direction[0] + dz * direction[1] < length * 0.9) continue;
      const x = edge[0] - a[0], z = edge[1] - a[1];
      const t = Math.max(0, Math.min(1, (x * dx + z * dz) / (length * length)));
      if (Math.hypot(x - t * dx, z - t * dz) >= other.width * 0.4) continue;
      const drop = elevation - (other.elev[i - 1] + t * (other.elev[i] - other.elev[i - 1]));
      if (drop > 0.05 && drop < 2.5) return true;
    }
  }
  return false;
}

const JERSEY_FOOT_INSET = 0.14;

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
      pt(-JERSEY_FOOT_INSET, 0), // 0: 內側底腳（貼路面）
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

/** 分流端面依現有護欄梯形放樣。僅進入裝飾批次，不改變橋板、車道及車身碰撞。 */
function markDivider(trim: MeshBuilder, section: JerseyProfile, dir: Pt) {
  const p = section.pts;
  const face = (right: boolean, t: number): [number, number, number] => {
    const a = right ? p[4] : p[1], b = right ? p[3] : p[2];
    return [
      a[0] + t * (b[0] - a[0]) - dir[0] * 0.008,
      a[1] + t * (b[1] - a[1]),
      a[2] + t * (b[2] - a[2]) - dir[1] * 0.008,
    ];
  };
  // 兩個端面各朝可通行側向下傾斜。相鄰色帶共邊，避免疊圖閃爍。
  const yellow: Rgb = [255, 192, 32], black: Rgb = [32, 35, 38];
  const cut = (k: number, outer: boolean) => {
    const t = k === 0 ? 0 : k === 5 ? 1 : k / 5 + (outer ? 0.08 : -0.08);
    return face(outer, t);
  };
  for (let k = 0; k < 5; k++) {
    quad(trim, [cut(k, false), cut(k + 1, false), cut(k + 1, true), cut(k, true)],
      [-dir[0], 0, -dir[1]], k % 2 ? black : yellow);
  }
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

/** 依指定朝向法向量自動校正四邊形繞序，避免單面招牌／隔音牆背向剔除 */
function orientedQuad(
  mb: MeshBuilder,
  pts: [[number, number, number], [number, number, number], [number, number, number], [number, number, number]],
  nrm: [number, number, number],
  rgb: Rgb,
) {
  const [p0, p1, p2, p3] = pts;
  const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
  const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
  const cx = ay * bz - az * by;
  const cy = az * bx - ax * bz;
  const cz = ax * by - ay * bx;
  if (cx * nrm[0] + cy * nrm[1] + cz * nrm[2] >= 0) {
    quad(mb, [p0, p1, p2, p3], nrm, rgb);
  } else {
    quad(mb, [p0, p3, p2, p1], nrm, rgb);
  }
}

/** 生成高架橋面專屬路燈（雙臂中央分隔帶高桿路燈，或單臂外側彎桿路燈） */
function addHighwayStreetLight(
  mb: MeshBuilder,
  base: Pt,
  dir: Pt,
  sn: Pt,
  baseY: number,
  doubleArm: boolean,
  inwardSign: 1 | -1,
  poleRgb: Rgb,
  headRgb: Rgb,
  lampRgb: Rgb,
) {
  const poleH = 6.6;
  // 主燈桿（底座粗段 + 上段細桿）
  addBox(mb, base, dir, 0.13, 0.13, baseY, baseY + 1.1, poleRgb, false);
  addBox(mb, base, dir, 0.085, 0.085, baseY + 1.1, baseY + poleH, poleRgb, false);

  const armDirs: (1 | -1)[] = doubleArm ? [1, -1] : [inwardSign];
  const armLen = doubleArm ? 2.25 : 2.5;
  for (const s of armDirs) {
    const armMid: Pt = [base[0] + sn[0] * (armLen * 0.5) * s, base[1] + sn[1] * (armLen * 0.5) * s];
    addBox(mb, armMid, dir, 0.055, armLen * 0.5, baseY + poleH - 0.14, baseY + poleH - 0.02, poleRgb);
    const headPos: Pt = [base[0] + sn[0] * (armLen + 0.18) * s, base[1] + sn[1] * (armLen + 0.18) * s];
    addBox(mb, headPos, dir, 0.18, 0.36, baseY + poleH - 0.18, baseY + poleH - 0.01, headRgb);
    // 燈具底部暖白發光面
    const hl = 0.13, hw = 0.28, ly = baseY + poleH - 0.185;
    const p0: [number, number, number] = [headPos[0] - dir[0] * hl - sn[0] * hw, ly, headPos[1] - dir[1] * hl - sn[1] * hw];
    const p1: [number, number, number] = [headPos[0] + dir[0] * hl - sn[0] * hw, ly, headPos[1] + dir[1] * hl - sn[1] * hw];
    const p2: [number, number, number] = [headPos[0] + dir[0] * hl + sn[0] * hw, ly, headPos[1] + dir[1] * hl + sn[1] * hw];
    const p3: [number, number, number] = [headPos[0] - dir[0] * hl + sn[0] * hw, ly, headPos[1] - dir[1] * hl + sn[1] * hw];
    orientedQuad(mb, [p0, p1, p2, p3], [0, -1, 0], lampRgb);
  }
}

/**
 * 生成高架主線「門架式地名與方向指示牌」（純幾何示意、無文字）：
 * - 跨車道鋼構雙柱門架（淨空 5.6 m 以上）；
 * - 台灣國道／台 74 綠底白框大牌面 + 路線盾牌色塊 + 白色地名示意橫條 + 車道向下箭頭。
 */
function addHighwayGantrySign(
  mb: MeshBuilder,
  center: Pt,
  dir: Pt,
  sn: Pt,
  leftSpanHalf: number,
  rightSpanHalf: number,
  baseY: number,
  lanes: number,
  isMotorway: boolean,
  steelRgb: Rgb,
  greenRgb: Rgb,
  whiteRgb: Rgb,
  backRgb: Rgb,
  shieldRedRgb: Rgb,
  shieldBlueRgb: Rgb,
) {
  const colTop = baseY + 7.4;
  // 左右鋼構立柱（左柱依內側緊靠時自動對齊共用中央護欄頂面，絕不插進對向車道）
  for (const [side, span] of [[1, leftSpanHalf], [-1, rightSpanHalf]] as const) {
    const colPos: Pt = [center[0] + sn[0] * span * side, center[1] + sn[1] * span * side];
    addBox(mb, colPos, dir, 0.22, 0.22, baseY - 0.1, colTop, steelRgb, false);
  }
  const beamShift = (leftSpanHalf - rightSpanHalf) * 0.5;
  const beamCenter: Pt = [center[0] + sn[0] * beamShift, center[1] + sn[1] * beamShift];
  const beamHalf = (leftSpanHalf + rightSpanHalf) * 0.5 + 0.18;
  // 上下兩道水平桁架橫梁（淨空 ≥ 5.65 m）
  addBox(mb, beamCenter, dir, 0.16, beamHalf, baseY + 5.7, baseY + 5.92, steelRgb);
  addBox(mb, beamCenter, dir, 0.16, beamHalf, baseY + 6.95, baseY + 7.17, steelRgb);

  // 牌面幾何（朝向來車 -dir，置中於實際車道範圍）
  const effHalfW = (leftSpanHalf + rightSpanHalf) * 0.5 - 0.36;
  const boardW = Math.min(effHalfW * 1.56, 7.8);
  const bHalfW = boardW * 0.5;
  const yBot = baseY + 5.52;
  const yTop = baseY + 7.62;
  const frontOff = -0.22; // 沿 dir 負向（迎向來車）
  const backOff = 0.20;
  const fNrm: [number, number, number] = [-dir[0], 0, -dir[1]];
  const bNrm: [number, number, number] = [dir[0], 0, dir[1]];

  // 在牌面局部座標系 (u ∈ [-bHalfW, +bHalfW] 朝左 +sn；v ∈ [yBot, yTop] 朝上) 繪製迎向來車的色塊
  const panelRect = (u0: number, u1: number, v0: number, v1: number, depthOff: number, rgb: Rgb, nrm = fNrm) => {
    const pt = (u: number, v: number): [number, number, number] => [
      beamCenter[0] + dir[0] * depthOff + sn[0] * u,
      v,
      beamCenter[1] + dir[1] * depthOff + sn[1] * u,
    ];
    orientedQuad(mb, [pt(u0, v0), pt(u1, v0), pt(u1, v1), pt(u0, v1)], nrm, rgb);
  };

  // 背面金屬板 + 牌面厚度外框
  panelRect(-bHalfW, bHalfW, yBot, yTop, backOff, backRgb, bNrm);
  addBox(mb, [beamCenter[0] + dir[0] * -0.01, beamCenter[1] + dir[1] * -0.01], dir, 0.19, bHalfW, yBot, yTop, backRgb);

  // 正面：白框外底 + 台灣快速/高速公路標準綠底
  panelRect(-bHalfW, bHalfW, yBot, yTop, frontOff, whiteRgb);
  panelRect(-bHalfW + 0.11, bHalfW - 0.11, yBot + 0.11, yTop - 0.11, frontOff - 0.015, greenRgb);

  // 左上路線編號盾牌色塊（注意：對迎向來車駕駛而言，畫面左側是 +sn 側！）
  const sLeft = bHalfW - 0.35;
  const sRight = bHalfW - 1.25;
  const sTop = yTop - 0.28;
  const sBot = yTop - 1.08;
  if (isMotorway) {
    // 國道一號：白底梅花／盾形意象色塊
    panelRect(sRight, sLeft, sBot, sTop, frontOff - 0.03, whiteRgb);
    panelRect(sRight + 0.16, sLeft - 0.16, sBot + 0.16, sTop - 0.16, frontOff - 0.045, greenRgb);
    panelRect(sRight + 0.34, sLeft - 0.34, sBot + 0.24, sTop - 0.24, frontOff - 0.055, whiteRgb);
  } else {
    // 台 74 線：台灣省道快速公路 紅頂藍底盾牌色塊
    panelRect(sRight - 0.04, sLeft + 0.04, sBot - 0.04, sTop + 0.04, frontOff - 0.03, whiteRgb);
    const sMid = sBot + (sTop - sBot) * 0.62;
    panelRect(sRight, sLeft, sMid, sTop, frontOff - 0.045, shieldRedRgb);
    panelRect(sRight, sLeft, sBot, sMid, frontOff - 0.045, shieldBlueRgb);
    panelRect(sRight + 0.18, sLeft - 0.18, sBot + 0.14, sMid - 0.10, frontOff - 0.055, whiteRgb);
  }

  // 上半部：白色橫條色塊示意地名文字（左欄主地名、右欄次地名）
  const textMaxU = sRight - 0.35;
  const textMinU = -bHalfW + 0.35;
  const textSpan = textMaxU - textMinU;
  if (textSpan > 1.2) {
    const midSplit = textMinU + textSpan * 0.46;
    // 左側地名兩行示意條
    panelRect(midSplit + 0.25, textMaxU, yTop - 0.56, yTop - 0.34, frontOff - 0.035, whiteRgb);
    panelRect(midSplit + 0.55, textMaxU, yTop - 0.94, yTop - 0.74, frontOff - 0.035, whiteRgb);
    // 右側地名兩行示意條
    panelRect(textMinU + 0.15, midSplit - 0.22, yTop - 0.56, yTop - 0.34, frontOff - 0.035, whiteRgb);
    panelRect(textMinU + 0.45, midSplit - 0.22, yTop - 0.94, yTop - 0.74, frontOff - 0.035, whiteRgb);
  }

  // 下半部：白色水平分隔細線 + 各車道向下方向箭頭
  panelRect(-bHalfW + 0.3, bHalfW - 0.3, yBot + 0.88, yBot + 0.93, frontOff - 0.03, whiteRgb);
  const arrowCount = Math.max(2, Math.min(3, lanes));
  const arrowSpan = boardW * 0.72;
  for (let k = 0; k < arrowCount; k++) {
    const u = arrowSpan * 0.5 - ((k + 0.5) * arrowSpan) / arrowCount;
    // 箭身
    panelRect(u - 0.09, u + 0.09, yBot + 0.40, yBot + 0.78, frontOff - 0.035, whiteRgb);
    // 向下三角形箭頭（以梯形收尖近似）
    const dOff = frontOff - 0.038;
    const tip: [number, number, number] = [beamCenter[0] + dir[0] * dOff + sn[0] * u, yBot + 0.18, beamCenter[1] + dir[1] * dOff + sn[1] * u];
    const al: [number, number, number] = [beamCenter[0] + dir[0] * dOff + sn[0] * (u + 0.28), yBot + 0.44, beamCenter[1] + dir[1] * dOff + sn[1] * (u + 0.28)];
    const ar: [number, number, number] = [beamCenter[0] + dir[0] * dOff + sn[0] * (u - 0.28), yBot + 0.44, beamCenter[1] + dir[1] * dOff + sn[1] * (u - 0.28)];
    const am: [number, number, number] = [beamCenter[0] + dir[0] * dOff + sn[0] * u, yBot + 0.44, beamCenter[1] + dir[1] * dOff + sn[1] * u];
    orientedQuad(mb, [al, am, tip, tip], fNrm, whiteRgb);
    orientedQuad(mb, [am, ar, tip, tip], fNrm, whiteRgb);
  }
}

/** 渲染、碰撞、重置和車流共用同一組裁切後的斜接邊及接地橫坡。 */
function deckProfile(r: ElevatedRoadPiece, contextPieces: readonly ElevatedRoadPiece[],
  cfg = ELEVATED_ROAD_CFG, terrain?: ElevationSampler, surface?: ElevationSampler) {
  // 先移除距離過近的重複頂點，徹底杜絕分塊邊界零長度線段造成斜接尖刺與破圖
  const pts: Pt[] = [r.pts[0]];
  const elev: number[] = [r.elev[0]];
  const origIdx: number[] = [0];
  for (let k = 1; k < r.pts.length; k++) {
    const prev = pts[pts.length - 1];
    if (Math.hypot(r.pts[k][0] - prev[0], r.pts[k][1] - prev[1]) >= 1e-3) {
      pts.push(r.pts[k]);
      elev.push(r.elev[k]);
      origIdx.push(k);
    }
  }
  const n = pts.length;
  if (n < 2) return;
  const halfW = r.width / 2;
  const prevGhost = findBoundaryContinuation(pts[0], pts[1], r, contextPieces);
  const nextGhost = findBoundaryContinuation(pts[n - 1], pts[n - 2], r, contextPieces);
  const { right, miters } = miterEdges(pts, halfW, prevGhost, nextGhost);
  const isRamp = !!r.highway?.endsWith('_link');
  // 匝道在懸空匯流高度(> 0.35 m)微降 1.5 cm,讓主線路面與標線乾淨壓過匯流重疊區、零 Z-fighting;落地端(e=0)平順歸零
  const goreDrop = (e: number) => (isRamp ? cfg.rampGoreDrop * Math.min(1, Math.max(0, e / 1.0)) : 0);
  const yRoadAt = (e: number) => cfg.yRoad - goreDrop(e);
  const stations = bridgeStations({ ...r, pts, elev }, () => contextPieces, cfg);
  const groundY = stations.map(({ anchor }) => terrain?.sampleY(...anchor) ?? 0);
  const deckY = elev.map((e, k) => e + yRoadAt(e) + groundY[k]);

  const innerHalfW = stations.map((s) => s.innerHalfWidth);
  const edgeWidth = stations.map((s) => s.innerHalfWidth + (s.mergeApron ?? 0));
  // 1. 3D 瀝青路面(deckMb)：雙向間距略負（如洲際路）時，內側路緣收齊共用中央護欄底線避免對向重疊 Z-fighting
  const leftDeck: Pt[] = pts.map((p, k) => [
    p[0] + miters[k][0] * edgeWidth[k],
    p[1] + miters[k][1] * edgeWidth[k],
  ]);
  // 引道低端接的是物理地形三角面。只在尚未起護欄的接地帶讓左右緣接回各自的
  // 地形高度，升高後漸退至原橋板。兩側都取實際斜接端點，分格邊界共用相同取樣。
  const bank = surface && elev.some((e) => e < cfg.minBarrierY)
    ? elev.map((e, k): [number, number] => {
        if (e >= cfg.minBarrierY) return [0, 0];
        const w = 1 - Math.max(e, 0) / cfg.minBarrierY;
        const delta = (p: Pt) => (surface.sampleY(...p) - groundY[k]) * w;
        return [delta(leftDeck[k]), delta(right[k])];
      })
    : undefined;
  return { pts, elev, origIdx, n, halfW, right, miters, isRamp, groundY, deckY, innerHalfW, leftDeck, bank };
}

/**
 * 生成一格內所有高架道路與匝道的 3D 網格:
 * - deckMb:3D 路面 + 標線(也供物理 addStaticRoadDeck 使用);
 * - barrierMb:梯形斜腹箱梁 + 立體紐澤西防撞護欄(含封端與中央分隔島防眩板) + 橋墩(也供物理 addStaticTrimesh 碰撞使用)。
 * - trim:斷面封口、低段及柱腳收邊，僅供顯示。
 */
export function addElevatedRoads(
  deckMb: MeshBuilder,
  barrierMb: MeshBuilder,
  pieces: readonly ElevatedRoadPiece[],
  contextPieces: readonly ElevatedRoadPiece[] = pieces,
  groundRoads: readonly { pts: Pt[]; width: number }[] = [],
  cfg = ELEVATED_ROAD_CFG,
  worldBounds?: readonly [number, number, number, number],
  terrain?: ElevationSampler,
  surface?: ElevationSampler,
  trim?: MeshBuilder,
): Uint32Array {
  const collision: number[] = [];
  deckMb.code = PLAIN_CODE;
  barrierMb.code = PLAIN_CODE;
  if (trim) trim.code = PLAIN_CODE;

  const roadRgb = hexToRgb(PALETTE.road);
  const whiteRgb = hexToRgb(PALETTE.markWhite);
  const yellowRgb = hexToRgb(PALETTE.markYellow);
  const slabSideRgb = hexToRgb(cfg.colors.slabSide);
  // 護欄開口中，匝道與主線保留 1.5 cm 抗閃爍高差。側面上緣沿用路面色及朝上的
  // 光照法線，往下漸變回混凝土。保留側面的繞序，渲染不再出現斜穿開口的假標線。
  const fascia = (corners: [number, number, number][], normal: [number, number, number], merge: boolean) => {
    const first = barrierMb.vertexCount;
    quad(barrierMb, corners, normal, slabSideRgb);
    if (!merge) return;
    for (const v of [first + 1, first + 2]) {
      const k = 3 * v;
      barrierMb.nor[k] = 0;
      barrierMb.nor[k + 1] = 1;
      barrierMb.nor[k + 2] = 0;
      for (let j = 0; j < 3; j++) barrierMb.col[k + j] = roadRgb[j];
    }
  };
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
  const soundWallLowerRgb = hexToRgb(cfg.colors.soundWallLower);
  const soundWallLowerMwRgb = hexToRgb(cfg.colors.soundWallLowerMotorway);
  const soundWallUpperRgb = hexToRgb(cfg.colors.soundWallUpper);
  const soundWallFrameRgb = hexToRgb(cfg.colors.soundWallFrame);
  const lightPoleRgb = hexToRgb(cfg.colors.lightPole);
  const lightHeadRgb = hexToRgb(cfg.colors.lightHead);
  const lightLampRgb = hexToRgb(cfg.colors.lightLamp);
  const gantrySteelRgb = hexToRgb(cfg.colors.gantrySteel);
  const signGreenRgb = hexToRgb(cfg.colors.signGreen);
  const signWhiteRgb = hexToRgb(cfg.colors.signWhite);
  const signBackRgb = hexToRgb(cfg.colors.signBack);
  const shieldRedRgb = hexToRgb(cfg.colors.shieldRed);
  const shieldBlueRgb = hexToRgb(cfg.colors.shieldBlue);

  const placedPiers: Pt[] = [];
  const onWorldEdge = ([x, z]: Pt) => worldBounds && (
    Math.abs(x - worldBounds[0]) < 2 || Math.abs(x - worldBounds[2]) < 2 ||
    Math.abs(z - worldBounds[1]) < 2 || Math.abs(z - worldBounds[3]) < 2
  );

  for (const r of pieces) {
    if (r.pts.length < 2 || r.elev.length < r.pts.length) continue;
    const profile = deckProfile(r, contextPieces, cfg, terrain, surface);
    if (!profile) continue;
    const { pts, elev, origIdx, n, halfW, right, miters, isRamp, groundY, deckY, innerHalfW, leftDeck, bank } = profile;
    const isMotorway = r.highway === 'motorway';
    const activeRailRgb = isMotorway ? motorwayRailRgb : railRgb;

    // 預先判定各段左右匯流開口狀態、中央分隔帶間隙與護欄繪製歸屬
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
    let firstMedianOwns: boolean | null = null;

    for (let i = 0; i < segCount; i++) {
      const e0 = elev[i], e1 = elev[i + 1];
      const maxE = Math.max(e0, e1);
      const a = pts[i], b = pts[i + 1];
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (segLen < 1e-3) continue;
      const sn = segNormal(a, b);
      const dir: Pt = [(b[0] - a[0]) / segLen, (b[1] - a[1]) / segLen];

      let oppDir: Pt | null = null;
      if (r.oneway && maxE >= cfg.minBarrierY) {
        const med = findOppositeMedianGap(
          (a[0] + b[0]) * 0.5,
          (e0 + e1) * 0.5,
          (a[1] + b[1]) * 0.5,
          sn,
          dir,
          halfW,
          r,
          contextPieces,
          cfg.maxMedianGap,
        );
        if (med) {
          medianGap[i] = med.edgeGap;
          oppDir = med.oppDir;
        }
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
            if (isSideInMergeZone(px, py, pz, r, origIdx[i], contextPieces, [a, b])) {
              inMerge = true;
              break;
            }
          }
        }
        edgeOpen[side][i] = !inMerge;
        if (maxE >= cfg.minBarrierY && !inMerge) {
          // 雙向平行主線（gap ≤ maxMedianGap）依 (dir - oppDir) 嚴格反對稱指派唯一繪製側，杜絕東西向曲線雙牆或斷牆切換
          const tightMedian = side === 1 && medianGap[i] !== null && medianGap[i]! <= cfg.maxMedianGap;
          let ownsCentral = true;
          if (tightMedian && oppDir) {
            const ux = dir[0] - oppDir[0];
            const uz = dir[1] - oppDir[1];
            ownsCentral = Math.abs(ux) > Math.abs(uz) ? ux > 0 : Math.abs(uz) > Math.abs(ux) ? uz < 0 : ux > 0;
            if (firstMedianOwns === null) firstMedianOwns = ownsCentral;
          }
          sideActive[side][i] = !tightMedian || ownsCentral;
        }
      }
    }

    // 逐頂點共享中央護欄橫向置中偏移量、分隔帶蓋板外伸寬度與緊靠時內緣夾制寬度
    const vertexOutShift = new Array<number>(n).fill(0);
    const vertexBridgeOut = new Array<number>(n).fill(0);
    const vertexGap = new Array<number | null>(n).fill(null);
    for (let k = 0; k < n; k++) {
      const gPrev = k > 0 ? medianGap[k - 1] : null;
      const gNext = k < segCount ? medianGap[k] : null;
      vertexGap[k] = gPrev !== null && gNext !== null ? (gPrev + gNext) * 0.5 : (gPrev ?? gNext);

      const sPrev = gPrev !== null && gPrev <= cfg.maxMedianGap ? gPrev * 0.5 - 0.16 : null;
      const sNext = gNext !== null && gNext <= cfg.maxMedianGap ? gNext * 0.5 - 0.16 : null;
      if (sPrev !== null && sNext !== null) vertexOutShift[k] = (sPrev + sNext) * 0.5;
      else if (sPrev !== null) vertexOutShift[k] = sPrev;
      else if (sNext !== null) vertexOutShift[k] = sNext;

      const bPrev = gPrev !== null ? Math.min(Math.max(0.55, gPrev * 0.5 + 0.25), 4.8) : null;
      const bNext = gNext !== null ? Math.min(Math.max(0.55, gNext * 0.5 + 0.25), 4.8) : null;
      if (bPrev !== null && bNext !== null) vertexBridgeOut[k] = (bPrev + bNext) * 0.5;
      else if (bPrev !== null) vertexBridgeOut[k] = bPrev;
      else if (bNext !== null) vertexBridgeOut[k] = bNext;
    }

    const up = (mb: MeshBuilder, a: number, b: number, c: number) =>
      mb.isUpward(a, b, c) ? mb.tri(a, b, c) : mb.tri(a, c, b);

    const flat = [0, 0] as const;
    const mark = { lift: cfg.yMark - cfg.yRoad, bank, left: leftDeck, right, innerHalfW, halfW };
    // 護欄依較高的一端啟用，另一端仍可能有橫坡。以內腳實際橫距內插，
    // 共用中央護欄若超過柏油邊緣，沿用該邊緣高度。
    const footY = (k: number, side: 1 | -1, shift: number) => {
      if (!bank) return deckY[k];
      const [l, r] = bank[k];
      const off = (halfW - JERSEY_FOOT_INSET + shift) * side;
      const t = Math.max(0, Math.min(1, (off + halfW) / (innerHalfW[k] + halfW)));
      return deckY[k] + r + (l - r) * t;
    };
    const asphaltStart = deckMb.idx.length;
    for (let i = 0; i < segCount; i++) {
      const y0 = deckY[i], y1 = deckY[i + 1];
      const dx = pts[i + 1][0] - pts[i][0];
      const dz = pts[i + 1][1] - pts[i][1];
      const segLen = Math.hypot(dx, dz) || 1;
      const slope = (y1 - y0) / segLen;
      const [l0, r0] = bank?.[i] ?? flat;
      const [l1, r1] = bank?.[i + 1] ?? flat;
      const rise = slope + (l1 + r1 - l0 - r0) / (2 * segLen);
      const cross = (l0 + l1 - r0 - r1) / (innerHalfW[i] + innerHalfW[i + 1] + 2 * halfW);
      const nl = Math.hypot(rise, cross, 1);
      const nx = (-dx * rise - dz * cross) / (segLen * nl);
      const ny = 1 / nl;
      const nz = (-dz * rise + dx * cross) / (segLen * nl);

      const v0 = deckMb.vertex(leftDeck[i][0], y0 + l0, leftDeck[i][1], nx, ny, nz, roadRgb);
      const v1 = deckMb.vertex(right[i][0], y0 + r0, right[i][1], nx, ny, nz, roadRgb);
      const v2 = deckMb.vertex(right[i + 1][0], y1 + r1, right[i + 1][1], nx, ny, nz, roadRgb);
      const v3 = deckMb.vertex(leftDeck[i + 1][0], y1 + l1, leftDeck[i + 1][1], nx, ny, nz, roadRgb);
      up(deckMb, v0, v1, v2);
      up(deckMb, v0, v2, v3);

      // 僅在水平彎道相接端點補微降圓盤端蓋;斜坡或共線分塊交界不補圓盤,避免坡面凸出半圓台階
      if (i === 0 && elev[0] > 0.25 && needsEndpointDisc(pts[0], dx / segLen, dz / segLen, slope, r, contextPieces)) {
        addTiltedDisc(deckMb, pts[0], y0, Math.min(halfW, innerHalfW[0]), roadRgb);
      }
      if (i === n - 2 && elev[n - 1] > 0.25 && needsEndpointDisc(pts[n - 1], dx / segLen, dz / segLen, slope, r, contextPieces)) {
        addTiltedDisc(deckMb, pts[n - 1], y1, Math.min(halfW, innerHalfW[n - 1]), roadRgb);
      }
    }

    // 僅柏油與補縫面有承載力，標線保留在原繪製批次，不參與車輪射線。
    for (let k = asphaltStart; k < deckMb.idx.length; k++) collision.push(deckMb.idx[k]);
    // 2. 路面標線(兩側邊線於匯流區自動斷開 + 緊靠中央護欄時黃線隨內側緣內縮，絕不被護欄吞沒)
    const edgeOff = Math.max(0.5, halfW - 0.42);
    const innerEdgeOff = innerHalfW.map((ih) => Math.max(0.4, ih - (ih < halfW - 0.05 ? 0.34 : 0.42)));
    add3DMarkStrip(deckMb, pts, deckY, miters, innerEdgeOff, 0.16, mark, r.oneway ? yellowRgb : whiteRgb, false, edgeOpen[1]);
    add3DMarkStrip(deckMb, pts, deckY, miters, -edgeOff, 0.16, mark, whiteRgb, false, edgeOpen[-1]);
    // 高架主線右側匯流／加減速車道開口處：原白實線改為白色短虛線，清楚標示可變換車道匯入區
    if (!isRamp && (r.highway === 'trunk' || r.highway === 'motorway') && edgeOpen[-1].some((open) => !open)) {
      const mergeSegs = edgeOpen[-1].map((open) => !open);
      add3DMarkStrip(deckMb, pts, deckY, miters, -edgeOff, 0.18, mark, whiteRgb, true, mergeSegs);
    }
    const lanes = r.lanes ?? bridgeProfile(r).lanes;
    if (!r.oneway) add3DMarkStrip(deckMb, pts, deckY, miters, 0, 0.16, mark, yellowRgb, false);
    for (let k = 1; k < lanes; k++) {
      const laneOffs = innerHalfW.map((ih) => -bridgeLaneOffset(r, k, ih));
      add3DMarkStrip(deckMb, pts, deckY, miters, laneOffs, 0.16, mark, whiteRgb, true);
      if (!r.oneway) add3DMarkStrip(deckMb, pts, deckY, miters, -laneOffs[0], 0.16, mark, whiteRgb, true);
    }

    // 3. 梯形斜腹箱梁底板、立體紐澤西防撞護欄(含外側隔音遮擋牆、中央分隔島防眩板、高架路燈與門架指示牌)與橋墩(barrierMb)
    const isHighwayMain = !isRamp && (r.highway === 'trunk' || r.highway === 'motorway');
    const activeSoundLowerRgb = isMotorway ? soundWallLowerMwRgb : soundWallLowerRgb;
    let pierAcc = 0;
    let glareAcc = 0;
    let soundPostAcc = 0;
    let lightAcc = cfg.lightSpacing * 0.5;
    const initDir: Pt = [pts[n - 1][0] - pts[0][0], pts[n - 1][1] - pts[0][1]];
    const initLen = Math.hypot(initDir[0], initDir[1]) || 1;
    const iux = initDir[0] / initLen;
    const iuz = initDir[1] / initLen;
    const initOwns = firstMedianOwns ?? (Math.abs(iux) > Math.abs(iuz) ? iux > 0 : Math.abs(iuz) > Math.abs(iux) ? iuz < 0 : iux > 0);
    let gantryAcc = initOwns ? cfg.gantrySpacing * 0.42 : cfg.gantrySpacing * 0.68;
    const deckOuterExt = 0.46; // 與紐澤西護欄外側底緣對齊
    const webInset = Math.min(cfg.webInset, halfW * 0.28);
    const hasMedianDeckSeg = (idx: number) =>
      idx >= 0 &&
      idx < segCount &&
      Math.max(elev[idx], elev[idx + 1]) >= cfg.minSlabY &&
      medianGap[idx] !== null &&
      medianGap[idx]! > -0.1;

    for (let i = 0; i < segCount; i++) {
      const e0 = elev[i], e1 = elev[i + 1];
      const y0 = deckY[i], y1 = deckY[i + 1];
      const maxE = Math.max(e0, e1);
      const a = pts[i], b = pts[i + 1];
      const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (segLen < 1e-3) continue;
      const sn = segNormal(a, b);
      const dir: Pt = [(b[0] - a[0]) / segLen, (b[1] - a[1]) / segLen];

      // 3a. 梯形斜腹箱梁與低段擋土牆
      if (maxE >= cfg.minSlabY) {
        const abutment0 = e0 < 3.2;
        const abutment1 = e1 < 3.2;
        const b0 = abutment0 ? groundY[i] : y0 - cfg.slabDepth;
        const b1 = abutment1 ? groundY[i + 1] : y1 - cfg.slabDepth;
        const f0 = Math.max(b0, y0 - cfg.fasciaH);
        const f1 = Math.max(b1, y1 - cfg.fasciaH);

        const lOff0 = vertexGap[i] !== null && vertexGap[i]! < 0 ? Math.min(halfW + deckOuterExt, innerHalfW[i] + 0.14) : halfW + deckOuterExt;
        const lOff1 = vertexGap[i + 1] !== null && vertexGap[i + 1]! < 0 ? Math.min(halfW + deckOuterExt, innerHalfW[i + 1] + 0.14) : halfW + deckOuterExt;
        const L0: Pt = [a[0] + miters[i][0] * lOff0, a[1] + miters[i][1] * lOff0];
        const L1: Pt = [b[0] + miters[i + 1][0] * lOff1, b[1] + miters[i + 1][1] * lOff1];
        const exit = isHighwayMain && r.oneway && !sideActive[-1][i];
        const R0: Pt = exit && !sideActive[-1][i - 1] && besideExit(right[i], dir, e0, contextPieces)
          ? right[i] : [a[0] - miters[i][0] * (halfW + deckOuterExt), a[1] - miters[i][1] * (halfW + deckOuterExt)];
        const R1: Pt = exit && !sideActive[-1][i + 1] && besideExit(right[i + 1], dir, e1, contextPieces)
          ? right[i + 1] : [b[0] - miters[i + 1][0] * (halfW + deckOuterExt), b[1] - miters[i + 1][1] * (halfW + deckOuterExt)];

        const inL = abutment0 && abutment1 ? 0 : webInset;
        const bLOff0 = Math.min(halfW - inL, lOff0 - 0.08);
        const bLOff1 = Math.min(halfW - inL, lOff1 - 0.08);
        const BL0: Pt = [a[0] + miters[i][0] * bLOff0, a[1] + miters[i][1] * bLOff0];
        const BL1: Pt = [b[0] + miters[i + 1][0] * bLOff1, b[1] + miters[i + 1][1] * bLOff1];
        const BR0: Pt = [a[0] - miters[i][0] * (halfW - inL), a[1] - miters[i][1] * (halfW - inL)];
        const BR1: Pt = [b[0] - miters[i + 1][0] * (halfW - inL), b[1] - miters[i + 1][1] * (halfW - inL)];

        if (trim) {
          const back: Pt = [-dir[0], -dir[1]];
          // 升降交界由箱梁一側補，包含低端正好位於分塊邊界的情形。
          if (abutment0 !== abutment1) {
            const k = abutment0 ? i : i + 1;
            const toward = abutment0 ? dir : back;
            const bottom = abutment0 ? b0 : b1, top = abutment0 ? f0 : f1;
            const offset = Math.min(halfW, (abutment0 ? lOff0 : lOff1) - 0.08);
            const base: Pt = [pts[k][0] + miters[k][0] * offset, pts[k][1] + miters[k][1] * offset];
            addWebEnd(trim, abutment0 ? L0 : L1, abutment0 ? BL0 : BL1, base, bottom, top, toward, slabWebRgb);
            addWebEnd(trim, abutment0 ? R0 : R1, abutment0 ? BR0 : BR1, right[k], bottom, top, toward, slabWebRgb);
          }
          // 只有整段落地的擋土牆需要裙邊，跨到懸空箱梁的斜段下方必須留空。
          if (abutment0 && abutment1) {
            addBridgeSkirt(trim, BL0, BL1, b0, b1, sn, surface ?? terrain, slabWebRgb);
            addBridgeSkirt(trim, BR0, BR1, b0, b1, [-sn[0], -sn[1]], surface ?? terrain, slabWebRgb);
          }
          // 只封地圖外框被裁斷的實體端面。分格接點和內部匯流口不重複封板。
          for (const start of [true, false]) {
            if (start ? i !== 0 || !onWorldEdge(a) : i + 1 !== segCount || !onWorldEdge(b)) continue;
            const normal: Corner3 = start ? [back[0], 0, back[1]] : [dir[0], 0, dir[1]];
            const point = (p: Pt, y: number): Corner3 => [p[0], y, p[1]];
            const l = start ? L0 : L1, r = start ? R0 : R1;
            const y = start ? y0 : y1, f = start ? f0 : f1, base = start ? b0 : b1;
            quad(trim, [point(l, y), point(r, y), point(r, f), point(l, f)], normal, slabSideRgb);
            if (f > base + 0.02)
              quad(trim, [point(l, f), point(r, f), point(start ? BR0 : BR1, base), point(start ? BL0 : BL1, base)], normal, slabWebRgb);
          }
        }

        // 懸空箱梁底板(朝下)
        if (!abutment0 || !abutment1) {
          quad(barrierMb, [[BL0[0], b0, BL0[1]], [BL1[0], b1, BL1[1]], [BR1[0], b1, BR1[1]], [BR0[0], b0, BR0[1]]], [0, -1, 0], slabBottomRgb);
        }
        // 左側外翼垂直緣(fascia) + 梯形斜腹板(web)
        fascia([[L0[0], f0, L0[1]], [L0[0], y0, L0[1]], [L1[0], y1, L1[1]], [L1[0], f1, L1[1]]], [sn[0], 0, sn[1]], isRamp && !edgeOpen[1][i]);
        if (f0 > b0 + 0.02 || f1 > b1 + 0.02) {
          quad(barrierMb, [[BL0[0], b0, BL0[1]], [L0[0], f0, L0[1]], [L1[0], f1, L1[1]], [BL1[0], b1, BL1[1]]], [sn[0] * 0.7, -0.7, sn[1] * 0.7], slabWebRgb);
        }
        // 右側外翼垂直緣(fascia) + 梯形斜腹板(web)
        fascia([[R1[0], f1, R1[1]], [R1[0], y1, R1[1]], [R0[0], y0, R0[1]], [R0[0], f0, R0[1]]], [-sn[0], 0, -sn[1]], !!isHighwayMain && !edgeOpen[-1][i]);
        if (f0 > b0 + 0.02 || f1 > b1 + 0.02) {
          quad(barrierMb, [[BR1[0], b1, BR1[1]], [R1[0], f1, R1[1]], [R0[0], f0, R0[1]], [BR0[0], b0, BR0[1]]], [-sn[0] * 0.7, -0.7, -sn[1] * 0.7], slabWebRgb);
        }

        // 3b. 雙向平行主線中央分隔島補縫橋面板（緊貼或重疊 gap ≤ -0.1 m 時省略，彎道寬度最高擴充覆蓋 8.5 m 並於起訖端封口）
        if (hasMedianDeckSeg(i)) {
          const innerOff0 = Math.max(0, innerHalfW[i] - 0.05);
          const innerOff1 = Math.max(0, innerHalfW[i + 1] - 0.05);
          const I0: Pt = [a[0] + miters[i][0] * innerOff0, a[1] + miters[i][1] * innerOff0];
          const I1: Pt = [b[0] + miters[i + 1][0] * innerOff1, b[1] + miters[i + 1][1] * innerOff1];
          const M0: Pt = [a[0] + miters[i][0] * (halfW + vertexBridgeOut[i]), a[1] + miters[i][1] * (halfW + vertexBridgeOut[i])];
          const M1: Pt = [b[0] + miters[i + 1][0] * (halfW + vertexBridgeOut[i + 1]), b[1] + miters[i + 1][1] * (halfW + vertexBridgeOut[i + 1])];
          orientedQuad(barrierMb, [[I0[0], y0 - 0.015, I0[1]], [M0[0], y0 - 0.015, M0[1]], [M1[0], y1 - 0.015, M1[1]], [I1[0], y1 - 0.015, I1[1]]], [0, 1, 0], medianDeckRgb);
          orientedQuad(barrierMb, [[M0[0], f0, M0[1]], [I0[0], f0, I0[1]], [I1[0], f1, I1[1]], [M1[0], f1, M1[1]]], [0, -1, 0], slabBottomRgb);
          if (!hasMedianDeckSeg(i - 1)) {
            orientedQuad(barrierMb, [[M0[0], f0, M0[1]], [M0[0], y0 - 0.015, M0[1]], [I0[0], y0 - 0.015, I0[1]], [I0[0], f0, I0[1]]], [-dir[0], 0, -dir[1]], slabSideRgb);
          }
          if (!hasMedianDeckSeg(i + 1)) {
            orientedQuad(barrierMb, [[I1[0], f1, I1[1]], [I1[0], y1 - 0.015, I1[1]], [M1[0], y1 - 0.015, M1[1]], [M1[0], f1, M1[1]]], [dir[0], 0, dir[1]], slabSideRgb);
          }
        }
      } else if (trim && maxE > 0.05) {
        // 低於箱梁起點的引道仍有高度，側面從原斜接柏油邊及橫坡接回地表。
        addBridgeSkirt(trim, leftDeck[i], leftDeck[i+1], y0 + (bank?.[i][0] ?? 0), y1 + (bank?.[i+1][0] ?? 0), sn, surface ?? terrain, slabSideRgb);
        addBridgeSkirt(trim, right[i], right[i+1], y0 + (bank?.[i][1] ?? 0), y1 + (bank?.[i+1][1] ?? 0), [-sn[0], -sn[1]], surface ?? terrain, slabSideRgb);
      }

      // 3c. 立體紐澤西防撞護欄（含斜腳、厚實頂帽、外側隔音遮擋牆、防眩板、高架路燈與開口封端）
      if (maxE >= cfg.minBarrierY) {
        const bh0 = Math.min(cfg.barrierH, Math.max(0.22, e0 * 1.15));
        const bh1 = Math.min(cfg.barrierH, Math.max(0.22, e1 * 1.15));
        const rh = cfg.railH;

        for (const side of [1, -1] as const) {
          if (!sideActive[side][i]) continue;
          const isMedianSide = side === 1 && medianGap[i] !== null;
          // 雙向平行主線（gap ≤ maxMedianGap）時使用逐頂點共享的置中偏移，確保每段護欄接點 100% 密合無縫
          const useSharedShift = isMedianSide && medianGap[i]! <= cfg.maxMedianGap;
          const outShift0 = useSharedShift ? vertexOutShift[i] : 0;
          const outShift1 = useSharedShift ? vertexOutShift[i + 1] : 0;
          const outShiftMid = (outShift0 + outShift1) * 0.5;

          const base0 = footY(i, side, outShift0), base1 = footY(i + 1, side, outShift1);
          const s0 = jerseySection(a, miters[i], base0, bh0, rh, halfW, side, outShift0);
          const s1 = jerseySection(b, miters[i + 1], base1, bh1, rh, halfW, side, outShift1);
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
          // 僅標示同向匯流開口重新起牆的位置。一般分格截斷、橋頭與中央分隔帶不畫。
          if (trim && i > 0 && !edgeOpen[side][i - 1] && !isMedianSide && e0 >= 4 && r.oneway &&
            ((side === -1 && isHighwayMain) || (side === 1 && isRamp))) markDivider(trim, s0, dir);
          if (!nextOn) emitJerseyEndCap(barrierMb, s1, [dir[0], 0, dir[1]], barrierOuterRgb, activeRailRgb);
          // 共用中央護欄切回單側時，前後段都 active 卻實際分離。只封露出的斷面，不橫跨分流口。
          if (trim && side === 1) {
            if (prevOn && isMedianSide !== (medianGap[i - 1] !== null) && Math.abs(vertexOutShift[i]) > 0.60)
              emitJerseyEndCap(trim, s0, [-dir[0], 0, -dir[1]], barrierOuterRgb, activeRailRgb);
            if (nextOn && isMedianSide !== (medianGap[i + 1] !== null) && Math.abs(vertexOutShift[i + 1]) > 0.60)
              emitJerseyEndCap(trim, s1, [dir[0], 0, dir[1]], barrierOuterRgb, activeRailRgb);
          }

          // 外側高架隔音遮擋牆（單行高架主線嚴格只畫在右側外側 side=-1，左側永遠為中央分隔帶不長隔音牆）
          const isOuterSide = r.oneway ? side === -1 : !isMedianSide;
          if (isHighwayMain && isOuterSide && bh0 >= cfg.barrierH * 0.85 && bh1 >= cfg.barrierH * 0.85) {
            const wBase0 = base0 + bh0 + rh;
            const wBase1 = base1 + bh1 + rh;
            const lowH = cfg.soundWallH * 0.50;
            const topH = cfg.soundWallH;
            const wOffIn = halfW + 0.16;
            const wOffOut = halfW + 0.26;
            const wp = (pt: Pt, m: Pt, off: number, y: number): [number, number, number] => [
              pt[0] + m[0] * off * side,
              y,
              pt[1] + m[1] * off * side,
            ];
            const inNrm: [number, number, number] = [inX, 0, inZ];
            const outNrm: [number, number, number] = [outX, 0, outZ];
            // 下段吸音金屬板（內外兩面）
            orientedQuad(barrierMb, [wp(a, miters[i], wOffIn, wBase0), wp(b, miters[i + 1], wOffIn, wBase1), wp(b, miters[i + 1], wOffIn, wBase1 + lowH), wp(a, miters[i], wOffIn, wBase0 + lowH)], inNrm, activeSoundLowerRgb);
            orientedQuad(barrierMb, [wp(a, miters[i], wOffOut, wBase0), wp(b, miters[i + 1], wOffOut, wBase1), wp(b, miters[i + 1], wOffOut, wBase1 + lowH), wp(a, miters[i], wOffOut, wBase0 + lowH)], outNrm, activeSoundLowerRgb);
            // 上段淡藍灰半透感隔音屏（內外兩面）
            orientedQuad(barrierMb, [wp(a, miters[i], wOffIn, wBase0 + lowH), wp(b, miters[i + 1], wOffIn, wBase1 + lowH), wp(b, miters[i + 1], wOffIn, wBase1 + topH), wp(a, miters[i], wOffIn, wBase0 + topH)], inNrm, soundWallUpperRgb);
            orientedQuad(barrierMb, [wp(a, miters[i], wOffOut, wBase0 + lowH), wp(b, miters[i + 1], wOffOut, wBase1 + lowH), wp(b, miters[i + 1], wOffOut, wBase1 + topH), wp(a, miters[i], wOffOut, wBase0 + topH)], outNrm, soundWallUpperRgb);
            // 頂部金屬收邊框
            orientedQuad(barrierMb, [wp(a, miters[i], wOffIn, wBase0 + topH), wp(b, miters[i + 1], wOffIn, wBase1 + topH), wp(b, miters[i + 1], wOffOut, wBase1 + topH), wp(a, miters[i], wOffOut, wBase0 + topH)], [0, 1, 0], soundWallFrameRgb);
            // 隔音牆起訖端柱與直立鋼構 H 型柱（每 soundWallPostSpacing 公尺一根）
            if (!prevOn) {
              const p0x = a[0] + miters[i][0] * (halfW + 0.21) * side;
              const p0z = a[1] + miters[i][1] * (halfW + 0.21) * side;
              addBox(barrierMb, [p0x, p0z], dir, 0.09, 0.10, wBase0, wBase0 + topH + 0.05, soundWallFrameRgb, false);
            }
            if (!nextOn) {
              const p1x = b[0] + miters[i + 1][0] * (halfW + 0.21) * side;
              const p1z = b[1] + miters[i + 1][1] * (halfW + 0.21) * side;
              addBox(barrierMb, [p1x, p1z], dir, 0.09, 0.10, wBase1, wBase1 + topH + 0.05, soundWallFrameRgb, false);
            }
            soundPostAcc += segLen;
            if (soundPostAcc >= cfg.soundWallPostSpacing) {
              soundPostAcc = 0;
              const px = (a[0] + b[0]) * 0.5 + (miters[i][0] + miters[i + 1][0]) * 0.5 * (halfW + 0.21) * side;
              const pz = (a[1] + b[1]) * 0.5 + (miters[i][1] + miters[i + 1][1]) * 0.5 * (halfW + 0.21) * side;
              const py = (wBase0 + wBase1) * 0.5;
              addBox(barrierMb, [px, pz], dir, 0.08, 0.09, py, py + topH + 0.05, soundWallFrameRgb, false);
            }
          }

          // 中央分隔島防眩板（每 glareSpacing 公尺立一片垂直綠色防眩葉片）
          if (isMedianSide && bh0 >= cfg.barrierH * 0.85) {
            glareAcc += segLen;
            if (glareAcc >= cfg.glareSpacing) {
              glareAcc = 0;
              const mx = (a[0] + b[0]) * 0.5 + (miters[i][0] + miters[i + 1][0]) * 0.5 * (halfW + 0.21 + outShiftMid);
              const mz = (a[1] + b[1]) * 0.5 + (miters[i][1] + miters[i + 1][1]) * 0.5 * (halfW + 0.21 + outShiftMid);
              const my = (base0 + base1) * 0.5 + (bh0 + bh1) * 0.5 + rh;
              addBox(barrierMb, [mx, mz], dir, 0.08, 0.18, my, my + 0.62, glareRgb, false);
            }
          }
        }
      }

      // 3d. 高架橋面專屬路燈與門架式地名／方向指示牌（僅台 74 與國道主線）
      if (isHighwayMain && (e0 + e1) * 0.5 >= 3.5) {
        const midY = (y0 + y1) * 0.5;
        const midPt: Pt = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
        const midMiter: Pt = [(miters[i][0] + miters[i + 1][0]) * 0.5, (miters[i][1] + miters[i + 1][1]) * 0.5];

        // 路燈：雙向平行主線時固定立於共享中央分隔護欄頂部（雙臂），分離獨立單橋時立於右側外側護欄（單臂）
        lightAcc += segLen;
        if (lightAcc >= cfg.lightSpacing) {
          lightAcc = 0;
          const hasTightMedian = medianGap[i] !== null && medianGap[i]! <= cfg.maxMedianGap;
          if (hasTightMedian && sideActive[1][i]) {
            const outShift = (vertexOutShift[i] + vertexOutShift[i + 1]) * 0.5;
            const lp: Pt = [midPt[0] + midMiter[0] * (halfW + 0.21 + outShift), midPt[1] + midMiter[1] * (halfW + 0.21 + outShift)];
            addHighwayStreetLight(barrierMb, lp, dir, sn, midY + cfg.barrierH + cfg.railH, true, -1, lightPoleRgb, lightHeadRgb, lightLampRgb);
          } else if (!hasTightMedian && sideActive[-1][i]) {
            const lp: Pt = [midPt[0] - midMiter[0] * (halfW + 0.21), midPt[1] - midMiter[1] * (halfW + 0.21)];
            addHighwayStreetLight(barrierMb, lp, dir, sn, midY + cfg.barrierH + cfg.railH, false, 1, lightPoleRgb, lightHeadRgb, lightLampRgb);
          }
        }

        // 門架式方向與地名指示牌（左右鋼柱一律對齊中央與外側護欄頂帽中心，匯流開口處不立柱擋車，BUG-010）
        gantryAcc += segLen;
        if (gantryAcc >= cfg.gantrySpacing && sideActive[-1][i]) {
          gantryAcc = 0;
          const midGap = medianGap[i];
          const hasTight = midGap !== null && midGap <= cfg.maxMedianGap;
          const leftOutShift = hasTight ? (vertexOutShift[i] + vertexOutShift[i + 1]) * 0.5 : 0;
          const leftSpanHalf = halfW + 0.21 + leftOutShift;
          addHighwayGantrySign(
            barrierMb,
            midPt,
            dir,
            sn,
            leftSpanHalf,
            halfW + 0.21,
            midY,
            lanes,
            isMotorway,
            gantrySteelRgb,
            signGreenRgb,
            signWhiteRgb,
            signBackRgb,
            shieldRedRgb,
            shieldBlueRgb,
          );
        }
      }

      // 4. 下方混凝土橋墩，碰到下層車道就延長此跨，下一段重新尋找落點。
      pierAcc += segLen;
      if (pierAcc >= cfg.pierSpacing && (e0 + e1) * 0.5 >= cfg.minPierY) {
        const mid: Pt = [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5];
        const midY = (y0 + y1) * 0.5 - cfg.slabDepth;
        const foot = terrain?.sampleY(...mid) ?? 0;
        const capHalf = Math.max(2.2, halfW * 0.78);
        const shaftRadius = Math.hypot(...cfg.pierHalf) + 0.15;
        const capRadius = Math.hypot(capHalf, cfg.pierHalf[0] + 0.15) + 0.15;
        const blocked = (road: { pts: Pt[]; width: number; elev?: number[] }) =>
          crossesLowerRoad(mid, midY - cfg.capH, shaftRadius, capRadius, road, terrain);
        const tooCloseToPier = placedPiers.some((p) => Math.hypot(p[0] - mid[0], p[1] - mid[1]) < 14);
        if (!tooCloseToPier && midY > foot + 2.0 && !groundRoads.some(blocked)
          && !contextPieces.some((other) => !isSameRoad(r, other) && blocked(other))) {
          pierAcc = 0;
          placedPiers.push(mid);
          addBox(barrierMb, mid, dir, cfg.pierHalf[0], cfg.pierHalf[1], foot, midY - cfg.capH, pierRgb, false);
          addBox(barrierMb, mid, [-dir[1], dir[0]], capHalf, cfg.pierHalf[0] + 0.15, midY - cfg.capH, midY, pierRgb);
          if (trim) addPierTrim(trim, mid, dir, cfg.pierHalf, foot, surface ?? terrain, pierRgb,
            midY, capHalf, halfW - webInset, segLen, y1 - y0);
        }
      }
    }

    // 5. 世界邊界高架端點橫向封閉護欄（BUG-006）：防止國道／台 74 觸及地圖邊界敞開墜落
    if (worldBounds) {
      const emitEndBarricade = (endIdx: number, inDir: Pt) => {
        const ep = pts[endIdx];
        const ee = elev[endIdx];
        if (ee < cfg.minBarrierY || !onWorldEdge(ep)) return;
        const baseY = deckY[endIdx];
        const iHalf = innerHalfW[endIdx];
        const spanHalf = (iHalf + halfW) * 0.5 + 0.35;
        const shiftLeft = (iHalf - halfW) * 0.5;
        const snEnd: Pt = [-inDir[1], inDir[0]];
        // 往橋內退縮 0.8 m 立起橫向混凝土牆 + 紅白相間警示擋板（同步進入 Rapier 碰撞體）
        const cx = ep[0] + inDir[0] * 0.8 + snEnd[0] * shiftLeft;
        const cz = ep[1] + inDir[1] * 0.8 + snEnd[1] * shiftLeft;
        addBox(barrierMb, [cx, cz], inDir, 0.45, spanHalf, baseY - 0.15, baseY + cfg.barrierH + 0.15, barrierInnerRgb);
        const stripes = Math.max(4, Math.round((spanHalf * 2) / 1.1));
        const stripeW = (spanHalf * 2) / stripes;
        for (let s = 0; s < stripes; s++) {
          const u = -spanHalf + (s + 0.5) * stripeW;
          const sx = cx + snEnd[0] * u;
          const sz = cz + snEnd[1] * u;
          const rgb = s % 2 === 0 ? shieldRedRgb : signWhiteRgb;
          addBox(barrierMb, [sx, sz], inDir, 0.18, stripeW * 0.49, baseY + cfg.barrierH + 0.15, baseY + cfg.barrierH + 0.78, rgb);
        }
      };
      const d0x = pts[1][0] - pts[0][0], d0z = pts[1][1] - pts[0][1];
      const l0 = Math.hypot(d0x, d0z);
      if (l0 >= 1e-3) emitEndBarricade(0, [d0x / l0, d0z / l0]);
      const d1x = pts[n - 2][0] - pts[n - 1][0], d1z = pts[n - 2][1] - pts[n - 1][1];
      const l1 = Math.hypot(d1x, d1z);
      if (l1 >= 1e-3) emitEndBarricade(n - 1, [d1x / l1, d1z / l1]);
    }
  }
  return Uint32Array.from(collision);
}

// 只索引低端有橫坡的橋板，不持有整個區塊或依賴區塊載入順序。
type Corner3 = [number, number, number];
const approaches = new WeakMap<RoadWay, [Corner3, Corner3, Corner3, Corner3][]>();
export function indexApproach(way: RoadWay, piece: ElevatedRoadPiece, context: readonly ElevatedRoadPiece[],
  terrain: ElevationSampler, surface: ElevationSampler) {
  const p = deckProfile(piece, context, ELEVATED_ROAD_CFG, terrain, surface);
  if (!p?.bank) return;
  const list = approaches.get(way) ?? [];
  const vertex = (i: number, side: 0 | 1): Corner3 => {
    const [x, z] = side ? p.right[i] : p.leftDeck[i];
    return [x, z, p.deckY[i] + p.bank![i][side] - ELEVATED_ROAD_CFG.yRoad];
  };
  for (let i = 0; i + 1 < p.n; i++) {
    if (Math.min(p.elev[i], p.elev[i + 1]) >= ELEVATED_ROAD_CFG.minBarrierY) continue;
    list.push([vertex(i, 0), vertex(i, 1), vertex(i + 1, 1), vertex(i + 1, 0)]);
  }
  approaches.set(way, list);
}

/** 僅在已選定的道路及低端取樣，避免同座標的高架或鄰近地面道路互相吸附。 */
export function approachY(way: RoadWay, segment: number, x: number, z: number) {
  const e = way.elev;
  if (!e || Math.min(e[segment], e[segment + 1]) >= ELEVATED_ROAD_CFG.minBarrierY) return;
  const plates = approaches.get(way);
  if (!plates) return;
  const hit = (a: Corner3, b: Corner3, c: Corner3) => {
    const dx = x - a[0], dz = z - a[1], ux = b[0] - a[0], uz = b[1] - a[1];
    const vx = c[0] - a[0], vz = c[1] - a[1], det = ux * vz - uz * vx;
    if (Math.abs(det) < 1e-9) return;
    const u = (dx * vz - dz * vx) / det, v = (ux * dz - uz * dx) / det;
    if (u < -1e-7 || v < -1e-7 || u + v > 1.0000001) return;
    return a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]);
  };
  for (const [a, b, c, d] of plates) {
    const y = hit(a, b, c) ?? hit(a, c, d);
    if (y !== undefined) return y;
  }
}
