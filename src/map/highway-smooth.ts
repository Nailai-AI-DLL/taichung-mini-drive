// 國道（motorway）、快速道路（trunk）與交流道匝道（*_link）的向心 Catmull-Rom 平滑曲線加密。
// 鎖定所有原始節點與交會點座標不動，僅在彎道與長直段補入平滑中繼點，大幅提升彎道面數與駕駛平順度。
import type { Pt } from '../world/gen/geom';
import { QUANT, type WorldRoad } from './types';

export const HIGHWAY_SMOOTH_TYPES = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link']);

/** 向心 Catmull-Rom 樣條（alpha = 0.5），保證在節點間距不均時不產生尖點或自交 */
export function centripetalCatmullRom(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const d01 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
  const d12 = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
  const d23 = Math.hypot(p3[0] - p2[0], p3[1] - p2[1]);
  if (d12 < 1e-4) return p1;
  if (d01 < 1e-4 || d23 < 1e-4) {
    return [p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t];
  }
  const t0 = 0;
  const t1 = t0 + Math.sqrt(d01);
  const t2 = t1 + Math.sqrt(d12);
  const t3 = t2 + Math.sqrt(d23);
  const u = t1 + t * (t2 - t1);

  const lerp = (a: Pt, b: Pt, ta: number, tb: number): Pt => {
    const denom = tb - ta;
    if (Math.abs(denom) < 1e-6) return a;
    const w = (u - ta) / denom;
    return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w];
  };

  const a1 = lerp(p0, p1, t0, t1);
  const a2 = lerp(p1, p2, t1, t2);
  const a3 = lerp(p2, p3, t2, t3);
  const b1 = lerp(a1, a2, t0, t2);
  const b2 = lerp(a2, a3, t1, t3);
  return lerp(b1, b2, t1, t2);
}

export interface SmoothHighwayOpts {
  /** 彎道細分目標步距（公尺） */
  curveStepM?: number;
  /** 直線段最大步距（公尺，確保 3D 地形貼合與匝道平滑） */
  straightStepM?: number;
  /** 曲線偏移超過此值（公尺）即判定為彎道 */
  curveDeflectionM?: number;
}

/**
 * 對 roads 內的國道、快速道路與交流道匝道做向心 Catmull-Rom 平滑加密（原地更新 r.pts）。
 * 所有原始節點（含交會、分叉、端點）皆維持精確原座標，不破壞拓撲連通性。
 * 回傳新增的總頂點數。
 */
