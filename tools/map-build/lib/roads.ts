// 道路:可行駛判定、路寬規則(建置端;帶狀路面網格在 src/world/gen/ribbon.ts)。
// 路寬預設值來自 production-plan.md §4.3(未經實測);政府路寬換算見 decisions/0011。
import type { Pt } from '../../../src/world/gen/geom';

export const DRIVABLE = new Set([
  'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'unclassified', 'residential',
  'living_street', 'service', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link',
  'tertiary_link',
]);

/** 雙向道路的預設總寬(公尺) */
const DEFAULT_WIDTH: Record<string, number> = {
  motorway: 24,
  trunk: 24,
  primary: 24,
  secondary: 18,
  tertiary: 12,
  unclassified: 7,
  residential: 7,
  living_street: 6,
  service: 4.5,
  motorway_link: 7,
  trunk_link: 7,
  primary_link: 7,
  secondary_link: 7,
  tertiary_link: 7,
};

const LANE_WIDTH = 3.3;
const SHOULDER = 1.0;

/** 台灣國道／快速道路／交流道匝道真實寬度規範（高公局／公路局標準） */
const HIGHWAY_SPEC: Record<string, { laneW: number; shoulder: number; defaultLanes: number; maxLanes?: number }> = {
  motorway: { laneW: 3.65, shoulder: 3.25, defaultLanes: 3 },      // 3.65m/道 + 外路肩2.5m + 內路肩0.75m (3道≈14.2m, 4道≈17.85m)
  trunk: { laneW: 3.5, shoulder: 2.0, defaultLanes: 3 },           // 3.5m/道 + 外路肩1.5m + 內路肩0.5m (3道≈12.5m, 4道≈16.0m)
  motorway_link: { laneW: 3.5, shoulder: 2.0, defaultLanes: 1, maxLanes: 2 }, // 單線匝道含雙側路肩 ≈ 5.5m; 雙線 ≈ 9.0m (濾除 OSM 誤填主線 4 道)
  trunk_link: { laneW: 3.5, shoulder: 2.0, defaultLanes: 1, maxLanes: 2 },    // 單線匝道含雙側路肩 ≈ 5.5m; 雙線 ≈ 9.0m (濾除 OSM 誤填主線 4 道)
};

export function isDrivable(tags: Record<string, string>): boolean {
  if (!DRIVABLE.has(tags.highway)) return false;
  if (tags.area === 'yes') return false;
  if (tags.access === 'no' || tags.access === 'private') return false;
  if (tags.highway === 'service' && (tags.service === 'parking_aisle' || tags.service === 'drive-through')) return false;
  return true;
}

export function isOneway(tags: Record<string, string>): boolean {
  return tags.oneway === 'yes' || tags.oneway === '1' || tags.oneway === '-1' || tags.junction === 'roundabout';
}

/**
 * 路寬規則:
 * 1. overrides(依 OSM id)優先
 * 2. 國道(motorway)、快速道路(trunk)與交流道匝道(*_link):依台灣規範(車道寬 + 內外路肩)
 * 3. 一般道路有 lanes 標籤:車道數 × 3.3 m + 路肩 1 m
 * 4. 依道路等級的預設總寬;單行道(非匝道)取一半,最少 4.5 m
 */
export function roadWidth(id: number, tags: Record<string, string>, overrides: Record<string, number>): number {
  if (overrides[String(id)]) return overrides[String(id)];
  const lanes = parseFloat(tags.lanes);
  const spec = HIGHWAY_SPEC[tags.highway];
  if (spec) {
    // 部分 OSM 交流道匝道誤複製主線 lanes=4（如太原／松竹／崇德交流道），超過 maxLanes 時改回預設單線道
    const valid = Number.isFinite(lanes) && lanes > 0 && (!spec.maxLanes || lanes <= spec.maxLanes);
    const n = valid ? lanes : spec.defaultLanes;
    return n * spec.laneW + spec.shoulder;
  }
  if (Number.isFinite(lanes) && lanes > 0) return lanes * LANE_WIDTH + SHOULDER;
  const base = DEFAULT_WIDTH[tags.highway] ?? 7;
  if (isOneway(tags) && !tags.highway.endsWith('_link')) return Math.max(4.5, base / 2);
  return base;
}

