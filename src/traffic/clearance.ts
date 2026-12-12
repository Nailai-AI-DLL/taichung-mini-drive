// 跟車以當前航向預測，轉角或匯流仍可能側向侵入。最後以實際即將顯示的姿態做四軸檢查。
import type { TRAFFIC } from '../config/traffic';
import type { TrafficCar } from './traffic';

export function occupied(
  cars: readonly TrafficCar[],
  self: TrafficCar,
  cfg: typeof TRAFFIC,
  x: number,
  y: number,
  z: number,
  heading: number,
): boolean {
  const [l, , w] = self.kind === 'bus' ? cfg.bus.size : cfg.body;
  for (const other of cars) {
    if (other === self) continue;
    const dx = other.x - x,
      dz = other.z - z;
    const [ol, , ow] = other.kind === 'bus' ? cfg.bus.size : cfg.body;
    // 兩外接圓半徑和平方的上界。
    if (2 * (dx * dx + dz * dz) > l * l + w * w + ol * ol + ow * ow || Math.abs((other.y ?? 0) - y) > 3.5) continue;
    const hx = Math.cos(heading),
      hz = Math.sin(heading);
    const ox = Math.cos(other.heading),
      oz = Math.sin(other.heading);
    const cos = Math.abs(hx * ox + hz * oz),
      sin = Math.abs(hx * oz - hz * ox);
    if (
      2 * Math.abs(dx * hx + dz * hz) < l + ol * cos + ow * sin &&
      2 * Math.abs(dz * hx - dx * hz) < w + ow * cos + ol * sin &&
      2 * Math.abs(dx * ox + dz * oz) < ol + l * cos + w * sin &&
      2 * Math.abs(dz * ox - dx * oz) < ow + w * cos + l * sin
    )
      return true;
  }
  return false;
}
