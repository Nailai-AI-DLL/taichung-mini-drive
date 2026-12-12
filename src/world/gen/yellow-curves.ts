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
  // 密集連彎的轉角會疊加。只有兩側都另有車道虛線時才允許加長平滑區，
  // 同時保留至少 2.5 m 到相鄰虛線的距離，不在兩幅分隔的中央補面上放寬。
  const lanes = marks.filter(m => !m.c && m.d).map(m => m.o / 100);
  const room = Math.min(0.8, ...lanes.map(Math.abs).map(w => w - 2.5));
  if (turns.length < 3 || room <= 0.18 || !lanes.some(o => o < 0) || !lanes.some(o => o > 0) || gentle(out)) return out;
  for (const radius of [5, 6, 7.5, 9.5]) {
    const r = Math.min(radius, total / 2);
    const count = Math.ceil(total / 0.8);
    const curve: Pt[] = [line[0]];
    for (let i = 1; i < count; i++) {
      const s = total * i / count;
      let x = 0, z = 0;
      for (const { at, dx, dz } of turns) {
        if (Math.abs(s - at) >= r) continue;
        // 對端點奇延拓，整合轉向時不截短靠近路口的平滑區，也不移動端點。
        const weight = (t: number) => Math.max(0, r - Math.abs(t - at)) ** 2;
        const k = (weight(s) - weight(-s) - weight(2 * total - s)) / (4 * r);
        x += dx * k;
        z += dz * k;
      }
      if (Math.hypot(x, z) > room) return out;
      const [px, pz] = pointAt(line, cum, s).p;
      curve.push([px + x, pz + z]);
    }
    curve.push(line.at(-1)!);
    if (gentle(curve)) return curve;
  }
  return out;
}

// 以每個頂點前後的單位切線估計曲率，目標最小轉彎半徑 26 m。
function gentle(line: Pt[]) {
  for (let i = 1; i + 1 < line.length; i++) {
    const [x, z] = line[i], [ax, az] = line[i - 1], [bx, bz] = line[i + 1];
    const a = Math.hypot(x - ax, z - az), b = Math.hypot(bx - x, bz - z);
    if (!a || !b || 52 * Math.hypot((x - ax) / a - (bx - x) / b, (z - az) / a - (bz - z) / b) > a + b) return false;
  }
  return true;
}
