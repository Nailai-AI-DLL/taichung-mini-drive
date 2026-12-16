// node --import tsx tools/research/approach-marks.mjs <out-dir> [public/map/range-a]
// 純離線圖案。只讀原始 OSM 與同版 index/world，不改道路、交通規則或地圖發行檔。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import Flatbush from 'flatbush';
import { BAR_LEN, LINE_W, STOP_W, BAR_W } from '../../src/config/street.ts';
import { SIGNAL_OSM_R } from '../../src/config/furniture.ts';
import { lonLatToWorld } from '../../src/map/projection.ts';
import { markedLanes } from '../../src/map/lane-layout.ts';
import { RoadIndex } from '../../src/map/road-index.ts';
import { TrafficSignals } from '../../src/traffic/signals.ts';
import { MeshBuilder } from '../../src/world/gen/mesh.ts';
import { createJunctionPainter } from '../../src/world/gen/junction-symbols.ts';
import { GridElevationSampler } from '../../src/world/surface.ts';
import { buildChunk, decodeWorld } from '../../src/world/chunks.ts';
import { paintedLines } from '../../src/world/gen/painted-lines.ts';
import { at, bounds, conflicts, scooterBay, turnMasks } from './approach-mark-rules.ts';

const [out, root = 'public/map/range-a'] = process.argv.slice(2);
assert(out, '請指定輸出目錄');
const sha = (data) => createHash('sha256').update(data).digest('hex');
const hashes = {};
function read(name, file) {
  const raw = readFileSync(file);
  hashes[name] = sha(raw);
  return JSON.parse(raw);
}
const { meta } = read('index', join(root, 'index.json'));
const map = read('world', join(root, 'world.json'));
const source = read('osm', 'data/osm/raw/range-a/range-a_area.json');
const lights = read('signals', 'data/osm/raw/range-a/range-a_signals.json');
assert.deepEqual(map.meta, meta);
assert.equal(meta.area, 'range-a');
assert.equal(meta.osmTimestamp, source.osm3s.timestamp_osm_base);
const { builtAt, osmTimestamp, origin } = meta;
const grid = read('elevation', join(root, 'elevation.json'));
const dtm = new GridElevationSampler({ ...grid, heights: grid.heights.map((h) => h / grid.quant) });
const world = decodeWorld(map, dtm),
  roads = new RoadIndex(world.roads);
const heads = new TrafficSignals(roads, world);
for (const c of world.chunks.values()) if (c.furniture.signals.length) heads.setChunk(c.key, c.furniture.signals);
const all = heads.snapshot();
const stops = all.filter((h) => h.stopLineMatched).sort((a, b) => a.way - b.way || a.x - b.x || a.z - b.z);
const osm = new Map(source.elements.filter((e) => e.type === 'way').map((e) => [e.id, e]));
const turnKeys = (e) => Object.keys(e.tags ?? {}).filter((k) => /^turn:lanes(:(forward|backward))?$/.test(k));
const tagged = [...osm.values()].filter((e) => turnKeys(e).length);
const signals = lights.elements
  .filter((p) => p.type === 'node' && p.tags?.highway === 'traffic_signals')
  .map((p) => lonLatToWorld(p.lon, p.lat, origin));

