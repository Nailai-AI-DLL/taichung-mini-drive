// 高架快速道路(如台 74 線 快官霧峰線)、陸橋(如光明陸橋)與上下匝道(trunk_link 等)的 3D 高程計算與平滑細分。
// 不依賴 DOM 與 three.js,建置端與執行端共用。
import type { Pt } from '../world/gen/geom';
import { QUANT, type WorldJson, type WorldRoad } from './types';

/** 國道一號（中山高速公路）主線連續路堤／跨越平面道路淨空高度（公尺） */
export const MOTORWAY_DECK_Y = 6.0;
/** 高架快速道路主線預設淨空高度(公尺;低於捷運綠線的 10 m,符合台 74 與一般陸橋高度) */
export const ELEVATED_DECK_Y = 8.5;
/** 三層立體系統交流道最高跨（OSM layer >= 3，如大雅系統跨線高架）高度（公尺） */
export const ELEVATED_HIGH_Y = 14.0;
/** 匝道自地面爬升至高架主線的最大斜坡水平長度（公尺；約 4.7% 坡度，避免 600 m 長匝道整段緩爬低空壓過平面道路） */
export const MAX_RAMP_SLOPE_M = 180;
/** 匝道坡段細分間距(公尺):讓垂直 S 曲線(緩坡進出)平滑不跳車 */
export const RAMP_SUBDIV_M = 12;

/**
 * 階段式交流道啟用清單：
 * - `[]`（階段一）：暫時隱藏所有上下匝道（trunk_link / motorway_link），專注呈現與驗收台 74 及國道一號主線本體；
 * - `['太原交流道']`（階段二）：單點啟用並打磨太原交流道；
 * - `null`：啟用全圖所有交流道。
 */
export const ENABLED_INTERCHANGES: readonly string[] | null = [];

/** 判斷一條道路是否屬於交流道上下匝道（含 OSM 誤標為 trunk/motorway 但名稱含「交流道」的匝道，如太平交流道 osm=205582594） */
export function isInterchangeRampWay(highway?: string, name?: string): boolean {
  if (highway?.endsWith('_link')) return true;
  if ((highway === 'trunk' || highway === 'motorway') && !!name?.includes('交流道')) return true;
  return false;
}

/** 判斷一條道路在目前階段是否應啟用（非交流道匝道之主線與一般道路一律啟用） */
export function isInterchangeRampEnabled(highway?: string, name?: string): boolean {
  if (!isInterchangeRampWay(highway, name)) return true;
  if (ENABLED_INTERCHANGES === null) return true;
  if (!name) return false;
  return ENABLED_INTERCHANGES.some((k) => name.includes(k));
}

export interface ElevatedRoadMeta {
  osmLayer?: number;
  bridge?: boolean;
  tunnel?: boolean;
}

/**
 * 匝道垂直緩動曲線(t ∈ [0, 1]):
 * 混合 25% 線性與 75% Hermite Smoothstep(3t² − 2t³),讓匝道在接地面(t=0)與接高架主線(t=1)兩端斜率平緩過渡。
 */
export function easeRamp(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return 0.25 * u + 0.75 * u * u * (3 - 2 * u);
}

/**
 * 將帶有線性高程 elev 的折線做坡段細分(每段 ≤ RAMP_SUBDIV_M)並套用垂直平滑曲線。
 * 僅在起訖點橫跨高度差時對該段的 [lo, hi] 區間做緩動，確保平層高架（6.0 / 8.5 / 14.0 m）與各交會節點高程完全精確不偏移。
 * 由於細分點皆位於原折線線段上(共線),2D 折線總長度維持 100% 不變。
 */
