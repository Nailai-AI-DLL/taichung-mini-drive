import { EDGE_INSET, LANE_MAX, LANE_MIN } from '../config/street';
import type { RoadWay } from './types';
import type { RoadIndex } from './road-index';

/** 與建圖 street.ts lanePlan 相同，左右並行的單行道從共用分界往右排。 */
export function markedLanes(way: RoadWay) {
  const start = way.oneway ? (way.ls ?? -way.width / 2 + EDGE_INSET) : 0;
  const room = way.width / 2 - EDGE_INSET - start;
  const count = Math.max(1, Math.min(way.lanes ?? 1, Math.floor(room / LANE_MIN)));
  return { start, width: Math.min(LANE_MAX, room / count), count };
}

type Start = { x: number; z: number; headingDeg: number };

/** 起點與 R 回位共用。僅對有明確車道、車頭與路段對齊的平面雙向路中心點偏移。
 * 不改地圖原點、橋面層級、快速移動的指定落點或訂單座標。 */
export function playerLane(roads: RoadIndex, start: Start, free?: (x: number, z: number) => boolean): Start {
  const hit = roads.nearest(start.x, start.z, 1, 0);
  if (!hit || hit.distance > 0.15) return start;
  const { way, dirX, dirZ, fraction, segment } = hit;
  if (way.oneway || !way.lanes || way.layer || way.bridge || way.elev) return start;
  const { width } = markedLanes(way);
  const i = segment * 2,
    p = way.points;
  const length = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
  const angle = (start.headingDeg * Math.PI) / 180;
  const dot = Math.sin(angle) * dirX - Math.cos(angle) * dirZ;
  if (width < LANE_MIN || Math.abs(dot) < 0.995 || length * Math.min(fraction, 1 - fraction) < 2.5) return start;
  const offset = (Math.sign(dot) * width) / 2;
  const x = hit.x - dirZ * offset,
    z = hit.z + dirX * offset;
  if (free && !free(x, z)) return start;
  return { ...start, x, z };
}