function spatial(items) {
  const tree = new Flatbush(items.length);
  for (const item of items) tree.add(...bounds(item));
  tree.finish();
  return (p, pad = 0) => tree.search(...bounds(p, pad)).map((i) => items[i]);
}
const obstacles = [];
function segment(a, b, width, type) {
  const len = Math.hypot(a[0] - b[0], a[1] - b[1]);
  if (!len) return;
  obstacles.push({
    type,
    x: (a[0] + b[0]) / 2,
    z: (a[1] + b[1]) / 2,
    dx: (b[0] - a[0]) / len,
    dz: (b[1] - a[1]) / len,
    width,
    length: len,
  });
}
// 直接讀取現行標線的平移、虛線與接縫結果。相鄰格共用來源物件，取各格內的相關線段。
for (const c of world.chunks.values()) {
  const paint = paintedLines(c.street.strips);
  for (const s of c.street.strips) {
    const stroke = paint(s);
    for (const m of s.m) {
      const type = m.w === STOP_W * 100 ? 'stop' : !m.c && !m.d && m.w === LINE_W * 100 && m.o ? 'solid' : 'stripe';
      for (const line of stroke(m))
        for (let i = 1; i < line.length; i++) {
          const a = line[i - 1],
            b = line[i],
            r = c.rect;
          if (
            Math.max(a[0], b[0]) < r.minX - 1 ||
            Math.min(a[0], b[0]) > r.maxX + 1 ||
            Math.max(a[1], b[1]) < r.minZ - 1 ||
            Math.min(a[1], b[1]) > r.maxZ + 1
          )
            continue;
          segment(a, b, m.w / 100, type);
        }
    }
  }
  for (const m of c.street.medians)
    for (let i = 1; i < m.line.length; i++)
      segment(m.line[i - 1], m.line[i], Math.max(m.ws[i - 1], m.ws[i]) / 10, 'median');
}
// 使用全部枕木紋的投影外框，連同條紋空隙也不放圖案。
for (const cw of map.street.crosswalks) {
  const v = cw.v / 1000,
    diff = (cw.u - cw.v) / 1000;
  obstacles.push({
    type: 'crosswalk',
    x: cw.p[0] / 10,
    z: cw.p[1] / 10,
    dx: Math.cos(v),
    dz: Math.sin(v),
    length: Math.max(cw.h / 5, BAR_W) + BAR_LEN * Math.abs(Math.cos(diff)),
    width: BAR_LEN * Math.abs(Math.sin(diff)),
  });
}
const nearby = spatial(obstacles);
const fixed = (v, n = 3) => +v.toFixed(n);
function position(h, back, right, width, length) {
  const [x, z] = at(h, -back, right);
  return { x: fixed(x), z: fixed(z), dx: fixed(h.dx, 6), dz: fixed(h.dz, 6), width: fixed(width), length };
}
const used = [],
  arrows = [],
  boxes = [],
  arrowSources = [];
const reject = { arrows: {}, boxes: {} };
function skip(group, reason) {
  const d = reject[group];
  d[reason] = (d[reason] ?? 0) + 1;
}
// 柏油在分格前沿路軸切線，近格界時不能假設鄰格會生成同一段柏油。
// 比較完整符號與所有有支撐格片的水平面積，部分懸空也排除。
const pavement = new Map();
function area({ pos: p, idx }) {
  let a = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const u = idx[i] * 3,
      v = idx[i + 1] * 3,
      w = idx[i + 2] * 3;
    a += Math.abs((p[v + 2] - p[u + 2]) * (p[w] - p[u]) - (p[w + 2] - p[u + 2]) * (p[v] - p[u])) / 2;
  }
  return a;
}
function supported(id, p, mask) {
  const { x, z, dx, dz, width, length } = p;
  const draw = createJunctionPainter({
    arrows: mask ? [[id, x, z, dx, dz, mask]] : [],
    boxes: mask ? [] : [[id, x, z, dx, dz, width, length]],
  });
  const rect = { minX: x - 10, minZ: z - 10, maxX: x + 10, maxZ: z + 10 };
  const plane = new MeshBuilder(),
    full = new MeshBuilder(),
    drawn = new MeshBuilder();
  plane.flatPolygon(
    [
      [x - 10, z - 10],
      [x + 10, z - 10],
      [x + 10, z + 10],
      [x - 10, z + 10],
    ],
    0.03,
    [1, 1, 1],
  );
  draw(full, rect, plane.toArrays(), undefined, 0.045);
  const [x0, z0, x1, z1] = bounds(p, 0.01);
  const cell = (x) => Math.floor(x / world.chunkSize);
  for (let i = cell(x0); i <= cell(x1); i++)
    for (let j = cell(z0); j <= cell(z1); j++) {
      const key = i + ',' + j,
        c = world.chunks.get(key);
      if (!c?.street.strips.length) continue;
      if (!pavement.has(key)) {
        const chunk = { ...c, buildings: [], landmarks: [], junctionSymbols: false };
        pavement.set(key, buildChunk(chunk, false, dtm, [], meta.bounds).roadSurface);
      }
      draw(drawn, c.rect, pavement.get(key), undefined, 0.045);
    }
  return drawn.idx.length && full.idx.length && Math.abs(area(drawn) - area(full)) < Math.min(0.01, area(full) * 0.001);
}
// 確認矩形全程都在同一 OSM 路段、同一平面，且未接近既有圖案邊界。
// A way can contain several widths. RoadIndex iteration order follows the spatial grid.
function nearestPart(hits, way) {
  return hits.filter(r => r.way.osmId === way)
    .sort((a, b) => a.distance - b.distance || Math.abs(a.y) - Math.abs(b.y) || a.segment - b.segment)[0];
}