/** 這些路段不套政府路寬(調查報告 docs/research/road-width-data.md §5:容易抓到旁邊道路的寬度) */
function govExcluded(tags: Record<string, string>): boolean {
  if (tags.highway === 'motorway' || tags.highway === 'trunk' || tags.highway.endsWith('_link')) return true;
  if (tags.bridge && tags.bridge !== 'no') return true;
  return parseFloat(tags.layer) > 0;
}

/** 單側人行道寬(公尺),依政府計畫路寬分級;巷弄(< 8 m)不畫。數值為 Claude 的初值,建全區時依截圖調整(0011) */
export function sidewalkForGov(gov: number): number {
  if (gov < 8) return 0;
  if (gov < 12) return 1.5;
  if (gov < 20) return 2.5;
  return 4;
}

export interface WidthResult {
  width: number; // 路面寬
  sidewalk: number; // 單側人行道寬,0 = 不畫
  from: 'gov' | 'default' | 'override';
  /** 用政府路寬時:政府寬扣掉兩側人行道後的「整條路」路面寬,之後依平行 way 數平分(splitWidth) */
  carriage?: number;
}

/** 單一 way 的路面寬上下限(公尺) */
const MIN_WIDTH = 3;
const MAX_WIDTH = 30;

/**
 * 道路寬度(decisions/0011 (a)):
 * - 手動 override 優先
 * - 有政府路寬且不在排除名單:整條路的路面 = 政府寬 − 2 × 人行道(carriage);
 *   同一條路在 OSM 拆成幾條平行 way(分隔幹道、快慢車道)時,建置端再用 splitWidth() 平分
 * - 其餘用 roadWidth() 的預設規則,人行道沿用 M0 的 2.5 m
 * service、living_street、匝道一律不畫人行道。
 */
export function resolveWidth(
  id: number,
  tags: Record<string, string>,
  overrides: Record<string, number>,
  gov: Record<string, { w: number }>,
): WidthResult {
  const noSidewalk = ['service', 'living_street', 'motorway', 'trunk'].includes(tags.highway) || tags.highway.endsWith('_link');
  if (overrides[String(id)]) return { width: overrides[String(id)], sidewalk: noSidewalk ? 0 : 2.5, from: 'override' };
  const g = gov[String(id)]?.w;
  const unnamedWide = !tags.name && g >= 20;
  if (g && !govExcluded(tags) && !unnamedWide) {
    const sw = noSidewalk ? 0 : sidewalkForGov(g);
    const carriage = g - 2 * sw;
    return { width: splitWidth(carriage, 1), sidewalk: sw, from: 'gov', carriage };
  }
  return defaultWidth(id, tags, overrides);
}

export function defaultWidth(id: number, tags: Record<string, string>, overrides: Record<string, number>): WidthResult {
  const noSidewalk = ['service', 'living_street', 'motorway', 'trunk'].includes(tags.highway) || tags.highway.endsWith('_link');
  return { width: roadWidth(id, tags, overrides), sidewalk: noSidewalk ? 0 : 2.5, from: 'default' };
}

/** 整條路的路面寬平分給 n 條平行 way */
export function splitWidth(carriage: number, n: number): number {
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, carriage / Math.max(1, n)));
}

// ---- 平行 way 與沿河道路的判定(建置端,幾何以世界座標公尺計) ----