export function subdivideElevatedPolyline(
  pts: Pt[],
  elev: number[],
  deckY?: number,
  maxStep = RAMP_SUBDIV_M,
): { pts: Pt[]; elev: number[] } {
  if (pts.length < 2 || elev.length !== pts.length) return { pts, elev };
  const minE = Math.min(...elev);
  const maxE = Math.max(...elev);
  const span = maxE - minE;
  // 僅當整條線為從地面(≈0)爬升到單一高架層的完整匝道時，對全域 [0, topY] 套用 S 曲線；
  // 平層高架（span ≤ 0.05）或多層系統匝道則保持精確高程並依步距細分，避免各層交接處產生高低差。
  const useGlobalEase = minE <= 0.05 && span > 0.5 && (deckY !== undefined ? Math.abs(maxE - deckY) < 0.2 : true);
  const topY = useGlobalEase ? (deckY ?? maxE) : 1;
  const mapY = (yLin: number) =>
    useGlobalEase
      ? Math.round(topY * easeRamp(yLin / topY) * 1000) / 1000
      : Math.round(yLin * 1000) / 1000;

  const outPts: Pt[] = [pts[0]];
  const outElev: number[] = [mapY(elev[0])];

  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    const y0 = elev[i], y1 = elev[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // 不論斜坡或平層高架一律細分至 ≤ maxStep，確保 3D 地形貼地時柏油路面與 4 m 車道虛線曲率一致、不吞線
    const n = Math.max(1, Math.ceil(len / maxStep));
    for (let k = 1; k <= n; k++) {
      const u = k / n;
      const yLin = y0 + (y1 - y0) * u;
      outPts.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]);
      outElev.push(mapY(yLin));
    }
  }
  return { pts: outPts, elev: outElev };
}

/**
 * 建置端使用:自動辨識國道(motorway)、高架快速道路(trunk)、陸橋主跨與上下匝道(motorway_link / trunk_link / 陸橋引道)，
 * 依 OSM 真實 layer 分層（國道 6.0 m / 台 74 8.5 m / 三層系統跨線 14.0 m），
 * 再以圖論調和鬆弛法（Harmonic Laplacian Relaxation）求解所有匝道與層間過渡節點的連續平滑高程。
 * 回傳被標記為高架/匝道的道路數量。
 */
