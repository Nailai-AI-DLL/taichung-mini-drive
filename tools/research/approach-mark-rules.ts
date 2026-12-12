// 路口圖案為純視覺資料，方向與車道寬度均取自解碼後的路段。右側為 (-dz, dx)。
import { EDGE_INSET, SLOW_LANE_MIN } from '../../src/config/street';
import { markedLanes } from '../../src/map/lane-layout';
import type { RoadWay } from '../../src/map/types';

type Tags = Record<string, string>;
type Road = Pick<RoadWay, 'width' | 'ls' | 'oneway' | 'lanes' | 'highway' | 'name'>;
type Pose = { x: number; z: number; dx: number; dz: number };
export type Frame = Pose & { width: number; length: number };

/** OSM backward 也是駕駛視角的左至右。空白或未支援的組合整道略過，避免改變原意。 */
export function turnMasks(tags: Tags, oneway: boolean, forward: boolean, count: number) {
  const suffix = forward ? ':forward' : ':backward';
  const key = oneway && !tags['turn:lanes' + suffix] ? 'turn:lanes' : 'turn:lanes' + suffix;
  const value = tags[key];
  if (!value) return;
  const lanes = value.split('|');
  const declared = tags['lanes' + suffix] ?? (oneway ? tags.lanes : undefined);
  if (lanes.length !== count || (declared && Number(declared) !== count)) return;
  const masks = lanes.map((entry) => {
    let mask = 0;
    for (const part of entry.split(';')) {
      switch (part.trim()) {
        case 'left':
          mask |= 1;
          break;
        case 'through':
          mask |= 2;
          break;
        case 'right':
          mask |= 4;
          break;
        default:
          return 0;
      }
    }
    return mask;
  });
  return { key, value, masks };
}

/** 僅採用有機慢車道餘寬的一般幹道，另由掃描器核對實體白實線、停止線與號誌。 */
export function scooterBay(road: Road, tags: Tags) {
  if (!road.name || !['primary', 'secondary', 'tertiary'].includes(road.highway)) return 'outsideMainRoads';
  if ((tags.tunnel && tags.tunnel !== 'no') || (tags.bridge && tags.bridge !== 'no') || tags.junction)
    return 'structureOrJunction';
  if (Object.keys(tags).some((k) => /^(busway|bus:lanes|psv:lanes|lanes:bus|cycleway|motorcycle:)/.test(k)))
    return 'specialLane';
  for (const k of ['access', 'vehicle', 'motor_vehicle', 'motorcycle'])
    if (tags[k] && !['yes', 'permissive', 'designated'].includes(tags[k])) return 'access';
  const layout = markedLanes(road);
  const inner = layout.start + layout.count * layout.width;
  const room = road.width / 2 - EDGE_INSET - inner;
  if (room < SLOW_LANE_MIN) return 'noSlowLane';
  if (room < 2.15 || room > 4) return 'unsuitableSlowWidth';
  return { inner, offset: inner + room / 2, width: Math.min(2.8, room - 0.5), length: 4 };
}

export function at(p: Pose, ahead: number, right: number) {
  return [p.x + p.dx * ahead - p.dz * right, p.z + p.dz * ahead + p.dx * right] as const;
}

export function bounds(p: Frame, extra = 0): [number, number, number, number] {
  const hx = (Math.abs(p.dx) * p.length + Math.abs(p.dz) * p.width) / 2 + extra;
  const hz = (Math.abs(p.dz) * p.length + Math.abs(p.dx) * p.width) / 2 + extra;
  return [p.x - hx, p.z - hz, p.x + hx, p.z + hz];
}

/** 分離軸測試。四軸都沒有足夠間隔時，不讓兩個完整外框共用這個位置。 */
export function conflicts(a: Frame, b: Frame, margin = 0.12) {
  const along = Math.abs(a.dx * b.dx + a.dz * b.dz);
  const across = Math.abs(a.dx * b.dz - a.dz * b.dx);
  function closed(p: Frame, other: Frame) {
    const x = a.x - b.x,
      z = a.z - b.z;
    return (
      Math.abs(x * p.dx + z * p.dz) < (p.length + along * other.length + across * other.width) / 2 + margin &&
      Math.abs(-x * p.dz + z * p.dx) < (p.width + along * other.width + across * other.length) / 2 + margin
    );
  }
  return closed(a, b) && closed(b, a);
}