/** 折線上依長度比例 t(0–1)取點與該處方向 */
export function sampleAt(line: Pt[], t: number): { p: Pt; dir: Pt } {
  let total = 0;
  for (let i = 1; i < line.length; i++) total += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
  let target = total * t;
  for (let i = 1; i < line.length; i++) {
    const dx = line[i][0] - line[i - 1][0];
    const dz = line[i][1] - line[i - 1][1];
    const l = Math.hypot(dx, dz);
    if (target <= l || i === line.length - 1) {
      const k = l > 0 ? Math.min(1, target / l) : 0;
      return { p: [line[i - 1][0] + dx * k, line[i - 1][1] + dz * k], dir: l > 0 ? [dx / l, dz / l] : [1, 0] };
    }
    target -= l;
  }
  return { p: line[0], dir: [1, 0] };
}

/**
 * 點到折線的最近距離、最近那一段的方向,以及最近點是否落在折線端點外(atEnd)。
 * atEnd 時代表 p 不在 line 的「旁邊」而是在它前後的延長方向(例如同一條路前後相接的下一段)。
 */
export function nearestOnLine(p: Pt, line: Pt[]): { d: number; dir: Pt; atEnd: boolean } {
  let best = { d: Infinity, dir: [1, 0] as Pt, atEnd: false };
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1];
    const dx = line[i][0] - ax;
    const dz = line[i][1] - az;
    const l2 = dx * dx + dz * dz;
    const raw = l2 > 0 ? ((p[0] - ax) * dx + (p[1] - az) * dz) / l2 : 0;
    const t = Math.max(0, Math.min(1, raw));
    const d = Math.hypot(p[0] - (ax + dx * t), p[1] - (az + dz * t));
    if (d < best.d) {
      const l = Math.sqrt(l2) || 1;
      best = { d, dir: [dx / l, dz / l], atEnd: (i === 1 && raw < 0) || (i === line.length - 1 && raw > 1) };
    }
  }
  return best;
}

/**
 * 依相鄰平行單行車道的真實中心距夾制路寬，防止雙向高架主線（台 74／國道一號）
 * 或一般平面分隔幹道（快慢／對向車道，如太原路三段）彼此寬度重疊造成雙護欄／雙白線打架。
 * 回傳被夾制修正的路段數。
 */