export function assignElevatedRoads(
  roads: WorldRoad[],
  deckY = ELEVATED_DECK_Y,
  roadMeta?: Map<number, ElevatedRoadMeta>,
): number {
  const keyOf = (qx: number, qz: number) => `${qx},${qz}`;
  const ptKeys = (r: WorldRoad): string[] => {
    const out: string[] = [];
    for (let i = 0; i + 1 < r.pts.length; i += 2) out.push(keyOf(r.pts[i], r.pts[i + 1]));
    return out;
  };

  const isUnderpass = (r: WorldRoad) => {
    if (r.name.includes('地下道')) return true;
    const m = roadMeta?.get(r.osmId);
    if (m?.tunnel) return true;
    if (m?.osmLayer !== undefined && m.osmLayer < 0) return true;
    return false;
  };

  const isElevatedType = (r: WorldRoad) =>
    r.highway === 'trunk' ||
    r.highway === 'trunk_link' ||
    r.highway === 'motorway' ||
    r.highway === 'motorway_link' ||
    r.name.includes('陸橋');

  // 1. 收集所有平面道路節點（含地下道）與高架路網地下道端口節點（例如中清地下道銜接台 74 匝道斜坡端）
  const groundRoadNodes = new Set<string>();
  const underpassNodes = new Set<string>();
  for (const r of roads) {
    const up = isUnderpass(r);
    if (!isElevatedType(r) || up) {
      for (const k of ptKeys(r)) groundRoadNodes.add(k);
    }
    if (isElevatedType(r) && up) {
      for (const k of ptKeys(r)) underpassNodes.add(k);
    }
  }

  // 2. 分類固定層高主線(topTargetY)與自由過渡匝道/引道(rampIndices)
  const topTargetY = new Map<number, number>();
  const rampIndices = new Set<number>();
  roads.forEach((r, idx) => {
    const ks = ptKeys(r);
    if (ks.length < 2 || isUnderpass(r)) return;
    const m = roadMeta?.get(r.osmId);
    const lyr = m?.osmLayer ?? 0;
    if (isInterchangeRampWay(r.highway, r.name)) {
      rampIndices.add(idx);
    } else if (r.highway === 'trunk') {
      topTargetY.set(idx, lyr >= 3 ? ELEVATED_HIGH_Y : deckY);
    } else if (r.highway === 'motorway') {
      topTargetY.set(idx, lyr >= 3 ? ELEVATED_HIGH_Y : MOTORWAY_DECK_Y);
    } else if (r.name.includes('陸橋')) {
      if (groundRoadNodes.has(ks[0]) || groundRoadNodes.has(ks[ks.length - 1])) {
        rampIndices.add(idx);
      } else {
        topTargetY.set(idx, deckY);
      }
    }
  });

  if (!topTargetY.size && !rampIndices.size) return 0;

  // 3. 建立高架主線與匝道的無向加權鄰接圖（邊權 w = 1 / segLen，符合一維調和函數性質）
  const adj = new Map<string, { to: string; d: number; w: number }[]>();
  const nodeWayCount = new Map<string, number>();
  const addEdge = (u: string, v: string, d: number) => {
    const w = 1 / Math.max(0.5, d);
    let lu = adj.get(u);
    if (!lu) adj.set(u, (lu = []));
    lu.push({ to: v, d, w });
  };

  const allElevated = [...topTargetY.keys(), ...rampIndices];
  for (const idx of allElevated) {
    const r = roads[idx];
    const ks = ptKeys(r);
    const seen = new Set<string>();
    for (const k of ks) {
      if (!seen.has(k)) {
        seen.add(k);
        nodeWayCount.set(k, (nodeWayCount.get(k) ?? 0) + 1);
      }
    }
    for (let i = 0; i + 1 < ks.length; i++) {
      if (ks[i] === ks[i + 1]) continue;
      const dx = (r.pts[(i + 1) * 2] - r.pts[i * 2]) / QUANT;
      const dz = (r.pts[(i + 1) * 2 + 1] - r.pts[i * 2 + 1]) / QUANT;
      const d = Math.hypot(dx, dz);
      addEdge(ks[i], ks[i + 1], d);
      addEdge(ks[i + 1], ks[i], d);
    }
  }

  // 4. 偵測不同高程主線交會點（例如台 74 layer=2 與 layer=3 相接處），以及高架主線與地下道端口（0 m）交會點，
  //    在過渡距離內解除鎖定以形成平滑爬坡／下坡銜接
  const nodeTopHeights = new Map<string, Set<number>>();
  for (const [idx, targetY] of topTargetY) {
    for (const k of ptKeys(roads[idx])) {
      let s = nodeTopHeights.get(k);
      if (!s) nodeTopHeights.set(k, (s = new Set()));
      s.add(targetY);
    }
  }
  const mismatchSeeds: string[] = [];
  const underpassSeeds: string[] = [];
  for (const [k, hs] of nodeTopHeights) {
    if (underpassNodes.has(k)) underpassSeeds.push(k);
    else if (hs.size > 1) mismatchSeeds.push(k);
  }
  const unpinnedTransition = new Set<string>();
  const unpinBfs = (seeds: string[], maxDist: number) => {
    if (!seeds.length) return;
    const q: [string, number][] = seeds.map((k) => [k, 0]);
    const dist = new Map<string, number>(seeds.map((k) => [k, 0]));
    while (q.length) {
      q.sort((a, b) => a[1] - b[1]);
      const [u, d0] = q.shift()!;
      if (d0 > (dist.get(u) ?? Infinity)) continue;
      unpinnedTransition.add(u);
      for (const e of adj.get(u) ?? []) {
        if (!nodeTopHeights.has(e.to)) continue;
        const nd = d0 + e.d;
        if (nd <= maxDist && nd < (dist.get(e.to) ?? Infinity)) {
          dist.set(e.to, nd);
          q.push([e.to, nd]);
        }
      }
    }
  };
  unpinBfs(mismatchSeeds, 120);
  unpinBfs(underpassSeeds, MAX_RAMP_SLOPE_M);

  // 5. 設定固定錨點高程（pinnedY）：地下道端口鎖定 0 m，其餘非過渡主線維持目標高架層高
  const underpassSeedSet = new Set(underpassSeeds);
  const pinnedY = new Map<string, number>();
  for (const k of underpassSeeds) pinnedY.set(k, 0);
  for (const [k, hs] of nodeTopHeights) {
    if (underpassSeedSet.has(k) || unpinnedTransition.has(k)) continue;
    // 單一目標高度直接鎖定
    pinnedY.set(k, [...hs][0]);
  }
  // 匝道地面端錨點：接觸平面道路，或未接主線的自由端（地圖邊界截斷端除外若為高層橋面）
  for (const idx of rampIndices) {
    const r = roads[idx];
    const ks = ptKeys(r);
    const m = roadMeta?.get(r.osmId);
    for (const endKey of [ks[0], ks[ks.length - 1]]) {
      if (nodeTopHeights.has(endKey)) continue;
      const touchesGround = groundRoadNodes.has(endKey);
      const isFreeEnd = (nodeWayCount.get(endKey) ?? 0) === 1;
      if (touchesGround || isFreeEnd) {
        pinnedY.set(endKey, 0);
      }
    }
    // 若為三層跨線匝道（OSM layer >= 3），將中段內部節點鎖定為 ELEVATED_HIGH_Y 以真實跨越下方高架
    if ((m?.osmLayer ?? 0) >= 3 && ks.length >= 3) {
      const midKey = ks[Math.floor(ks.length / 2)];
      if (!pinnedY.has(midKey)) pinnedY.set(midKey, ELEVATED_HIGH_Y);
    }
    // 獨立陸橋（如廣福陸橋跨國道一號，BUG-012）：
    // 若陸橋跨越既有高架主線（如 6.0 m 國道一號），將跨越處前後 45 m 內所有內部節點鎖定於高架上方 +5.5 m（如 11.5 m），
    // 確保完整立體跨橋不與國道主線及隔音牆穿插相撞；未跨高架主線者則維持原中點拱頂鎖定。
    if (r.name.includes('陸橋')) {
      let pinnedCross = false;
      for (let i = 1; i + 1 < ks.length; i++) {
        if (pinnedY.has(ks[i])) continue;
        const vx = r.pts[i * 2] / QUANT, vz = r.pts[i * 2 + 1] / QUANT;
        let maxCrossY = 0;
        for (const [tIdx, tY] of topTargetY) {
          const tr = roads[tIdx];
          for (let j = 0; j + 3 < tr.pts.length; j += 2) {
            const ax = tr.pts[j] / QUANT, az = tr.pts[j + 1] / QUANT;
            const bx = tr.pts[j + 2] / QUANT, bz = tr.pts[j + 3] / QUANT;
            if (vx < Math.min(ax, bx) - 45 || vx > Math.max(ax, bx) + 45 || vz < Math.min(az, bz) - 45 || vz > Math.max(az, bz) + 45) continue;
            const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
            if (l2 < 1e-4) continue;
            const t = Math.max(0, Math.min(1, ((vx - ax) * dx + (vz - az) * dz) / l2));
            if (Math.hypot(vx - (ax + dx * t), vz - (az + dz * t)) <= 45) {
              if (tY > maxCrossY) maxCrossY = tY;
            }
          }
        }
        if (maxCrossY > 0) {
          pinnedY.set(ks[i], Math.max(maxCrossY + 5.5, 11.5));
          pinnedCross = true;
        }
      }
      if (!pinnedCross) {
        const targetOverpassY = r.name.includes('廣福') ? 11.5 : deckY;
        const e0Ground = groundRoadNodes.has(ks[0]);
        const e1Ground = groundRoadNodes.has(ks[ks.length - 1]);
        if (!e0Ground && !nodeTopHeights.has(ks[0]) && !pinnedY.has(ks[0])) {
          pinnedY.set(ks[0], targetOverpassY);
        } else if (!e1Ground && !nodeTopHeights.has(ks[ks.length - 1]) && !pinnedY.has(ks[ks.length - 1])) {
          pinnedY.set(ks[ks.length - 1], targetOverpassY);
        } else if (e0Ground && e1Ground && ks.length >= 3) {
          const midKey = ks[Math.floor(ks.length / 2)];
          if (!pinnedY.has(midKey)) pinnedY.set(midKey, targetOverpassY);
        }
      }
    }
  }

  // 5b. 對稱限制長匝道爬坡長度（≤ MAX_RAMP_SLOPE_M = 180 m）：
  // - 高架橋面段（bridge 或 osmLayer >= 1）：距離地面錨點 ≥ 180 m 且距離其他層高錨點 ≥ 110 m 時維持目標高架層高；
  // - 非橋面地面引道段（!bridge 且 osmLayer <= 0）：距離高架主線 ≥ 180 m 時貼地維持 0 m，只在最後 180 m 爬上高架；
  // 同時確保新鎖定點與所有不同高度錨點保持安全坡度距離（≤ 6%），絕不產生斷崖或 300 m 低空緩爬。
  {
    const dGround = new Map<string, number>();
    const gq: [number, string][] = [];
    for (const [k, y] of pinnedY) {
      if (y === 0) {
        dGround.set(k, 0);
        gq.push([0, k]);
      }
    }
    while (gq.length) {
      gq.sort((a, b) => a[0] - b[0]);
      const [d0, u] = gq.shift()!;
      if (d0 > (dGround.get(u) ?? Infinity)) continue;
      for (const e of adj.get(u) ?? []) {
        if (nodeTopHeights.has(e.to)) continue;
        const nd = d0 + e.d;
        if (nd < (dGround.get(e.to) ?? Infinity)) {
          dGround.set(e.to, nd);
          gq.push([nd, e.to]);
        }
      }
    }

    const nearestTopY = new Map<string, { d: number; y: number }>();
    const tq: [number, string, number][] = [];
    for (const [k, y] of pinnedY) {
      if (y > 0) {
        nearestTopY.set(k, { d: 0, y });
        tq.push([0, k, y]);
      }
    }
    while (tq.length) {
      tq.sort((a, b) => a[0] - b[0]);
      const [d0, u, y0] = tq.shift()!;
      if (d0 > (nearestTopY.get(u)?.d ?? Infinity)) continue;
      for (const e of adj.get(u) ?? []) {
        if (pinnedY.get(e.to) === 0) continue;
        const nd = d0 + e.d;
        if (nd < (nearestTopY.get(e.to)?.d ?? Infinity)) {
          nearestTopY.set(e.to, { d: nd, y: y0 });
          tq.push([nd, e.to, y0]);
        }
      }
    }

    // 計算每個節點到任何不同高度鎖定點的最短距離，防止在高架跨層處誤鎖造成陡坡
    const minDistToOtherHeight = (startKey: string, targetY: number, limit: number): number => {
      const dist = new Map<string, number>([[startKey, 0]]);
      const q: [number, string][] = [[0, startKey]];
      while (q.length) {
        q.sort((a, b) => a[0] - b[0]);
        const [d0, u] = q.shift()!;
        if (d0 > (dist.get(u) ?? Infinity) || d0 >= limit) continue;
        const py = pinnedY.get(u);
        if (py !== undefined && Math.abs(py - targetY) > 0.5) return d0;
        for (const e of adj.get(u) ?? []) {
          const nd = d0 + e.d;
          if (nd < limit && nd < (dist.get(e.to) ?? Infinity)) {
            dist.set(e.to, nd);
            q.push([nd, e.to]);
          }
        }
      }
      return limit;
    };

    // Pass 1：先鎖定高架橋面段（bridge 或 osmLayer >= 1），確保距地面錨點 ≥ 180 m 且距任何不同層高錨點 ≥ 150 m
    const bridgePins = new Map<string, number>();
    for (const idx of rampIndices) {
      const r = roads[idx];
      const m = roadMeta?.get(r.osmId);
      if (!m?.bridge && (m?.osmLayer ?? 0) < 1) continue;
      for (const k of ptKeys(r)) {
        if (pinnedY.has(k) || bridgePins.has(k)) continue;
        const dg = dGround.get(k);
        const top = nearestTopY.get(k);
        if (dg !== undefined && dg >= MAX_RAMP_SLOPE_M && top && top.y <= deckY + 0.5) {
          if (minDistToOtherHeight(k, top.y, 150) >= 150) {
            bridgePins.set(k, top.y);
          }
        }
      }
    }
    for (const [k, y] of bridgePins) pinnedY.set(k, y);

    // Pass 2：合併 Pass 1 後再鎖定非橋面地面引道段（!bridge 且 osmLayer <= 0），
    // 保證每個新鎖定的 0 m 節點距離所有高架錨點（含 Pass 1）皆 ≥ 180 m，數學上杜絕斷崖陡坡
    const groundPins = new Map<string, number>();
    for (const idx of rampIndices) {
      const r = roads[idx];
      const m = roadMeta?.get(r.osmId);
      if (m?.bridge || (m?.osmLayer ?? 0) >= 1) continue;
      for (const k of ptKeys(r)) {
        if (pinnedY.has(k) || groundPins.has(k)) continue;
        const dg = dGround.get(k);
        const top = nearestTopY.get(k);
        if (dg !== undefined && top && top.d >= MAX_RAMP_SLOPE_M) {
          if (minDistToOtherHeight(k, 0, MAX_RAMP_SLOPE_M) >= MAX_RAMP_SLOPE_M) {
            groundPins.set(k, 0);
          }
        }
      }
    }
    for (const [k, y] of groundPins) pinnedY.set(k, y);
  }

  // 6. 調和鬆弛求解（Gauss-Seidel）：所有未鎖定節點收斂至最小曲率平滑高程
  const yVal = new Map<string, number>();
  const freeNodes: string[] = [];
  for (const k of adj.keys()) {
    const py = pinnedY.get(k);
    if (py !== undefined) {
      yVal.set(k, py);
    } else {
      yVal.set(k, deckY * 0.5);
      freeNodes.push(k);
    }
  }

  // 排除與任何鎖定節點皆不連通的孤立元件（預設貼地 0 m）
  const reachable = new Set<string>(pinnedY.keys());
  const bfsQ = [...pinnedY.keys()];
  for (let head = 0; head < bfsQ.length; head++) {
    for (const e of adj.get(bfsQ[head]) ?? []) {
      if (!reachable.has(e.to)) {
        reachable.add(e.to);
        bfsQ.push(e.to);
      }
    }
  }
  const activeFree: string[] = [];
  for (const k of freeNodes) {
    if (reachable.has(k)) activeFree.push(k);
    else yVal.set(k, 0);
  }

  // 主線過渡區僅沿主線鄰邊鬆弛，避免旁邊匯入／匯出的 *_link 匝道把主線坡度往下拉凹
  const relaxAdj = new Map<string, { to: string; w: number }[]>();
  for (const u of activeFree) {
    const all = adj.get(u)!;
    if (nodeTopHeights.has(u)) {
      const topOnly = all.filter((e) => nodeTopHeights.has(e.to));
      relaxAdj.set(u, topOnly.length ? topOnly : all);
    } else {
      relaxAdj.set(u, all);
    }
  }
  for (let iter = 0; iter < 300; iter++) {
    let maxDelta = 0;
    for (const u of activeFree) {
      let num = 0;
      let den = 0;
      for (const e of relaxAdj.get(u)!) {
        num += (yVal.get(e.to) ?? 0) * e.w;
        den += e.w;
      }
      if (den > 0) {
        const ny = num / den;
        const d = Math.abs(ny - (yVal.get(u) ?? 0));
        if (d > maxDelta) maxDelta = d;
        yVal.set(u, ny);
      }
    }
    if (maxDelta < 1e-4) break;
  }

  // 7. 寫入 layer 與量化高程 elev
  let count = 0;
  for (const idx of allElevated) {
    const r = roads[idx];
    const ks = ptKeys(r);
    r.layer = 1;
    r.elev = ks.map((k) => Math.round((yVal.get(k) ?? 0) * QUANT));
    count++;
  }
  return count;
}

