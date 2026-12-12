// 只對同軸的雙黃實線圓角。先平滑中軸再偏移兩側，不改動柏油、路口、同軸白線或虛線相位。
import type { WorldStreet } from '../../map/types';
import type { Pt } from './geom';
import { cumLength, pointAt } from './polyline';

type Marks = WorldStreet['strips'][number]['m'];
export function yellowAxis(line: Pt[], marks: Marks): Pt[] {
  if (line.length < 3) return line;
  const y = marks.filter((m) => m.c === 1 && !m.d);
  if (y.length !== 2 || !y[0].o || y[0].o !== -y[1].o) return line;
  const cum = cumLength(line),
    total = cum.at(-1)!;
  const turns: { at: number; r: number; dx: number; dz: number }[] = [];
  let peak = 0;
  for (let i = 1; i < line.length - 1; i++) {
    const a = line[i - 1],
      b = line[i],
      c = line[i + 1];
    const before = cum[i] - cum[i - 1],
      after = cum[i + 1] - cum[i];
    if (Math.min(before, after) < 0.01) return line;
    const dx = (c[0] - b[0]) / after - (b[0] - a[0]) / before;
    const dz = (c[1] - b[1]) / after - (b[1] - a[1]) / before;
    const sine = Math.hypot(dx, dz) * 0.5;
    peak = Math.max(peak, sine);
    if (sine >= 0.01) turns.push({ at: cum[i], r: Math.min(3.5, cum[i], total - cum[i]), dx, dz });
  }
  if (peak < 0.02) return line;
  // 將轉角前後的單位切線在局部區間做線性內插，積分後即為下方二次位移。
  // 鄰近轉角可疊加，首尾保持原點。過大的合成偏移保留原線，避免切過分隔島。
  const stations = cum.slice();
  for (const { at, r } of turns) {
    const steps = Math.ceil(r * 2);
    for (let i = 0; i <= steps; i++) stations.push(at - r + (2 * r * i) / steps);
  }
  stations.sort((a, b) => a - b);
  const out: Pt[] = [line[0]];
  let last = 0;
  for (const s of stations) {
    if (s - last < 0.1 || total - s < 0.1) continue;
    let x = 0,
      z = 0;
    for (const { at, r, dx, dz } of turns) {
      const reach = r - Math.abs(s - at);
      if (reach <= 0) continue;
      const k = (reach * reach) / (4 * r);
      x += dx * k;
      z += dz * k;
    }
    if (Math.hypot(x, z) > 0.18) return line;
    const [px, pz] = pointAt(line, cum, s).p;
    out.push([px + x, pz + z]);
    last = s;
  }
  out.push(line.at(-1)!);
  return out;
}
