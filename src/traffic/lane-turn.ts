// 局部銜接兩條車道的中心線，路口距離由道路折線上的進度決定。
// 入、出各占不到半段，連續短街廓不會同時套到兩條曲線。
interface Leg {
  dx: number;
  dz: number;
  len: number;
}
export interface TurnPath {
  entry: number;
  exit: number;
  sample(s: number): { x: number; z: number; dx: number; dz: number };
}

export function laneTurn(x: number, z: number, a: Leg, b: Leg, left: number, right: number): TurnPath | undefined {
  const cross = a.dx * b.dz - a.dz * b.dx;
  const dot = a.dx * b.dx + a.dz * b.dz;
  const ax = x - a.dz * left,
    az = z + a.dx * left;
  const bx = x - b.dz * right,
    bz = z + b.dx * right;
  if (dot > 0.999 && Math.hypot(ax - bx, az - bz) < 0.08) return;
  const span = Math.max(8, Math.abs(left) + 4, Math.abs(right) + 4);
  const entry = Math.min(a.len * 0.48, span),
    exit = Math.min(b.len * 0.48, span);
  if (Math.min(entry, exit) < 0.1) return;
  const x0 = ax - a.dx * entry,
    z0 = az - a.dz * entry;
  const x3 = bx + b.dx * exit,
    z3 = bz + b.dz * exit;
  // 內側轉彎的兩條偏移線早於路口中心相交，外側則較晚。控制點向交點收攏，
  // 近直線改用有限切線，死巷回頭的兩個控制點止於路端。
  let h0 = entry * (dot < -0.85 ? 1 : 2 / 3);
  let h1 = exit * (dot < -0.85 ? 1 : 2 / 3);
  if (Math.abs(cross) > 0.45 && dot > -0.85) {
    const d0 = entry + ((bx - ax) * b.dz - (bz - az) * b.dx) / cross;
    const d1 = exit - ((bx - ax) * a.dz - (bz - az) * a.dx) / cross;
    if (d0 > 0 && d1 > 0) {
      const r = Math.min(d0, d1, 3);
      h0 = Math.min(entry + 2, d0 - 0.45 * r);
      h1 = Math.min(exit + 2, d1 - 0.45 * r);
    }
  }
  const x1 = x0 + h0 * a.dx,
    z1 = z0 + h0 * a.dz;
  const x2 = x3 - h1 * b.dx,
    z2 = z3 - h1 * b.dz;
  const at = (t: number, p: number, q: number, r: number, s: number) => {
    const u = 1 - t;
    return u * u * u * p + 3 * u * t * (u * q + t * r) + t * t * t * s;
  };
  // 查弧長表而非等參數前進，避免切點處加速。表只在確定走這條路時建立一次。
  const n = 32,
    lengths = new Float64Array(n + 1);
  let px = x0,
    pz = z0;
  for (let i = 1; i <= n; i++) {
    const x = at(i / n, x0, x1, x2, x3),
      z = at(i / n, z0, z1, z2, z3);
    lengths[i] = lengths[i - 1] + Math.hypot(x - px, z - pz);
    px = x;
    pz = z;
  }
  return {
    entry,
    exit,
    sample(s) {
      const d = lengths[n] * Math.max(0, Math.min(1, (s + entry) / (entry + exit)));
      let lo = 0,
        hi = n;
      while (hi - lo > 1) {
        const m = (lo + hi) >> 1;
        if (lengths[m] < d) lo = m;
        else hi = m;
      }
      const t = (lo + (d - lengths[lo]) / (lengths[hi] - lengths[lo] || 1)) / n,
        u = 1 - t;
      const dx = u * u * (x1 - x0) + 2 * u * t * (x2 - x1) + t * t * (x3 - x2);
      const dz = u * u * (z1 - z0) + 2 * u * t * (z2 - z1) + t * t * (z3 - z2);
      const len = Math.hypot(dx, dz) || 1;
      return { x: at(t, x0, x1, x2, x3), z: at(t, z0, z1, z2, z3), dx: dx / len, dz: dz / len };
    },
  };
}