/**
 * 清除原本誤畫在地面上的高架道路/匝道 2D 標線(street.strips)與中央分隔島(street.medians):
 * 若某條地面標線或分隔島的多數取樣點緊貼在懸空高架道路(> 0.35 m)正下方,且不屬於下方平面道路,則予以濾除。
 */
export function cleanElevatedGroundStreet(json: WorldJson): number {
  const street = json.street;
  if (!street) return 0;

  interface Seg2D {
    ax: number;
    az: number;
    bx: number;
    bz: number;
    y0: number;
    y1: number;
    hw: number;
    dx: number;
    dz: number;
    len: number;
  }

  const elevSegs: Seg2D[] = [];
  const groundSegs: Seg2D[] = [];

  for (const r of json.roads) {
    const isElev = (r.layer ?? 0) > 0 && r.elev && r.elev.some((e) => e > 35);
    const hw = r.width * 0.5;
    for (let i = 0; i + 3 < r.pts.length; i += 2) {
      const ax = r.pts[i] / QUANT, az = r.pts[i + 1] / QUANT;
      const bx = r.pts[i + 2] / QUANT, bz = r.pts[i + 3] / QUANT;
      const dx = bx - ax, dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 1e-3) continue;
      const idx = i / 2;
      const y0 = isElev ? (r.elev![idx] ?? 0) / QUANT : 0;
      const y1 = isElev ? (r.elev![idx + 1] ?? y0 * QUANT) / QUANT : 0;
      const seg: Seg2D = { ax, az, bx, bz, y0, y1, hw, dx: dx / len, dz: dz / len, len };
      if (isElev) elevSegs.push(seg);
      else groundSegs.push(seg);
    }
  }

  if (!elevSegs.length) return 0;

  const isShadowOfElevated = (pts: number[]): boolean => {
    if (pts.length < 4) return false;
    const sx = (pts[pts.length - 2] - pts[0]) / QUANT;
    const sz = (pts[pts.length - 1] - pts[1]) / QUANT;
    const sl = Math.hypot(sx, sz) || 1;
    const ux = sx / sl, uz = sz / sl;

    let total = 0;
    let onElevOnly = 0;
    for (let i = 0; i + 1 < pts.length; i += 2) {
      const px = pts[i] / QUANT, pz = pts[i + 1] / QUANT;
      total++;
      let hitElev = false;
      for (const s of elevSegs) {
        const vx = px - s.ax, vz = pz - s.az;
        const proj = Math.max(0, Math.min(s.len, vx * s.dx + vz * s.dz));
        const d = Math.hypot(px - (s.ax + s.dx * proj), pz - (s.az + s.dz * proj));
        if (d > s.hw + 0.8) continue;
        const y = s.y0 + ((s.y1 - s.y0) * proj) / s.len;
        const cos = Math.abs(ux * s.dx + uz * s.dz);
        if (y > 0.35 && cos > 0.85) {
          hitElev = true;
          break;
        }
      }
      if (!hitElev) continue;

      let hitGroundParallel = false;
      for (const g of groundSegs) {
        const vx = px - g.ax, vz = pz - g.az;
        const proj = Math.max(0, Math.min(g.len, vx * g.dx + vz * g.dz));
        const d = Math.hypot(px - (g.ax + g.dx * proj), pz - (g.az + g.dz * proj));
        if (d > g.hw + 0.4) continue;
        const cos = Math.abs(ux * g.dx + uz * g.dz);
        if (cos > 0.85) {
          hitGroundParallel = true;
          break;
        }
      }
      if (!hitGroundParallel) onElevOnly++;
    }
    return total > 0 && onElevOnly / total >= 0.5;
  };

  const beforeStrips = street.strips.length;
  const beforeMedians = street.medians.length;
  street.strips = street.strips.filter((s) => !isShadowOfElevated(s.pts));
  street.medians = street.medians.filter((m) => !isShadowOfElevated(m.pts));
  return beforeStrips - street.strips.length + (beforeMedians - street.medians.length);
}
