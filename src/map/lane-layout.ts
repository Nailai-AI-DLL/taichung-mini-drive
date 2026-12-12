// 從黃線或左邊線往右排汽車道。路面外側餘寬可作機慢車道，不增加汽車道數。
import { CENTER_MIN_W, EDGE_INSET, LANE, LANE_MAX, LANE_MIN, MARK_MIN_W, SLOW_LANE_MIN } from '../config/street';
import type { RoadWay } from './types';

/** 建圖與車流共同使用的單向斷面，room 已扣除標線退縮和對向共用分界。 */
export function laneSection(room: number, lanes?: number, nominal = LANE) {
  const count = Math.max(1, lanes ? Math.min(lanes, Math.floor(room / LANE_MIN)) : Math.floor(room / nominal));
  const width = lanes ? Math.min(LANE_MAX, room / count) : Math.min(nominal, room);
  return { count, width, slow: room - count * width >= SLOW_LANE_MIN };
}

/** 車流偏移向右為正。單行道起點 ls 已包含雙黃線的半寬。 */
export function markedLanes(way: Pick<RoadWay, 'oneway' | 'ls' | 'width' | 'lanes'>, nominal = LANE) {
  const half = way.width / 2;
  // 無車道資料且不畫縱向標線的窄路，維持單行置中、雙向各居一半。
  if (!way.lanes && way.ls === undefined && way.width < (way.oneway ? MARK_MIN_W : CENTER_MIN_W)) {
    return { start: way.oneway ? -half : 0, width: way.oneway ? way.width : half, count: 1 };
  }
  const start = way.oneway ? (way.ls ?? -half + EDGE_INSET) : 0;
  const { count, width } = laneSection(Math.max(0, half - EDGE_INSET - start), way.lanes, nominal);
  return { start, width, count };
}
