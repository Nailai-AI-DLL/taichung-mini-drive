// 草悟道（臺灣大道至民生路）與市民廣場的鋪面、石椅和樹。用法：npx tsx tools/research/greenway.mts [輸出 json]
// 綠地範圍、自行車道與公園步道路線取自 OSM；步道寬度、弧度、石椅與樹的位置為美術推估（docs/decisions/0068）。
import { readFileSync, writeFileSync } from 'node:fs';
import { intersection, setPrecision, union } from 'polyclip-ts';
import { lonLatToWorld } from '../../src/map/projection';
import { pointInPolygon, type Pt } from '../../src/world/gen/geom';
import { GREENWAY_AXES } from '../../src/world/gen/greenway';

const out = process.argv[2] ?? 'src/world/gen/greenway.json';
const { meta } = JSON.parse(readFileSync('public/map/range-a/index.json', 'utf8'));
const world = JSON.parse(readFileSync('public/map/range-a/world.json', 'utf8'));
const osm = JSON.parse(readFileSync('data/osm/raw/range-a/range-a_area.json', 'utf8'));
const way = (id: number): Pt[] => osm.elements.find((e: { type: string; id: number }) => e.type === 'way' && e.id === id)
  .geometry.map((g: { lon: number; lat: number }) => lonLatToWorld(g.lon, g.lat, meta.origin));
const chain = (ids: number[]) => ids.flatMap((id, i) => i ? way(id).slice(1) : way(id));
const unpack = (q: number[]) => Array.from({ length: q.length / 2 }, (_, i): Pt => [q[2 * i] / 10, q[2 * i + 1] / 10]);
const round = (p: Pt): Pt => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100];
const near = ([x, z]: Pt) => x > 280 && x < 540 && z > 1230 && z < 2420;

// 圓角接頭與路段邊緣幾乎重合，不設容許誤差會合併失敗。
setPrecision(1e-6);
const BIKE_W = 3, STEP = 2;
const lengthOf = (l: Pt[]) => l.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - l[i][0], p[1] - l[i][1]), 0);
function at(l: Pt[], s: number): Pt {
  for (let i = 0; i + 1 < l.length; i++) {
    const d = Math.hypot(l[i + 1][0] - l[i][0], l[i + 1][1] - l[i][1]);
    if (s <= d || i + 2 === l.length) return [l[i][0] + (l[i + 1][0] - l[i][0]) * s / d, l[i][1] + (l[i + 1][1] - l[i][1]) * s / d];
    s -= d;
  }
  throw new Error('空路線');
}

/** over = 畫在人行道上面 */
type Patch = [kind: string, rings: Pt[][], over?: 1];
const patches: Patch[] = [], benches: number[][] = [], trees: Pt[] = [];
const obstacles: Pt[][] = [
  ...world.buildings.map((b: { rings: number[][] }) => unpack(b.rings[0])).filter((r: Pt[]) => r.some(near)),
  ...world.walks.map(unpack).filter((r: Pt[]) => r.some(near)),
];
const known: Pt[] = [];
for (let i = 0; i < world.furniture.trees.length; i += 3) {
  const p: Pt = [world.furniture.trees[i] / 10, world.furniture.trees[i + 1] / 10];
  if (near(p)) known.push(p);
}
const segment = (p: Pt, a: Pt, b: Pt) => {
  const dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
};
const clear = (p: Pt, gap: number) => obstacles.every(r => !pointInPolygon(p, r) && r.every((a, i) => segment(p, a, r[(i + 1) % r.length]) > gap));
const clip = (kind: string, ring: Pt[], parks: Pt[][], over?: 1) => {
  for (const park of parks) for (const poly of intersection([[...ring, ring[0]]], [[...park, park[0]]]))
    patches.push([kind, poly.map(r => r.slice(0, -1).map(p => round(p as Pt))), ...(over ? [over] as [1] : [])]);
};
const strip = (line: Pt[], from: number, to: number, width: number, step: number) => {
  const a: Pt[] = [], b: Pt[] = [], count = Math.max(1, Math.round((to - from) / step)), all = lengthOf(line);
  for (let i = 0; i <= count; i++) {
    const s = from + (to - from) * i / count, p = at(line, s), q = at(line, Math.max(0, s - 0.6)), r = at(line, Math.min(all, s + 0.6));
    const l = Math.hypot(r[0] - q[0], r[1] - q[1]), m: Pt = [-(r[1] - q[1]) / l, (r[0] - q[0]) / l];
    a.push([p[0] + m[0] * width / 2, p[1] + m[1] * width / 2]);
    b.push([p[0] - m[0] * width / 2, p[1] - m[1] * width / 2]);
  }
  return [...a, ...b.reverse()];
};
const bikeway = (line: Pt[], parks: Pt[][], width: number, over?: 1) => {
  clip('bike', strip(line, 0, lengthOf(line), width, 3), parks, over);
  for (let s = 2; s + 1.6 < lengthOf(line); s += 4) clip('dash', strip(line, s, s + 1.6, 0.16, 2), parks, over);
};
const plant = (p: Pt, parks: Pt[][]) => {
  if (parks.some(r => pointInPolygon(p, r)) && clear(p, 1.2) && known.every(t => Math.hypot(t[0] - p[0], t[1] - p[1]) > 5)) trees.push(round(p));
};

