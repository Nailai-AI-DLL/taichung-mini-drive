// 5A-1. Reviewed OSM service ways whose asphalt intersects a building in the 114 survey.
// Bind to the R0002 record as well as the OSM ID. No name-only snapping of parking aisles.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Origin } from '../../../src/map/projection';
import { QUANT, type WorldRoad } from '../../../src/map/types';
import { inRect, clipPolyline, type Rect, type Pt } from '../../../src/world/gen/geom';

const bindings = new Map<number, number>([
  [1165, 271956477], // 三民路二段149巷
  [1209, 271956482], // 光復路126巷
  [1212, 271956481], // 公園路41巷
  [1351, 330770263], // 臺灣大道一段527巷
  [1582, 762607348], // 臺灣大道一段655巷
  [1866, 258878132], // 漢口路三段12巷
  [2060, 1222570141], // 永興街298巷5弄
  [2231, 241890851], // 育才街6巷
  [2417, 866329897], // 中清路一段433巷
  [2604, 720102467], // 國強街93巷
  [3434, 882842973], // 忠太西路40巷
  [3632, 435297076], // 臺灣大道一段622巷58弄
  [3891, 1090432471], // 錦祥街
  [5710, 380184252], // 松竹路二段86巷38弄
  [7265, 397130460], // 中清路二段4巷26弄
  [7596, 584829410], // 中清路二段1226巷68弄
  [8109, 718898803], // 南京東路三段12巷10弄
  [8273, 315181933], // 軍功路二段116巷
  [8512, 1060472526], // 東山路一段37巷2弄
  [9208, 712635442], // 東山路二段100巷12弄
  [13592, 390368341], // 國光路
  [16650, 626668178], // 精誠路592巷
  [17433, 572431724], // 干城街200巷
  [45583, 342678267], // 大源九街
  [48394, 441797505], // 無名路
  [64465, 429345557], // 台中路71巷
  [65509, 1335926316], // 東光園路320巷
  [96654, 1153958303], // 忠義街38巷5弄
  [97598, 1425762559], // 西屯路一段222巷
  [98164, 444829444], // 西安街
  [98407, 313810772], // 長安路二段210巷
  [99374, 258226056], // 臺灣大道四段671巷1弄
  [101211, 444783347], // 合江街
  [101246, 232626876], // 寧夏路96巷
  [101976, 1153958315], // 何厝東二街77巷
  [101984, 61652357], // 甘州五街
  [102029, 203878907], // 華夏巷西五弄
  [128794, 257059541], // 西安南巷
  [129246, 475293646], // 振興路437巷59弄
]);

interface Way {
  id: number;
  line: Pt[];
  nodes: number[];
  pieces: WorldRoad[];
}
interface Reference {
  line: Pt[];
  width: number;
}
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mix = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const ease = (v: number) => {
  const t = clamp(v);
  return t * t * (3 - 2 * t);
};

function references(dir: string, origin: Origin) {
  const base = join(dir, 'shp/centerline/114期末_R0002_1226');
  const refs = new Map<number, Reference>();
  if (!existsSync(base + '.shp') || !existsSync(base + '.dbf') || !existsSync(join(dir, 'centerline-114.csv')))
    return refs;
  const db = readFileSync(base + '.dbf'),
    shp = readFileSync(base + '.shp');
  let record = db.readUInt16LE(8),
    offset = 100;
  for (const row of readFileSync(join(dir, 'centerline-114.csv'), 'utf8').split(/\r?\n/).slice(1)) {
    if (!row) continue;
    const start = offset + 8,
      id = +db.toString('ascii', record + 1, record + 9);
    record += db.readUInt16LE(10);
    offset = start + shp.readInt32BE(offset + 4) * 2;
    const way = bindings.get(id);
    if (!way) continue;
    const fields = row.split(','),
      width = +fields[7];
    if (
      +fields[0] !== id ||
      !(width >= 2 && width <= 8) ||
      fields[14] !== '平面路段' ||
      shp.readInt32LE(start + 36) !== 1
    )
      continue;
    const line: Pt[] = [];
    for (let i = 0; i < shp.readInt32LE(start + 40); i++) {
      const j = start + 48 + 16 * i;
      line.push([shp.readDoubleLE(j) - origin.e, origin.n - shp.readDoubleLE(j + 8)]);
    }
    if (line.length > 1 && dist(line[0], [+fields[10] - origin.e, origin.n - +fields[11]]) < 0.03)
      refs.set(way, { line, width });
  }
  return refs;
}

