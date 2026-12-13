import { RoadIndex } from './road-index';
import type { RoadWay } from './types';

/** 高架主線的遊戲斷面。先在分格前統一路寬與每向車道數，再由橋面和車流共用車道位置。 */
interface BridgeRoad {
  width: number;
  lanes?: number;
  oneway?: boolean;
  highway?: string;
}

export interface BridgeStation {
  /** 共構橋取分隔帶軸線，獨立橋取路軸。橋面與車流都只在這一點取地形基準。 */
  anchor: [number, number];
  innerHalfWidth: number;
  mergeApron?: number;
}

export function bridgeProfile(r: BridgeRoad) {
  // 台 74 西／南寬段保留建圖寬度，東／北緊靠段 9.6 m 三道。國一單向 13.6 m（BUG-007、018）。
  const trunk = r.oneway && r.highway === 'trunk';
  const width = trunk && r.width < 11 ? 9.6 : r.oneway && r.highway === 'motorway' ? 13.6 : r.width;
  const room = r.oneway ? width : width / 2;
  // 無車道資料的窄陸橋保留原橋面的一道，避免在 6 m 路幅連同路肩排入兩車。
  const lanes = trunk ? 3 : r.lanes ?? (room >= 13.5 ? 4 : room >= 9 ? 3 : room >= 6.5 ? 2 : 1);
  return { width, lanes };
}

/** 向右為正。k 為整數取車道界線，k + 0.5 取該道中心。內側遇共構護欄可依實際板寬收束。 */
export function bridgeLaneOffset(r: BridgeRoad, k: number, innerHalfWidth = r.width / 2): number {
  const motorway = r.highway === 'motorway' && r.width >= 12;
  const trunk = r.highway === 'trunk' && r.width >= 11;
  const start = r.oneway ? -innerHalfWidth + (motorway ? 0.75 : trunk ? 0.5 : 0.35) : 0;
  const end = r.width / 2 - (motorway ? 2 : trunk ? 1.1 : 0.45);
  return start + k * (end - start) / (r.lanes ?? bridgeProfile(r).lanes);
}

/**
 * BUG-012 的跨線高差 5.5 m 原本只鎖定原圖折點。長直段可超過 300 m，交叉口會落在爬坡途中。
 * 在已細分的完整陸橋上找出下層主線，將必要的抬升往兩端漸變，保留接地點和既有較高橋跨。
 */
export function ensureBridgeClearance(roads: readonly RoadWay[]) {
  const overpasses = roads.filter((r) => r.elev && r.name.includes('陸橋'));
  if (!overpasses.length) return;
  const mains = new RoadIndex(roads.filter((r) => r.elev && (r.highway === 'motorway' || r.highway === 'trunk')));
  for (const road of overpasses) {
    const e = road.elev!, p = road.points;
    const floor = new Float64Array(e.length);
    const length = (i: number) => Math.hypot(p[2 * i] - p[2 * i - 2], p[2 * i + 1] - p[2 * i - 1]);
    for (let i = 1; i + 1 < e.length; i++) {
      const dx = p[2 * i + 2] - p[2 * i - 2], dz = p[2 * i + 3] - p[2 * i - 1];
      for (const h of mains.near(p[2 * i], p[2 * i + 1], 24)) {
        if (h.y < 1 || h.y >= e[i] || h.distance > (h.way.width + road.width) / 2 + 4) continue;
        if (Math.abs(h.dirX * dx + h.dirZ * dz) > Math.hypot(dx, dz) * 0.9) continue;
        floor[i] = Math.max(floor[i], h.y + 5.5);
      }
    }
    // 以 5.25% 漸接既有縱坡，兩端無足夠距離時不在端點造台階。
    const grade = 0.0525;
    for (let i = 1; i < e.length; i++) floor[i] = Math.max(floor[i], floor[i - 1] - grade * length(i));
    for (let i = e.length - 2; i >= 0; i--) floor[i] = Math.max(floor[i], floor[i + 1] - grade * length(i + 1));
    if (floor[0] > e[0] || floor[e.length - 1] > e[e.length - 1]) continue;
    for (let i = 1; i + 1 < e.length; i++) e[i] = Math.max(e[i], floor[i]);
  }
}