interface Walk { west: Pt[]; east: Pt[]; parks: Pt[][]; half: number; sway: number; margin: number; crossings?: number[] }
/** 中央石板步道：兩緣緩彎，端點與路口放寬成小廣場。west、east 為兩側邊界線。 */
function promenade({ west, east, parks, half, sway, margin, crossings = [] }: Walk) {
  const lw = lengthOf(west), le = lengthOf(east), length = (lw + le) / 2, n = Math.round(length / STEP);
  const stations = Array.from({ length: n + 1 }, (_, i) => {
    const s = i / n * length, w = at(west, i / n * lw), e = at(east, i / n * le);
    const gap = Math.hypot(e[0] - w[0], e[1] - w[1]), u: Pt = [(e[0] - w[0]) / gap, (e[1] - w[1]) / gap];
    const k = Math.max(0, 1 - Math.min(s, length - s, ...crossings.map(c => Math.abs(s - c))) / 17), open = k * k * (3 - 2 * k);
    const room = Math.min(gap / 2 - margin, 17), shift = sway * Math.sin(s / 18) * (1 - open);
    const edge = (phase: number) => { const h = half + 2.1 * Math.sin(s / 21 + phase) + 0.8 * Math.sin(s / 9.5 + phase * 2); return h + (room - h) * open; };
    const mid: Pt = [(w[0] + e[0]) / 2 + u[0] * shift, (w[1] + e[1]) / 2 + u[1] * shift], a = edge(0.4), b = edge(2.7);
    return { open, u, mid, w, e, west: [mid[0] - u[0] * a, mid[1] - u[1] * a] as Pt, east: [mid[0] + u[0] * b, mid[1] + u[1] * b] as Pt };
  });
  // 石板方向分成斜段與南北段，轉彎處各依較接近的方向。
  const dir = (i: number) => {
    const a = stations[Math.max(0, i - 1)], b = stations[Math.min(n, i + 1)], x = b.w[0] + b.e[0] - a.w[0] - a.e[0], z = b.w[1] + b.e[1] - a.w[1] - a.e[1];
    const dot = (v: readonly number[]) => Math.abs(x * v[0] + z * v[1]);
    return dot(GREENWAY_AXES.stoneNW) > dot(GREENWAY_AXES.stone) ? 'stoneNW' : 'stone';
  };
  for (let i = 0; i < n;) {
    let j = i + 1;
    while (j < n && dir(j) === dir(i)) j++;
    const run = stations.slice(i, j + 1);
    clip(dir(i), [...run.map(q => q.west), ...run.map(q => q.east).reverse()], parks);
    i = j;
  }
  for (const [side, start] of [['west', 9], ['east', 13]] as const) for (let i = start; i < n - 3; i += 8) {
    const q = stations[i], r = stations[i + 1], size = 2 + (i * 7 % 5) * 0.3;
    if (q.open > 0.02) continue;
    const a = q[side], b = r[side], o = side === 'west' ? -0.45 : 0.45;
    const p: Pt = [(a[0] + b[0]) / 2 + q.u[0] * o, (a[1] + b[1]) / 2 + q.u[1] * o];
    if (parks.some(park => pointInPolygon(p, park)) && clear(p, 2.8)) benches.push([...round(p), Math.round(Math.atan2(b[1] - a[1], b[0] - a[0]) * 1000) / 1000, size]);
  }
  // 兩側草地各一排樹。市府行道樹資料在這裡沒有樹，實景照片兩側都是大樹。
  for (const side of ['west', 'east'] as const) for (let i = side === 'west' ? 4 : 6; i < n - 2; i += 4) {
    const q = stations[i], seed = (i * 7919 + (side === 'west' ? 0 : 4129)) % 97 / 97, limit = side === 'west' ? q.w : q.e, edge = q[side];
    const room = Math.min(14, Math.hypot(limit[0] - edge[0], limit[1] - edge[1]) - BIKE_W / 2);
    if (q.open > 0.3 || room < 4) continue;
    const o = (2 + (room - 4) * (0.25 + 0.5 * seed)) * (side === 'west' ? -1 : 1);
    plant([edge[0] + q.u[0] * o, edge[1] + q.u[1] * o], parks);
  }
}