// Project only locally parallel segments. Fade to unchanged shared nodes, bends and survey ends.
export function alignService(
  line: Pt[],
  nodes: number[],
  ref: Pt[],
  shared: ReadonlySet<number>,
  nextId: () => number,
) {
  const result: Pt[] = [line[0]],
    ids = [nodes[0]],
    clear = new Set<number>();
  const fixed = (i: number) => {
    if (i === 0 || i === line.length - 1 || shared.has(nodes[i])) return true;
    const a = line[i - 1],
      b = line[i],
      c = line[i + 1];
    // Lock tight bends as well as junctions. Never drag the short return leg of a hairpin.
    return (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < 0.9 * dist(a, b) * dist(b, c);
  };
  const stations = [0],
    arc = [0];
  for (let i = 1; i < line.length; i++) stations.push(stations[i - 1] + dist(line[i - 1], line[i]));
  for (let i = 1; i < ref.length; i++) arc.push(arc[i - 1] + dist(ref[i - 1], ref[i]));
  const locks = stations.filter((_, i) => fixed(i));
  function project(p: Pt, a: Pt, b: Pt, at: number) {
    let best = 7,
      goal = p;
    for (let j = 1; j < ref.length; j++) {
      const c = ref[j - 1],
        d = ref[j],
        len = dist(c, d);
      if (len < 0.1) continue;
      const dx = (d[0] - c[0]) / len,
        dz = (d[1] - c[1]) / len;
      if (Math.abs((b[0] - a[0]) * dx + (b[1] - a[1]) * dz) < 0.92 * dist(a, b)) continue;
      const sec = (p[0] - c[0]) * dx + (p[1] - c[1]) * dz;
      if (sec < 0 || sec > len) continue;
      const target = mix(c, d, sec / len),
        distance = dist(p, target);
      if (distance >= best) continue;
      best = distance;
      const clearance = Math.min(
        ...locks.map((s) => Math.abs(s - at)),
        arc[j - 1] + sec,
        arc.at(-1)! - arc[j - 1] - sec,
      );
      goal = mix(p, target, ease(clearance / Math.max(9, distance * 3)));
    }
    return { point: goal, matched: best < 7 };
  }
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1],
      b = line[i],
      len = dist(a, b),
      steps = Math.max(1, Math.ceil(len / 4));
    for (let k = 1; k <= steps; k++) {
      const p = k === steps ? b : mix(a, b, k / steps);
      const at = stations[i - 1] + (len * k) / steps;
      const { point, matched } = project(p, a, b, at);
      if (matched) clear.add(result.length - 1);
      result.push(k === steps && fixed(i) ? b : point);
      ids.push(k === steps ? nodes[i] : nextId());
    }
  }
  return { line: result, nodes: ids, clear };
}

export function alignServiceWays(
  ways: Way[],
  dir: string,
  origin: Origin,
  rect: Rect,
  crossings: { nodes: number[] }[],
) {
  const refs = references(dir, origin),
    shared = new Set<number>(),
    seen = new Set<number>();
  const selected = new Map<number, Set<number>>();
  if (!refs.size) return selected;
  for (const w of ways)
    for (const id of w.nodes) {
      if (seen.has(id)) shared.add(id);
      seen.add(id);
    }
  for (const c of crossings) for (const id of c.nodes) shared.add(id);
  let synthetic = -1;
  for (const w of ways) {
    const ref = refs.get(w.id),
      road = w.pieces[0];
    if (
      !ref ||
      w.pieces.length !== 1 ||
      !road ||
      road.highway !== 'service' ||
      road.layer ||
      road.elev ||
      road.widthFrom === 'override' ||
      w.line.length !== w.nodes.length ||
      !inRect(w.line[0], rect)
    )
      continue;
    const aligned = alignService(w.line, w.nodes, ref.line, shared, () => synthetic--);
    if (!aligned.clear.size) continue;
    // The Taichung west boundary cuts one alley before its OSM endpoint. Only a
    // clipped suffix is allowed so clearance segment indices still match the road.
    const pieces = clipPolyline(aligned.line, rect);
    if (pieces.length !== 1 || pieces[0].slice(0, -1).some((p, i) => dist(p, aligned.line[i]) > 0.0001)) continue;
    w.line = aligned.line;
    w.nodes = aligned.nodes;
    road.pts = pieces[0].flatMap(([x, z]) => [Math.round(x * QUANT), Math.round(z * QUANT)]);
    road.width = Math.min(road.width, Math.max(2.6, ref.width));
    selected.set(w.id, aligned.clear);
  }
  return selected;
}
