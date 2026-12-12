// 以車身方塊中心為原點，局部 +X 向前、+Y 向上。Rapier 與 Three.js 共用尺寸、相對位移和旋轉。
import { TRAFFIC } from '../config/traffic';
import type { TrafficCar } from './traffic';

export const TRAFFIC_PARTS = {
  body: { size: TRAFFIC.body, x: 0, y: 0 },
  cabin: { size: TRAFFIC.cabin, x: -0.25, y: (TRAFFIC.body[1] + TRAFFIC.cabin[1]) / 2 },
  sign: {
    size: [TRAFFIC.taxiSign.size, TRAFFIC.taxiSign.height, TRAFFIC.taxiSign.size],
    x: -0.25, y: TRAFFIC.body[1] / 2 + TRAFFIC.cabin[1] + TRAFFIC.taxiSign.height / 2,
  },
  bus: { size: TRAFFIC.bus.size, x: 0, y: 0 },
} as const;

export function trafficPose(c: Pick<TrafficCar, 'kind' | 'x' | 'y' | 'z' | 'heading' | 'pitch'>) {
  // 世界 Y 軸偏航後繞局部 Z 軸俯仰，等同 Euler(0, -heading, pitch, 'YZX')。
  const pitch = c.pitch ?? 0;
  const sy = Math.sin(-c.heading / 2), cy = Math.cos(-c.heading / 2);
  const sp = Math.sin(pitch / 2), cp = Math.cos(pitch / 2);
  const rotation = { x: sy * sp, y: sy * cp, z: cy * sp, w: cy * cp };
  const height = c.kind === 'bus'
    ? TRAFFIC.bus.clearance + TRAFFIC.bus.size[1] / 2
    : TRAFFIC.clearance + TRAFFIC.body[1] / 2;
  const forward = -Math.sin(pitch) * height;
  const center = {
    x: c.x + Math.cos(c.heading) * forward,
    y: (c.y ?? 0) + Math.cos(pitch) * height,
    z: c.z + Math.sin(c.heading) * forward,
  };
  return { rotation, center };
}