// 北段：臺灣大道至公益路，兩側自行車道為實際路線
const NORTH = [219484140, 219484142].map(way);
const WEST = chain([852253995, 852253996, 852253997]), EAST = chain([852587096, 852254001, 852253999]);
promenade({ west: WEST, east: EAST, parks: NORTH, half: 6.4, sway: 0, margin: BIKE_W / 2, crossings: [lengthOf(way(852253995))] });
for (const line of [WEST, EAST]) bikeway(line, NORTH, BIKE_W, 1);

/** OSM 步道改鋪石板。先合併再裁切，交會處不重疊。 */
const footways = (ids: [id: number, width: number][], parks: Pt[][], over?: 1) => {
  const rings = ids.flatMap(([id, width]) => {
    const line = way(id), pieces: Pt[][] = [];
    // 逐段加圓角接頭，封閉環狀步道也能合併成帶洞的面。
    for (let i = 0; i + 1 < line.length; i++) pieces.push(strip([line[i], line[i + 1]], 0, lengthOf([line[i], line[i + 1]]), width, 1e3));
    for (const p of line) pieces.push(Array.from({ length: 10 }, (_, k): Pt => [p[0] + Math.cos(k * Math.PI / 5) * width / 2, p[1] + Math.sin(k * Math.PI / 5) * width / 2]));
    return pieces;
  }).map(r => [r.map(round)].map(q => [...q, q[0]]));
  const [first, ...rest] = rings;
  for (const poly of intersection(union(first, ...rest), parks.map(p => [[...p, p[0]]])))
    patches.push(['stone', poly.map(r => r.slice(0, -1).map(p => round(p as Pt))), ...(over ? [over] as [1] : [])]);
};
// 市民廣場：環狀步道與斜向步道，中央草坪不動。環狀步道和市府人行道重疊，畫在上層才完整
footways([[272607897, 6], [852253990, 3.2], [852253991, 3.2], [852253992, 3.2]], [way(544377823)], 1);
// 南段第一塊：實際公園步道
const SOUTH = [219484629, 326740477, 219484630, 219484631].map(way);
footways([[774649310, 3.2], [1172762382, 3.6], [1172762383, 3], [1172762384, 3]], [SOUTH[0]]);
for (const id of [774649310, 1172762382]) for (let s = 6; s < lengthOf(way(id)) - 4; s += 11) {
  const p = at(way(id), s), q = at(way(id), s + 1), l = Math.hypot(q[0] - p[0], q[1] - p[1]), k = id === 774649310 ? 5.5 : -5.5;
  plant([p[0] + (q[1] - p[1]) / l * k, p[1] - (q[0] - p[0]) / l * k], [SOUTH[0]]);
}
// 南段其餘三塊：沿用北段樣式
for (const park of SOUTH.slice(1)) {
  const z = park.map(p => p[1]), z0 = Math.min(...z), z1 = Math.max(...z);
  promenade({ west: [[447, z0], [447, z1]], east: [[511, z0], [511, z1]], parks: [park], half: 6.4, sway: 6, margin: 8 });
}
footways([[1550029525, 2.6], [355383494, 2.6]], SOUTH.slice(2));
// 南段自行車道與市府的樹重疊，往人行道內側移 2.8 m
const ride = chain([1435067516, 1435067517, 1435067518, 1435067519, 1435067520, 1435067521, 1435067522]).filter(p => p[0] > 515).map((p): Pt => [p[0] - 2.8, p[1]]);
bikeway(ride, SOUTH, 2.2, 1);

// 樹不能種在石板、自行車道上。
const kept = trees.filter(p => patches.every(([, rings]) => !pointInPolygon(p, rings[0]) || rings.slice(1).some(h => pointInPolygon(p, h))));
writeFileSync(out, JSON.stringify({ builtAt: meta.builtAt, osmTimestamp: meta.osmTimestamp, patches, benches, trees: kept }) + '\n');
console.log('patches', patches.length, 'benches', benches.length, 'trees', kept.length, '/', trees.length);
