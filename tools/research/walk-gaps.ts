// 量「柏油與實際人行道之間露出的地面」和「人行道背後露出的柏油」(docs/decisions/0066)。
// 用法:npx tsx tools/research/walk-gaps.ts [world.json] [輸出.json]
// 把遊戲實際生成的地面網格依繪製順序畫到 0.5 m 的平面圖上再判斷,不另外推算幾何。
import { readFileSync, writeFileSync } from 'node:fs';
import { hexToRgb, PALETTE } from '../../src/config/palette';
import type { WorldJson } from '../../src/map/types';
import { buildChunk, decodeWorld } from '../../src/world/chunks';
import type { MeshArrays } from '../../src/world/gen/mesh';

const [file = 'public/map/range-a/world.json', out] = process.argv.slice(2);
const K = 2, REACH = 4 * K;
const OTHER = 0, ASPHALT = 1, WALK = 2, ROAD = 3, WATER = 4, BUILDING = 5, GREEN = 6;
const json = JSON.parse(readFileSync(file, 'utf8')) as WorldJson;
const world = decodeWorld(json);
const X0 = -4100, Z0 = -4000, W = 12750 * K, H = 8000 * K;
const map = new Uint8Array(W * H);

function fill(pts: number[][], v: number) {
  let z0 = Infinity, z1 = -Infinity;
  for (const p of pts) { z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
  for (let j = Math.max(0, Math.ceil((z0 - Z0) * K - 0.5)); j <= Math.min(H - 1, Math.floor((z1 - Z0) * K - 0.5)); j++) {
    const z = Z0 + (j + 0.5) / K, xs: number[] = [];
    for (let i = 0, k = pts.length - 1; i < pts.length; k = i++) {
      const a = pts[k], b = pts[i];
      if (a[1] > z !== b[1] > z) xs.push(a[0] + ((z - a[1]) * (b[0] - a[0])) / (b[1] - a[1]));
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const a = Math.max(0, Math.ceil((xs[i] - X0) * K - 0.5)), b = Math.min(W - 1, Math.floor((xs[i + 1] - X0) * K - 0.5));
      if (b >= a) map.fill(v, j * W + a, j * W + b + 1);
    }
  }
}
const same = (c: ArrayLike<number>, i: number, rgb: number[]) => Math.abs(c[i] - rgb[0]) + Math.abs(c[i + 1] - rgb[1]) + Math.abs(c[i + 2] - rgb[2]) < 0.01;
const rgb = { road: hexToRgb(PALETTE.road), walk: hexToRgb(PALETTE.sidewalk), curb: hexToRgb(PALETTE.curb), water: hexToRgb(PALETTE.water) };
function paint(m: MeshArrays, kind?: number) {
  for (let t = 0; t < m.index.length; t += 3) {
    const v = [0, 1, 2].map(k => [m.position[m.index[t + k] * 3], m.position[m.index[t + k] * 3 + 2]]);
    const c = m.index[t] * 3;
    fill(v, kind ?? (same(m.color, c, rgb.road) ? ASPHALT : same(m.color, c, rgb.walk) || same(m.color, c, rgb.curb) ? WALK : same(m.color, c, rgb.water) ? WATER : GREEN));
  }
}
const chunks = [...world.chunks.values()], roads: MeshArrays[] = [], rings: number[][][] = [];
for (const c of chunks) {
  for (const b of c.buildings) rings.push(b.rings[0]);
  const m = buildChunk({ ...c, buildings: [] }, false);
  paint(m.ground);
  roads.push(m.roadSurface);
}
for (const m of roads) paint(m, ROAD);
for (const c of chunks) for (const m of c.street.medians) for (let i = 1; i < m.line.length; i++) {
  const [a, b] = [m.line[i - 1], m.line[i]], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const n = [(b[1] - a[1]) / l / 2, (a[0] - b[0]) / l / 2], u = m.ws[i - 1] / 10 + 0.6, v = m.ws[i] / 10 + 0.6;
  fill([[a[0] + n[0] * u, a[1] + n[1] * u], [b[0] + n[0] * v, b[1] + n[1] * v], [b[0] - n[0] * v, b[1] - n[1] * v], [a[0] - n[0] * u, a[1] - n[1] * u]], BUILDING);
}
for (const r of rings) fill(r, BUILDING);

const dirs = [1, W, W + 1, W - 1];
// 回傳 [先碰到什麼, 隔幾格];碰到建築、分隔島、水面或綠地不算(隔著水圳的人行道本來就不該補)
const see = (p: number, step: number): [number, number] => {
  for (let k = 1; k <= REACH; k++) {
    const v = map[p + step * k];
    if (v === BUILDING || v === WATER || v === GREEN) return [-1, k];
    if (v !== OTHER) return [v === ASPHALT || v === ROAD ? ROAD : v, k];
  }
  return [-1, REACH];
};
const mark = new Uint8Array(W * H);
for (let p = REACH * W + REACH; p < W * H - REACH * W - REACH; p++) {
  const v = map[p];
  if (v === OTHER) {
    for (const d of dirs) {
      const [a, i] = see(p, d), [b, j] = see(p, -d);
      if (a > 0 && b > 0 && a !== b && (i + j - 1) * (d === 1 || d === W ? 1 : Math.SQRT2) <= REACH) { mark[p] = 1; break; }
    }
  }
}
// 背後黑塊:沒有和車道相連的柏油(被人行道隔開,從背後露出來)
{
  const seen = new Uint8Array(W * H), stack: number[] = [];
  for (let p = 0; p < map.length; p++) if (map[p] === ROAD) {
    for (const d of [1, -1, W, -W]) if (map[p + d] === ASPHALT && !seen[p + d]) { seen[p + d] = 1; stack.push(p + d); }
  }
  while (stack.length) { const q = stack.pop()!; for (const d of [1, -1, W, -W]) if (map[q + d] === ASPHALT && !seen[q + d]) { seen[q + d] = 1; stack.push(q + d); } }
  for (let p = 0; p < map.length; p++) if (map[p] === ASPHALT && !seen[p]) mark[p] = 2;
}
const groups: { kind: number; area: number; x: number; z: number }[] = [];
for (let p = 0; p < mark.length; p++) if (mark[p]) {
  const kind = mark[p], stack = [p];
  mark[p] = 0;
  let n = 0, sx = 0, sz = 0;
  while (stack.length) {
    const q = stack.pop()!;
    n++; sx += q % W; sz += Math.floor(q / W);
    for (const d of [1, -1, W, -W, W + 1, W - 1, -W + 1, -W - 1]) if (mark[q + d] === kind) { mark[q + d] = 0; stack.push(q + d); }
  }
  groups.push({ kind, area: n / K / K, x: Math.round(X0 + sx / n / K), z: Math.round(Z0 + sz / n / K) });
}
groups.sort((a, b) => b.area - a.area);
for (const [kind, name] of [[1, '柏油與人行道之間露出的裸地'], [2, '人行道背後的柏油']] as const) {
  const g = groups.filter(o => o.kind === kind);
  console.log(`${name}:${Math.round(g.reduce((s, o) => s + o.area, 0))} m²,${g.length} 塊,其中 ≥ 2 m² ${g.filter(o => o.area >= 2).length} 塊`);
  for (const o of g.slice(0, 12)) console.log(`  (${o.x}, ${o.z}) ${o.area} m²`);
}
if (out) {
  writeFileSync(out, JSON.stringify(groups));
  writeFileSync(out + '.raw', map);
}
