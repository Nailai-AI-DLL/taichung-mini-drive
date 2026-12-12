// 依 XZ 半開交點將三角形切成 ±60 m 內的區間。合併僅容許 3 mm 浮點接縫。
export function hit(q, x, z, X, Z) {
  const a = (x - q.x) * q.v - (z - q.z) * q.u;
  const b = (X - q.x) * q.v - (Z - q.z) * q.u;
  if ((a >= 0) === (b >= 0)) return;
  const t = a / (a - b);
  return (x - q.x + (X - x) * t) * q.u + (z - q.z + (Z - z) * t) * q.v;
}

export function interval(q, mesh, out) {
  if (!mesh?.index.length) return;
  const p = mesh.position, idx = mesh.index;
  for (let i = 0; i < idx.length; i += 3) {
    const a = 3 * idx[i], b = 3 * idx[i+1], c = 3 * idx[i+2];
    const x = p[a], z = p[a+2], X = p[b], Z = p[b+2], xx = p[c], zz = p[c+2];
    if (Math.max(x,X,xx) < q.x-60 || Math.min(x,X,xx) > q.x+60 ||
        Math.max(z,Z,zz) < q.z-60 || Math.min(z,Z,zz) > q.z+60) continue;
    const h = [hit(q,x,z,X,Z), hit(q,X,Z,xx,zz), hit(q,xx,zz,x,z)].filter(v => v !== undefined);
    if (h.length !== 2) continue;
    const lo = Math.max(-60, Math.min(...h)), hi = Math.min(60, Math.max(...h));
    if (hi > lo) out.push([lo, hi]);
  }
}

export function merge(arr) {
  const out = [];
  for (const [a,b] of arr.sort((a,b) => a[0] - b[0])) {
    if (!out.length || out.at(-1)[1] < a - 0.003) out.push([a,b]);
    else out.at(-1)[1] = Math.max(out.at(-1)[1], b);
  }
  return out;
}