function unsafe(h, p) {
  const [loX, loZ, hiX, hiZ] = bounds(p),
    [x0, z0, x1, z1] = meta.bounds;
  if (loX < x0 || loZ < z0 || hiX >= x1 || hiZ >= z1) return 'boundary';
  for (const d of [-0.5, 0, 0.5]) {
    const [x, z] = at(p, d * p.length, 0);
    const hit = nearestPart(roads.near(x, z, 25, 0), h.way);
    if (
      !hit ||
      Math.abs(hit.y) > 0.1 ||
      Math.abs(hit.dirX * p.dx + hit.dirZ * p.dz) < 0.992 ||
      hit.distance + p.width / 2 + 0.25 > hit.way.width / 2 ||
      Math.abs((hit.x - x) * p.dx + (hit.z - z) * p.dz) > 0.35
    )
      return 'roadFit';
  }
  const clash = nearby(p, 0.25).find((row) => conflicts(row, p));
  if (clash) return clash.type;
  if (used.some((prev) => conflicts(prev, p, 0.4))) return 'otherSymbol';
}
// 只有車道數、行向及 OSM 標記一致，才在靠近原 way 下游端的停止線前畫箭頭。
function arrowsAt(h, road, e, forward) {
  const tags = e.tags,
    lanes = markedLanes(road);
  const layout = turnMasks(tags, road.oneway, forward, lanes.count);
  if (!layout) return skip('arrows', 'missingDirectionOrLaneMismatch');
  if (lanes.width < 2.65 || !layout.masks.some(Boolean)) return skip('arrows', 'widthOrUnsupported');
  const endpoint = forward ? e.geometry.at(-1) : e.geometry[0];
  const [x, z] = lonLatToWorld(endpoint.lon, endpoint.lat, origin);
  if (Math.hypot(x - h.x, z - h.z) > 38 || (x - h.x) * h.dx + (z - h.z) * h.dz < 0)
    return skip('arrows', 'notDownstream');
  let reason;
  for (const back of [8.5, 6, 11.5]) {
    const group = [];
    reason = undefined;
    for (const [i, mask] of layout.masks.entries()) {
      if (!mask) continue;
      const p = position(h, back, lanes.start + (i + 0.5) * lanes.width, 1.9, 5);
      reason = unsafe(h, p) ?? (supported(h.way, p, mask) ? undefined : 'pavement');
      if (reason) break;
      group.push({ p, mask });
    }
    if (reason) continue;
    for (const { p, mask } of group) {
      arrows.push([h.way, p.x, p.z, p.dx, p.dz, mask]);
      used.push(p);
    }
    arrowSources.push({ osmId: h.way, key: layout.key, value: layout.value, back, count: group.length });
    return;
  }
  skip('arrows', reason);
}
function boxAt(h, road, tags) {
  const bay = scooterBay(road, tags);
  if (typeof bay === 'string') return skip('boxes', bay);
  if (!signals.some(([x, z]) => Math.hypot(x - h.x, z - h.z) <= SIGNAL_OSM_R)) return skip('boxes', 'noOsmSignal');
  const p = position(h, 2.65, bay.offset, bay.width, bay.length);
  const reason = unsafe(h, p);
  if (reason) return skip('boxes', reason);
  const lines = nearby(p, 4).filter((m) => m.type === 'solid' && Math.abs(m.dx * p.dx + m.dz * p.dz) > 0.99);
  for (const back of [0.9, 2.65, 4.4]) {
    const [x, z] = at(h, -back, bay.inner);
    if (
      !lines.some(
        (m) =>
          Math.abs((x - m.x) * m.dx + (z - m.z) * m.dz) <= m.length / 2 + 0.05 &&
          Math.abs((z - m.z) * m.dx - (x - m.x) * m.dz) <= 0.18,
      )
    )
      return skip('boxes', 'missingPaintedDivider');
  }
  if (!supported(h.way, p)) return skip('boxes', 'pavement');
  boxes.push([h.way, p.x, p.z, p.dx, p.dz, p.width, p.length]);
  used.push(p);
}
const turns = stops.filter((h) => turnKeys(osm.get(h.way) ?? {}).length);
for (const h of turns) {
  const hit = nearestPart(roads.near(h.x, h.z, 1, 0), h.way);
  if (!hit) {
    skip('arrows', 'noRoad');
    continue;
  }
  const e = osm.get(h.way);
  const aligned = hit.dirX * h.dx + hit.dirZ * h.dz > 0;
  arrowsAt(h, hit.way, e, e.tags.oneway === '-1' ? !aligned : aligned);
}
for (const h of stops) {
  const hit = nearestPart(roads.near(h.x, h.z, 1, 0), h.way);
  const tags = osm.get(h.way)?.tags;
  if (!hit || !tags) {
    skip('boxes', 'noRoad');
    continue;
  }
  boxAt(h, hit.way, tags);
}
const sum = (d) => Object.values(d).reduce((a, b) => a + b, 0);
assert.equal(arrowSources.length + sum(reject.arrows), turns.length);
assert.equal(boxes.length + sum(reject.boxes), stops.length);
assert.equal(arrows.length + boxes.length, used.length);
const json = JSON.stringify({ builtAt, osmTimestamp, arrows, boxes }) + '\n';
const summary = {
  builtAt,
  osmTimestamp,
  signalTimestamp: lights.osm3s.timestamp_osm_base,
  hashes: { ...hashes, output: sha(json) },
  bytes: Buffer.byteLength(json),
  heads: all.length,
  matchedStops: stops.length,
  unpairedHeads: all.length - stops.length,
  arrows: {
    taggedWays: tagged.length,
    taggedDirections: tagged.reduce((n, t) => n + turnKeys(t).length, 0),
    matchedStops: turns.length,
    acceptedStops: arrowSources.length,
    symbols: arrows.length,
    rejectedStops: reject.arrows,
    byMask: Object.fromEntries(Object.entries(Object.groupBy(arrows, (a) => a[5])).map(([k, v]) => [k, v.length])),
    sources: arrowSources,
  },
  boxes: { candidates: stops.length, illustrative: boxes.length, rejectedStops: reject.boxes },
  notes: [
    '方向位元依序為 1 左、2 直、4 右，可複合。每筆方向對應 OSM 車道順序，寬 1.9m，長 5m。',
    '箭頭只採 OSM 同向 turn:lanes、車道數吻合且有號誌及停止線的進口。未核實現地劃設或交通限制。',
    '機車框為遊戲示意。須有 OSM 號誌、停止線、機慢車道白實線及可用寬度。未增設道路、車道、停止線或 AI 規則。',
    '格界核對以實際柏油切片投影對比完整符號，面積差需小於 0.01 平方公尺與完整面積的千分之一。',
    '淘汰以進口計，依第一項未通過的原因分類。矩形避讓現有漆線、行穿線、分隔島及其他候選。',
  ],
};
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'approach-marks.json'), json);
writeFileSync(join(out, 'approaches.json'), JSON.stringify(summary, null, 2) + '\n');
console.log(JSON.stringify({ ...summary, arrows: { ...summary.arrows, sources: undefined } }, null, 2));