export function clampParallelRoadWidths(
  roads: { osmId: number; name: string; highway: string; oneway: boolean; width: number; lanes?: number; pts: number[] }[],
  quant = 10,
): number {
  const isHighwayMain = (hw: string) => hw === 'trunk' || hw === 'motorway';
  const isLink = (hw: string) => hw.endsWith('_link');

  const lines: Pt[][] = roads.map((r) => {
    const out: Pt[] = [];
    for (let i = 0; i + 1 < r.pts.length; i += 2) out.push([r.pts[i] / quant, r.pts[i + 1] / quant]);
    return out;
  });

  // 建立 60 m 空間格網加速平行鄰路查詢（僅收錄非匝道的單行道）
  const CELL = 60;
  const grid = new Map<string, number[]>();
  roads.forEach((r, idx) => {
    if (!r.oneway || isLink(r.highway) || lines[idx].length < 2) return;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [x, z] of lines[idx]) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    for (let gx = Math.floor((x0 - 30) / CELL); gx <= Math.floor((x1 + 30) / CELL); gx++) {
      for (let gz = Math.floor((z0 - 30) / CELL); gz <= Math.floor((z1 + 30) / CELL); gz++) {
        const k = `${gx},${gz}`;
        let arr = grid.get(k);
        if (!arr) grid.set(k, (arr = []));
        arr.push(idx);
      }
    }
  });

  const origWidths = roads.map((r) => r.width);
  const newWidths = [...origWidths];

  roads.forEach((a, ia) => {
    if (!a.oneway || isLink(a.highway) || lines[ia].length < 2) return;
    const hwA = isHighwayMain(a.highway);
    if (!hwA && !a.name) return;

    const ts = hwA ? [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9] : [0.25, 0.5, 0.75];
    const samples = ts.map((t) => sampleAt(lines[ia], t));
    const candidates = new Set<number>();
    for (const s of samples) {
      const k = `${Math.floor(s.p[0] / CELL)},${Math.floor(s.p[1] / CELL)}`;
      for (const ib of grid.get(k) ?? []) {
        if (ib !== ia) candidates.add(ib);
      }
    }

    let clamped = origWidths[ia];
    for (const ib of candidates) {
      const b = roads[ib];
      const hwB = isHighwayMain(b.highway);
      if (hwA !== hwB) continue;
      if (hwA) {
        if (a.highway !== b.highway) continue;
      } else {
        if (a.name !== b.name) continue;
      }

      const dists: number[] = [];
      let oppVotes = 0;
      for (const s of samples) {
        const near = nearestOnLine(s.p, lines[ib]);
        if (near.atEnd || near.d < 3.0 || near.d > 28.0) continue;
        const dot = s.dir[0] * near.dir[0] + s.dir[1] * near.dir[1];
        if (Math.abs(dot) < 0.88) continue;
        dists.push(near.d);
        if (dot < 0) oppVotes++;
      }
      // 短銜接路段（< 120 m，如太原路三段快慢車道匯合處）允許 1 點命中即夾制，避免突然爆寬
      let lenA = 0;
      for (let k = 1; k < lines[ia].length; k++) lenA += Math.hypot(lines[ia][k][0] - lines[ia][k - 1][0], lines[ia][k][1] - lines[ia][k - 1][1]);
      if (dists.length < (hwA || lenA < 120 ? 1 : 2)) continue;
      dists.sort((x, y) => x - y);
      // 高架長路段取 20% 分位數避免單一極端縮口把全線壓過窄；平面道路取中位數
      const D = hwA ? dists[Math.floor(dists.length * 0.2)] : dists[Math.floor(dists.length / 2)];
      const isOpp = oppVotes >= Math.ceil(dists.length / 2);

      const wA = origWidths[ia];
      const wB = origWidths[ib];
      if (hwA && isOpp) {
        // 高架／國道對向主線：留出 0.65 m 給單一中央紐澤西護欄，且主線保底 9.0 m（3 線道）
        const maxW = Math.max(9.0, D - 0.65);
        if (clamped > maxW) clamped = maxW;
      } else {
        // 一般平面分隔幹道（快慢車道或對向車道）：僅在確實重疊時按比例縮回貼齊
        const margin = isOpp ? 0.5 : 0.3;
        if ((wA + wB) * 0.5 > D - margin) {
          const allowed = Math.max(3.5, (D - margin) * 2 * (wA / (wA + wB)));
          if (clamped > allowed) clamped = allowed;
        }
      }
    }

    newWidths[ia] = Math.round(clamped * 100) / 100;
  });

  let count = 0;
  for (let i = 0; i < roads.length; i++) {
    if (newWidths[i] < origWidths[i] - 0.05) {
      roads[i].width = newWidths[i];
      if (isHighwayMain(roads[i].highway) && roads[i].lanes) {
        // 依夾制後的真實寬度同步調整車道數（例如台 74 9.35 m → 3 線道）
        const maxLanes = Math.max(2, Math.floor((newWidths[i] - 0.5) / 2.9));
        if (roads[i].lanes! > maxLanes) roads[i].lanes = maxLanes;
      }
      count++;
    }
  }
  return count;
}

const SAMPLES = [0.25, 0.5, 0.75];
/** 方向夾角在 ±25° 內(或反向)視為平行 */
const PARALLEL_COS = Math.cos((25 * Math.PI) / 180);

/** other 是否在 line 旁 radius 內平行(3 個取樣點中至少 2 個符合;前後相接的同名路段不算) */
export function runsAlongside(line: Pt[], other: Pt[], radius: number): boolean {
  let hits = 0;
  for (const t of SAMPLES) {
    const { p, dir } = sampleAt(line, t);
    const n = nearestOnLine(p, other);
    if (n.d <= radius && !n.atEnd && Math.abs(dir[0] * n.dir[0] + dir[1] * n.dir[1]) >= PARALLEL_COS) hits++;
  }
  return hits >= 2;
}