export function smoothHighwayRoads(roads: WorldRoad[], opts: SmoothHighwayOpts = {}): number {
  const curveStep = opts.curveStepM ?? 7;
  const straightStep = opts.straightStepM ?? 30;
  const curveDeflection = opts.curveDeflectionM ?? 0.08;

  const keyOf = (qx: number, qz: number) => `${qx},${qz}`;

  // 收集高速/快道/匝道端點鄰接，讓相連同類道路在交接處能取得真實切線控制點（跨 way 依然 C1 平滑）
  interface EndRef {
    roadIdx: number;
    highway: string;
    otherPt: Pt;
  }
  const endpointAdj = new Map<string, EndRef[]>();
  const addEnd = (k: string, ref: EndRef) => {
    let arr = endpointAdj.get(k);
    if (!arr) endpointAdj.set(k, (arr = []));
    arr.push(ref);
  };

  roads.forEach((r, idx) => {
    if (!HIGHWAY_SMOOTH_TYPES.has(r.highway) || r.pts.length < 4) return;
    const n = r.pts.length;
    addEnd(keyOf(r.pts[0], r.pts[1]), { roadIdx: idx, highway: r.highway, otherPt: [r.pts[2] / QUANT, r.pts[3] / QUANT] });
    addEnd(keyOf(r.pts[n - 2], r.pts[n - 1]), { roadIdx: idx, highway: r.highway, otherPt: [r.pts[n - 4] / QUANT, r.pts[n - 3] / QUANT] });
  });

  const findNeighborCtrl = (roadIdx: number, highway: string, endPt: Pt, endKey: string, innerPt: Pt): Pt => {
    const refs = endpointAdj.get(endKey);
    if (refs && refs.length >= 2) {
      const dx0 = endPt[0] - innerPt[0];
      const dz0 = endPt[1] - innerPt[1];
      const l0 = Math.hypot(dx0, dz0);
      if (l0 > 1e-4) {
        let bestDot = 0.82; // 夾角 < ~35° 才視為平順延續
        let bestPt: Pt | null = null;
        for (const ref of refs) {
          if (ref.roadIdx === roadIdx) continue;
          // 優先同類道路或主線-匝道平順銜接
          if (ref.highway !== highway && !(ref.highway.startsWith(highway.slice(0, 5)) || highway.startsWith(ref.highway.slice(0, 5)))) continue;
          const dx1 = ref.otherPt[0] - endPt[0];
          const dz1 = ref.otherPt[1] - endPt[1];
          const l1 = Math.hypot(dx1, dz1);
          if (l1 < 1e-4) continue;
          const dot = (dx0 * dx1 + dz0 * dz1) / (l0 * l1);
          if (dot > bestDot) {
            bestDot = dot;
            bestPt = ref.otherPt;
          }
        }
        if (bestPt) return bestPt;
      }
    }
    // 無平滑續接時，採鏡像外推虛擬點
    return [2 * endPt[0] - innerPt[0], 2 * endPt[1] - innerPt[1]];
  };

  let added = 0;
  roads.forEach((r, idx) => {
    if (!HIGHWAY_SMOOTH_TYPES.has(r.highway) || r.pts.length < 4) return;
    const rawQ = r.pts;
    const m = rawQ.length / 2;
    const pts: Pt[] = [];
    for (let i = 0; i < m; i++) pts.push([rawQ[i * 2] / QUANT, rawQ[i * 2 + 1] / QUANT]);

    const ghostStart = findNeighborCtrl(idx, r.highway, pts[0], keyOf(rawQ[0], rawQ[1]), pts[1]);
    const ghostEnd = findNeighborCtrl(idx, r.highway, pts[m - 1], keyOf(rawQ[rawQ.length - 2], rawQ[rawQ.length - 1]), pts[m - 2]);

    const out: number[] = [rawQ[0], rawQ[1]];
    for (let i = 0; i + 1 < m; i++) {
      const p0 = i > 0 ? pts[i - 1] : ghostStart;
      const p1 = pts[i];
      const p2 = pts[i + 1];
      const p3 = i + 2 < m ? pts[i + 2] : ghostEnd;
      const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      if (len < 1e-3) continue;

      const mid = centripetalCatmullRom(p0, p1, p2, p3, 0.5);
      const chordMidX = (p1[0] + p2[0]) * 0.5;
      const chordMidZ = (p1[1] + p2[1]) * 0.5;
      const deflection = Math.hypot(mid[0] - chordMidX, mid[1] - chordMidZ);

      const isCurved = deflection >= curveDeflection && len >= 3;
      const n = isCurved
        ? Math.max(2, Math.min(48, Math.ceil(len / curveStep)))
        : Math.max(1, Math.min(32, Math.ceil(len / straightStep)));

      for (let k = 1; k < n; k++) {
        const t = k / n;
        const p: Pt = isCurved
          ? centripetalCatmullRom(p0, p1, p2, p3, t)
          : [p1[0] + (p2[0] - p1[0]) * t, p1[1] + (p2[1] - p1[1]) * t];
        const qx = Math.round(p[0] * QUANT);
        const qz = Math.round(p[1] * QUANT);
        if (qx !== out[out.length - 2] || qz !== out[out.length - 1]) {
          out.push(qx, qz);
          added++;
        }
      }
      // 原始控制點維持精確原量化座標
      const ex = rawQ[(i + 1) * 2];
      const ez = rawQ[(i + 1) * 2 + 1];
      if (ex !== out[out.length - 2] || ez !== out[out.length - 1]) {
        out.push(ex, ez);
      }
    }
    if (out.length >= 4) r.pts = out;
  });

  return added;
}
