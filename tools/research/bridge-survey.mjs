// node --import tsx tools/research/bridge-survey.mjs <輸出目錄> [圖資目錄] [原始 OSM JSON]
// 直接切割啟用中的橋面和碰撞網格。座標、淨高以公尺計，方位角自正北順時針，縱坡及橫坡為百分比。
// 結果僅描述遊戲幾何。保留未開放的匝道清單，不將它們當作完成行駛的橋段。
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { terrainSurface } from '../../src/world/gen/terrain.ts';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import Flatbush from 'flatbush';
import { decodeWorld, buildChunk } from '../../src/world/chunks.ts';
import { GridElevationSampler } from '../../src/world/surface.ts';
import { playableRoads } from '../../src/map/elevated.ts';
import { PALETTE } from '../../src/config/palette.ts';
import { ELEVATED_ROAD_CFG as cfg } from '../../src/world/gen/elevated-road.ts';
import { TRAFFIC } from '../../src/config/traffic.ts';
import { Traffic } from '../../src/traffic/traffic.ts';
import { pierFeet } from '../../src/world/gen/viaduct.ts';
import { VIADUCT } from '../../src/config/viaduct.ts';
import { RoadIndex } from '../../src/map/road-index.ts';
const read = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const [out, root = 'public/map/range-a', source] = process.argv.slice(2);
assert(out);
fs.mkdirSync(out, { recursive: true });
const file = (key) => join(root, key + '.json');
const raw = read(file('elevation')),
  dtm = new GridElevationSampler({ ...raw, heights: raw.heights.map((v) => v / (raw.quant ?? 1)) });
const idx = read(file('index')),
  w = decodeWorld(idx, dtm),
  roads = new RoadIndex(w.roads),
  traffic = new Traffic(w.roads);
const osm = source
  ? new Map(
      read(source)
        .elements.filter((e) => e.type === 'way' && e.tags?.highway)
        .map((e) => [e.id, e.tags]),
    )
  : new Map();
const y = (x, z) => dtm.sampleY(x, z);
const fmt = (v, n = 3) => (typeof v === 'number' ? +v.toFixed(n) : v);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mid = (a, b, t = 0.5) => a.map((v, k) => v + (b[k] - v) * t);
const heading = (a, b) => fmt(((Math.atan2(b[0] - a[0], a[1] - b[1]) * 180) / Math.PI + 360) % 360, 2);
const num = (a) => a.reduce((n, v) => n + v, 0);
const unique = (a) => [...new Set(a)];
const groups = (a, fn) => Object.groupBy(a, fn);
const stats = (arr) => {
  const a = arr.filter(Number.isFinite).sort((x, y) => x - y);
  return [a.length, ...[0, 0.5, 0.95, 1].map((q) => fmt(a[Math.round(q * (a.length - 1))]))];
};
function csv(file, rows) {
  if (!rows.length) {
    fs.writeFileSync(join(out, 'bridge-' + file + '.csv'), '');
    return;
  }
  const keys = unique(rows.flatMap((row) => Object.keys(row)));
  const escape = (v) => '"' + String(fmt(v) ?? '').replaceAll('"', '""') + '"';
  fs.writeFileSync(
    join(out, 'bridge-' + file + '.csv'),
    '\ufeff' + keys.join(',') + '\n' + rows.map((row) => keys.map((k) => escape(row[k])).join(',')).join('\n') + '\n',
  );
}
const summary = {
  indexSha256: createHash('sha256')
    .update(fs.readFileSync(file('index')))
    .digest('hex'),
};
function log(k, v) {
  summary[k] = v;
  console.log(k, JSON.stringify(v));
}
const rgb = (h) => parseInt(h.slice(1), 16);
const color = (m, i) => m.color[i * 3] * 65536 + m.color[i * 3 + 1] * 256 + m.color[i * 3 + 2];
const pt = (m, i) => [m.position[i * 3], m.position[i * 3 + 2], m.position[i * 3 + 1]];
const vrt = (m, i) => pt(m, m.index[i]);
const line = (arr) => Array.from({ length: arr.length / 2 }, (_, i) => [arr[2 * i], arr[2 * i + 1]]);
const length = (p) => num(p.slice(1).map((b, i) => dist(p[i], b)));
const osmBridge = (o) => !!o?.bridge && o.bridge !== 'no';
const elevated = (r) => r.elev?.some((v) => v > 0.05);
const nameGate = (r) => !!r.name?.includes('橋') && !r.name?.includes('陸橋');
const active = w.roads.filter(elevated),
  available = new Set(playableRoads(idx.roads)),
  inactive = idx.roads.filter((r) => !available.has(r));
const inactiveList = inactive.map((r) => ({
  osmId: r.osmId,
  highway: r.highway,
  name: r.name,
  fromX: r.pts[0] / 10,
  fromZ: r.pts[1] / 10,
  length: length(line(r.pts)) / 10,
  maxRelativeY: Math.max(...(r.elev ?? [0])) / 10,
}));
log(
  'inactive',
  Object.entries(groups(inactiveList, (r) => r.highway)).map(([k, v]) => [
    k,
    v.length,
    fmt(num(v.map((r) => r.length))),
    v.filter((r) => r.maxRelativeY === 0).length,
  ]),
);
csv('inactive', inactiveList);
const activeById = new Map(active.map((r) => [r.osmId, r]));
const roadWays = w.roads.map((r, i) => ({ r, i, length: length(line(r.points)) }));
const baseInfo = roadWays
  .filter(({ r }) => elevated(r))
  .map(({ r, i, length }) => {
    const pts = line(r.points),
      j = Math.floor((pts.length - 1) / 2);
    return {
      i,
      osmId: r.osmId,
      name: r.name,
      highway: r.highway,
      oneway: r.oneway,
      length,
      sourceLanes: osm.get(r.osmId)?.lanes,
      sourceBridge: osm.get(r.osmId)?.bridge,
      rawWidth: r.width,
      rawLanes: r.lanes,
      x: pts[j][0],
      z: pts[j][1],
      heading: heading(pts[j], pts[j + 1]),
      minYRel: Math.min(...r.elev),
      maxYRel: Math.max(...r.elev),
    };
  });
const atPoint = (p, arr) => {
  const [a, b, c] = arr;
  const u = b[0] - a[0],
    v = b[1] - a[1],
    q = c[0] - a[0],
    r = c[1] - a[1],
    d = u * r - v * q;
  if (Math.abs(d) < 1e-10) return null;
  const dx = p[0] - a[0],
    dz = p[1] - a[1],
    s = (dx * r - dz * q) / d,
    t = (u * dz - v * dx) / d;
  if (s < -1e-6 || t < -1e-6 || s + t > 1.000001) return null;
  return a[2] + s * (b[2] - a[2]) + t * (c[2] - a[2]);
};
class TriIndex {
  data = [];
  grid;
  add(m, i, kind) {
    const pts = [vrt(m, i), vrt(m, i + 1), vrt(m, i + 2)];
    this.data.push({ pts, kind });
  }
  build() {
    this.grid = new Flatbush(this.data.length);
    for (const { pts } of this.data) {
      const xs = pts.map((p) => p[0]),
        zs = pts.map((p) => p[1]);
      this.grid.add(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs));
    }
    this.grid.finish();
  }
  hits(p) {
    const out = [];
    for (const i of this.grid.search(p[0], p[1], p[0], p[1])) {
      const { pts, kind } = this.data[i];
      const h = atPoint(p, pts);
      if (h !== null) out.push({ h, kind });
    }
    return out;
  }
}
const surf = new TriIndex(),
  shell = new TriIndex(),
  rail = new TriIndex(),
  mrt = new TriIndex();
const pieces = [],
  segments = [],
  marks = [],
  piers = [],
  riverRails = [],
  namedSegments = [],
  metroSpans = [];
const roadRGB = rgb(PALETTE.road),
  whiteRGB = rgb(PALETTE.markWhite),
  yellowRGB = rgb(PALETTE.markYellow);
const colors = Object.fromEntries(Object.entries(cfg.colors).map(([k, v]) => [rgb(v), k]));
const mrtCols = Object.fromEntries(Object.entries(VIADUCT.colors).map(([k, v]) => [rgb(v), k]));
const dividerFaces = [];
let nChunks = 0,
  nElev = 0,
  nRiver = 0,
  nMrt = 0,
  trDeck = 0,
  trMark = 0,
  trBarrier = 0,
  trMrt = 0;
for (const c of w.chunks.values()) {
  const elev = c.roads.filter(elevated),
    named = c.roads.filter(nameGate),
    v = c.furniture.viaduct;
  if (!(elev.length || named.length || v)) continue;
  nChunks++;
  if (elev.length) nElev++;
  if (named.length) nRiver++;
  if (v) nMrt++;
  const mesh = buildChunk(c, true, dtm, [], idx.meta.bounds),
    deck = mesh.roadDeck,
    b = mesh.roadBarrier;
  const trim = mesh.roofProps;
  // 分流端面由 5 條交替色帶組成，頂點 0、1、2、3 沿梯形排列。只在裝飾層取樣。
  for (let i = 0; i + 20 <= trim.color.length / 3; i++) {
    if (color(trim, i) !== 0xffc020) continue;
    if (![0, 1, 2, 3, 4].every((k) => color(trim, i + 4 * k) === (k % 2 ? 0x202326 : 0xffc020))) continue;
    const [x, z, h] = mid(pt(trim, i), pt(trim, i + 18));
    dividerFaces.push({ x, z, h, nx: trim.normal[3 * i], nz: trim.normal[3 * i + 2], chunk: c.key });
    i += 19;
  }
  if (mesh.roadDeckCollision?.length) for (const k of mesh.roadDeckCollision) assert.equal(color(deck, k), roadRGB);

  for (let j = 0; j < deck.index.length; j += 3) {
    const col = color(deck, deck.index[j]);
    if (col === roadRGB) {
      trDeck++;
      surf.add(deck, j, 'road');
    } else {
      trMark++;
      assert(col === whiteRGB || col === yellowRGB);
    }
  }
  trBarrier += b.index.length / 3;
  for (let j = 0; j < b.index.length; j += 3) {
    const col = colors[color(b, b.index[j])];
    if (col === 'medianDeck') surf.add(b, j, 'median');
    if (['slabBottom', 'slabWeb', 'pier'].includes(col)) shell.add(b, j, col);
    if (col === 'barrierTop') rail.add(b, j, col);
  }
  for (let i = 0; i < b.position.length / 3; ) {
    const col = color(b, i);
    if (col === rgb(cfg.colors.pier)) {
      const a = pt(b, i),
        d = pt(b, i + 4),
        p = mid(a, d);
      piers.push({
        x: p[0],
        z: p[1],
        y: p[2],
        heading: heading(mid(d, pt(b, i + 5)), mid(a, pt(b, i + 1))),
        key: c.key,
      });
      i += 44;
    } else if (col === rgb('#D8DCE0')) {
      const a = mid(pt(b, i), pt(b, i + 1)),
        d = mid(pt(b, i + 4), pt(b, i + 5));
      riverRails.push({ p: mid(a, d), a, d, key: c.key, len: dist(a, d) });
      i += 24;
    } else i++;
  }
  for (const r of named)
    for (let i = 1; i < r.pts.length; i++) namedSegments.push({ r, a: r.pts[i - 1], b: r.pts[i], key: c.key });
  if (mesh.mrtOverhead) {
    const mm = mesh.mrtOverhead;
    trMrt += mm.index.length / 3;
    for (let j = 0; j < mm.index.length; j += 3) {
      const col = mrtCols[color(mm, mm.index[j])];
      if (['deck', 'hull', 'bridgeWall'].includes(col)) mrt.add(mm, j, col);
    }
    for (const [a, d] of v.spans) metroSpans.push({ a, b: d, key: c.key });
  }
  // addElevatedRoads writes piece-local asphalt quads, optional twelve-triangle endpoint discs, then strip quads.
  let j = 0;
  for (const r of elev) {
    const parts = [];
    const pts = [r.pts[0]],
      ys = [r.elev[0]];
    for (let k = 1; k < r.pts.length; k++)
      if (dist(pts.at(-1), r.pts[k]) >= 0.001) {
        pts.push(r.pts[k]);
        ys.push(r.elev[k]);
      }
    const info = baseInfo.find((t) => t.osmId === r.osmId);
    assert(info);
    const lanes = r.lanes ?? (r.width >= 13.5 ? 4 : r.width >= 9 ? 3 : r.width >= 6.5 ? 2 : 1);
    Object.assign(info, { meshWidth: r.width, meshLanes: lanes });
    for (let k = 1; k < pts.length; k++) {
      assert.equal(color(deck, deck.index[j]), roadRGB);
      const first = deck.index[j],
        q = [0, 1, 2, 3].map((i) => pt(deck, first + i));
      j += 6;
      while (j + 6 < deck.index.length && deck.index[j] === deck.index[j + 6]) j += 36;
      const a = pts[k - 1],
        d = pts[k],
        l = dist(a, d),
        dx = (d[0] - a[0]) / l,
        dz = (d[1] - a[1]) / l;
      const width = (p, u) => (p[0] - u[0]) * dz - (p[1] - u[1]) * dx;
      const sw = width(q[0], q[1]),
        ew = width(q[3], q[2]);
      assert(Math.abs(sw - r.width) < 4);
      const e0 = ys[k - 1],
        e1 = ys[k],
        m = mid(a, d),
        start = mid(q[0], q[1]),
        end = mid(q[3], q[2]);
      const t = {
        id: r.osmId,
        name: info.name,
        road: r.highway,
        key: c.key,
        a,
        b: d,
        e0,
        e1,
        q,
        l,
        dx,
        dz,
        sw,
        ew,
        heading: heading(a, d),
        x: m[0],
        z: m[1],
        width: r.width,
        lanes,
        gradeRel: (100 * (e1 - e0)) / l,
        grade: (100 * (end[2] - start[2])) / l,
        cross: (100 * (q[0][2] + q[3][2] - (q[1][2] + q[2][2]))) / (sw + ew),
      };
      parts.push(t);
      segments.push(t);
    }
    if (parts.length) pieces.push({ first: parts[0], last: parts.at(-1), info, key: c.key });
    while (j < deck.index.length && color(deck, deck.index[j]) !== roadRGB) {
      const i = deck.index[j],
        p = mid(mid(pt(deck, i), pt(deck, i + 1)), mid(pt(deck, i + 2), pt(deck, i + 3)));
      marks.push({
        id: r.osmId,
        name: info.name,
        kind: color(deck, i) === whiteRGB ? 'white' : 'yellow',
        p,
        width: dist(pt(deck, i), pt(deck, i + 1)),
        len: dist(pt(deck, i), pt(deck, i + 3)),
      });
      j += 6;
    }
  }
  assert.equal(j, deck.index.length);
}
for (const ix of [surf, shell, rail, mrt]) ix.build();
csv('dividers', dividerFaces);
log('geometry', {
  dividerFaces: dividerFaces.length,
  nChunks,
  nElev,
  nRiver,
  nMrt,
  activeWays: active.length,
  activeIds: activeById.size,
  parts: pieces.length,
  segments: segments.length,
  generatedMetres: fmt(num(segments.map((s) => s.l))),
  piers: piers.length,
  riverRails: riverRails.length,
  trDeck,
  trMark,
  trBarrier,
  trMrt,
  metroSpans: metroSpans.length,
  mrtPiers: idx.viaduct.piers.length / 3,
  stations: idx.viaduct.stations.length,
});
for (const info of baseInfo) {
  const seg = segments.filter((s) => s.id === info.osmId);
  if (!seg.length) continue;
  const offsets = unique(Array.from({ length: 16 }, (_, k) => fmt(traffic.laneOf(info.i, (k + 0.5) / 16), 4)));
  const nominal =
    (info.meshWidth -
      (info.highway === 'motorway' ? 2.75 : info.highway === 'trunk' && info.meshWidth >= 11 ? 1.6 : 0.8)) /
    info.meshLanes;
  Object.assign(info, {
    actualMinDeckWidth: Math.min(...seg.map((s) => Math.min(s.sw, s.ew))),
    actualMaxDeckWidth: Math.max(...seg.map((s) => Math.max(s.sw, s.ew))),
    nominalLane: nominal,
    npcLanes: offsets.length,
    npcOffsets: offsets.join(' / '),
    peakGradeDTM: Math.max(...seg.filter((s) => s.l >= 1).map((s) => Math.abs(s.grade))),
    peakGradeRel: Math.max(...seg.filter((s) => s.l >= 1).map((s) => Math.abs(s.gradeRel))),
  });
}

// 低於 1.5 m 的引道每半米取五條橫向樣線，量實體地形高過橋板的距離。
const cache = new Map();
const surfaceY = (x, z) => {
  const key = Math.floor(x / idx.meta.chunkSize) + ',' + Math.floor(z / idx.meta.chunkSize);
  if (!cache.has(key)) {
    const chunk = w.chunks.get(key);
    if (!chunk) return y(x, z);
    cache.set(key, terrainSurface(chunk.rect, dtm));
  }
  return cache.get(key).sampleY(x, z);
};
const heels = [];
const paths = segments.filter((s) => Math.min(s.e0, s.e1) < 1.5);
for (let s of paths) {
  const count = Math.ceil(s.l / 0.5);
  for (let i = 0; i < count; i++) {
    const k = (i + 0.5) / count;
    for (let t of [0.1, 0.25, 0.5, 0.75, 0.9]) {
      const q = mid(mid(s.q[0], s.q[1], t), mid(s.q[3], s.q[2], t), k);
      const y1 = surfaceY(q[0], q[1]),
        g = s.e0 + (s.e1 - s.e0) * k;
      heels.push({ id: s.id, name: s.name, x: q[0], z: q[1], grade: s.grade, at: t, rel: g, sink: y1 - q[2] });
    }
  }
}

log('groundContact', {
  samples: heels.length,
  over5cm: heels.filter((t) => t.sink > 0.05).length,
  over20cm: heels.filter((t) => t.sink > 0.2).length,
  worst: heels.sort((a, b) => b.sink - a.sink).slice(0, 3),
});
csv(
  'contact',
  heels.filter((t) => t.sink > 0.05),
);

for (const [name, rows] of Object.entries(groups(baseInfo, (t) => t.name))) {
  const segs = segments.filter((s) => s.name === name && s.l >= 1);
  log(name, {
    ways: rows.length,
    metres: fmt(num(rows.map((r) => r.length))),
    widthMismatch: rows.filter((t) => t.rawWidth !== t.meshWidth).length,
    laneMismatch: rows.filter((t) => t.meshLanes !== t.npcLanes).length,
    peakGradeDTM: stats(segs.map((s) => Math.abs(s.grade))),
    peakGradeRel: stats(segs.map((s) => Math.abs(s.gradeRel))),
    cross: stats(segs.map((s) => Math.abs(s.cross))),
    minWidths: stats(segs.map((s) => Math.min(s.sw, s.ew))),
    top: segs
      .sort((a, b) => Math.abs(b.grade) - Math.abs(a.grade))
      .slice(0, 1)
      .map((s) => [s.id, s.x, s.z, s.heading, s.grade, s.gradeRel]),
  });
}
// Geometry at the centre of each generated marking quad vs actual local deck, not the terrain sampler.
const lineMetrics = marks.map((m) => {
  const hits = surf
    .hits(m.p)
    .filter((t) => t.kind === 'road' && Math.abs(t.h - m.p[2]) < 1)
    .map((t) => t.h);
  const dh = hits.length ? m.p[2] - Math.max(...hits) : null;

  const hit = roads.near(...m.p.slice(0, 2), 16).find((t) => t.way.osmId === m.id);
  const lateral = hit ? (m.p[0] - hit.x) * -hit.dirZ + (m.p[1] - hit.z) * hit.dirX : null;
  return {
    osmId: m.id,
    name: m.name,
    kind: m.kind,
    x: m.p[0],
    z: m.p[1],
    y: m.p[2],
    heading: hit ? heading([0, 0], [hit.dirX, hit.dirZ]) : null,
    width: m.width,
    len: m.len,
    dh,
    lateral,
  };
});
const badPaint = lineMetrics.filter((m) => m.dh === null || Math.abs(m.dh - 0.035) > 0.01);
log('paint', {
  sample: lineMetrics.length,
  missing: lineMetrics.filter((m) => m.dh === null).length,
  below: lineMetrics.filter((m) => m.dh !== null && m.dh < 0).length,
  above10: lineMetrics.filter((m) => m.dh > 0.1).length,
  stats: stats(lineMetrics.map((m) => m.dh)),
  worst: badPaint.sort((a, b) => a.dh - b.dh).slice(0, 2),
  high: badPaint.slice(-2),
});
csv('paint', badPaint);
const laneExamples = [];
for (const r of baseInfo) {
  const mm = lineMetrics.filter(
    (m) =>
      m.osmId === r.osmId &&
      m.kind === 'white' &&
      Math.abs(m.lateral) < r.meshWidth / 2 - 0.65 &&
      m.len > 1 &&
      m.width < 0.17,
  );
  const offsets = r.npcOffsets.split(' / ').map(Number);
  const delta = mm.map((m) => {
    const way = w.roads[r.i],
      p = way.points;
    let from = 0,
      s = 0,
      dist = Infinity;
    for (let k = 0; k + 3 < p.length; k += 2) {
      const dx = p[k + 2] - p[k],
        dz = p[k + 3] - p[k + 1],
        len = Math.hypot(dx, dz);
      if (!len) continue;
      const h = Math.min(len, Math.max(0, ((m.x - p[k]) * dx + (m.z - p[k + 1]) * dz) / len));
      const d = Math.hypot(m.x - p[k] - (h * dx) / len, m.z - p[k + 1] - (h * dz) / len);
      if (d < dist) {
        from = k / 2;
        s = h;
        dist = d;
      }
    }
    const targets = offsets.map((lane) => traffic.target({ way: r.i, from, dir: 1, s, lane }));
    return { ...m, err: Math.min(...targets.map((p) => Math.hypot(p.x - m.x, p.z - m.z))) };
  });
  const sameLane = delta.filter((m) => m.err < 0.9);
  laneExamples.push({
    ...r,
    whiteTest: delta.length,
    carConflict: sameLane.length,
    carMetres: num(sameLane.map((m) => m.len)),
    busConflict: delta.filter((m) => m.err < 1.25).length,
  });
}
const conflict = laneExamples.filter((r) => r.carConflict > 0);
log('npcConflicts', {
  ways: conflict.length,
  summary: Object.entries(groups(laneExamples, (t) => t.name)).map(([k, row]) => [
    k,
    fmt(num(row.filter((t) => t.npcLanes !== t.meshLanes).map((t) => t.length))),
    num(row.map((t) => t.whiteTest)),
    num(row.map((t) => t.carConflict)),
    fmt(num(row.map((t) => t.carMetres))),
    num(row.map((t) => t.busConflict)),
  ]),
});
csv('ways', laneExamples);
const gradeRows = segments
  .filter((s) => s.l >= 1)
  .map((s) => ({
    osmId: s.id,
    name: s.name,
    x: s.x,
    z: s.z,
    heading: s.heading,
    length: s.l,
    e0: s.e0,
    e1: s.e1,
    width: mid([s.sw], [s.ew])[0],
    grade: s.grade,
    gradeRel: s.gradeRel,
    cross: s.cross,
  }));
const steep = gradeRows.filter((t) => Math.abs(t.cross) > 5 || Math.abs(t.grade) > 7);
log('cross', {
  steep: steep.length,
  over5: steep.filter((s) => Math.abs(s.cross) > 5).length,
  over7: steep.filter((s) => Math.abs(s.grade) > 7).length,
  worst: steep.sort((a, b) => Math.abs(b.cross) - Math.abs(a.cross)).slice(0, 3),
});
csv('slopes', steep);
// Piece boundaries: match connected same-name, same-direction segments that meet at the same XZ within 1 cm.
const joins = [];
for (const { last: a } of pieces) {
  const next = pieces
    .map((p) => p.first)
    .filter((s) => s.name === a.name && dist(s.a, a.b) < 0.01 && s.dx * a.dx + s.dz * a.dz > 0.8);
  if (next.length !== 1) continue;
  const b = next[0],
    left = dist(a.q[3], b.q[0]),
    right = dist(a.q[2], b.q[1]);
  joins.push({
    name: a.name,
    prev: a.id,
    next: b.id,
    x: a.b[0],
    z: a.b[1],
    heading: a.heading,
    fromWidth: a.ew,
    toWidth: b.sw,
    left,
    right,
    dyRel: Math.abs(a.e1 - b.e0),
    dyEdge: Math.max(Math.abs(a.q[3][2] - b.q[0][2]), Math.abs(a.q[2][2] - b.q[1][2])),
  });
}
log('joins', {
  matched: joins.length,
  offset: stats(joins.map((j) => Math.max(j.left, j.right))),
  vertical: stats(joins.map((j) => j.dyEdge)),
  over10cm: joins.filter((j) => Math.max(j.left, j.right, j.dyEdge) > 0.1).length,
  worst: joins.sort((a, b) => Math.max(b.left, b.right) - Math.max(a.left, a.right)).slice(0, 3),
});
csv('joins', joins);
const isMain = (s) => ['trunk', 'motorway'].includes(s.road),
  main = segments.filter(isMain);
const bundle = main.map((t) => [t.a, t.b]);
function segLookup(lines) {
  const f = new Flatbush(lines.length);
  for (const [a, b] of lines)
    f.add(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]));
  f.finish();
  return (x, z, d) => f.search(x - d, z - d, x + d, z + d);
}
const nearMain = segLookup(bundle);
function opposite(s) {
  let best;
  for (const index of nearMain(s.x, s.z, 28)) {
    const t = main[index];
    if (s.road !== t.road || s.dx * t.dx + s.dz * t.dz > -0.9) continue;
    const dx = t.a[0] - s.x,
      dz = t.a[1] - s.z,
      along = -(dx * s.dx + dz * s.dz) / (s.dx * t.dx + s.dz * t.dz);
    if (along < 0 || along > t.l) continue;
    const lat = (dx + t.dx * along) * s.dz - (dz + t.dz * along) * s.dx;
    if (lat <= 1 || lat > 28 || lat >= best?.lat) continue;
    const e = t.e0 + ((t.e1 - t.e0) * along) / t.l;
    if (Math.abs((s.e0 + s.e1) * 0.5 - e) > 0.35) continue;
    best = { t, lat, e };
  }
  return best;
}
const medians = [];

for (const s of main) {
  if (s.l < 1 || Math.min(s.e0, s.e1) < 1) continue;
  const o = opposite(s);
  if (!o) continue;
  const gap = o.lat - (s.width + o.t.width) / 2;
  const count = Math.ceil(o.lat / 0.1);
  let open = 0,
    railCount = 0,
    inRail = false,
    missing = 0,
    run = 0;
  const avg = (s.e0 + s.e1) * 0.5;
  for (let i = 0; i <= count; i++) {
    const u = i / count,
      off = o.lat * u;
    const p = [s.x + s.dz * off, s.z - s.dx * off];
    const h = y(p[0], p[1]) + avg + (o.e - avg) * u;
    const onRail = rail.hits(p).some((v) => v.h > h + 0.4 && v.h < h + 1.7);
    if (!inRail && onRail) railCount++;
    inRail = onRail;
    const hasSurface = surf.hits(p).some((v) => Math.abs(v.h - h) < 0.65);
    if (!hasSurface) {
      open++;
      run++;
      missing = Math.max(run, missing);
    } else run = 0;
  }
  medians.push({
    name: s.name,
    osmId: s.id,
    x: s.x,
    z: s.z,
    heading: s.heading,
    length: s.l,
    other: o.t.id,
    sep: o.lat,
    nominalGap: gap,
    gapWidth: (missing * o.lat) / count,
    railCount,
  });
}
for (const [name, m] of Object.entries(groups(medians, (t) => t.name))) {
  const tight = m.filter((t) => t.nominalGap <= 5.5 && t.nominalGap >= -3.5);
  const open = tight.filter((t) => t.gapWidth > 0.2),
    noRail = tight.filter((t) => t.railCount === 0),
    dual = tight.filter((t) => t.railCount > 1);
  log('median-' + name, {
    n: m.length,
    tight: tight.length,
    gap: stats(m.map((t) => t.nominalGap)),
    open: open.length,
    noRail: noRail.length,
    dual: dual.length,
    longest: open.sort((a, b) => b.gapWidth - a.gapWidth).slice(0, 1),
    nr: noRail.slice(0, 1),
  });
}
csv(
  'median',
  medians.filter((t) => t.nominalGap <= 5.5 && t.nominalGap >= -3.5 && (t.gapWidth > 0.2 || t.railCount !== 1)),
);
// High-level crossings. Intersections of active centre lines with angle >25°.
// A single road crossing several carriageways counts separately. Avoid same-level joins.
const ss = [];
for (const r of w.roads)
  for (let i = 0; i + 3 < r.points.length; i += 2) {
    const a = r.points.slice(i, i + 2),
      b = r.points.slice(i + 2, i + 4),
      len = dist(a, b);
    if (len < 0.001) continue;
    ss.push({
      a,
      b,
      r,
      e0: r.elev?.[i / 2] ?? 0,
      e1: r.elev?.[i / 2 + 1] ?? 0,
      dx: (b[0] - a[0]) / len,
      dz: (b[1] - a[1]) / len,
      len,
    });
  }
const nearby = segLookup(ss.map((s) => [s.a, s.b]));
const crossings = [],
  crossKeys = new Set();
for (const s of segments) {
  if (Math.max(s.e0, s.e1) < 0.35) continue;
  for (const index of nearby(s.x, s.z, 8)) {
    const t = ss[index];
    if (t.r.osmId === s.id) continue;
    const A = s.dx * t.dz - s.dz * t.dx;
    if (Math.abs(A) < Math.sin((25 * Math.PI) / 180)) continue;
    const u = t.a[0] - s.a[0],
      v = t.a[1] - s.a[1],
      along = (u * t.dz - v * t.dx) / A,
      other = (u * s.dz - v * s.dx) / A;
    if (along < -0.001 || along > s.l + 0.001 || other < -0.001 || other > t.len + 0.001) continue;
    const p = mid(s.a, s.b, along / s.l),
      top = s.e0 + ((s.e1 - s.e0) * along) / s.l,
      bt = t.e0 + ((t.e1 - t.e0) * other) / t.len;
    if (top - bt < 0.35) continue;
    const key = [s.id, t.r.osmId, fmt(p[0], 1), fmt(p[1], 1)].join(',');
    if (crossKeys.has(key)) continue;
    crossKeys.add(key);
    const y0 = y(...p),
      lower =
        bt > 0.1
          ? surf
              .hits(p)
              .filter((h) => h.kind === 'road' && Math.abs(h.h - bt - y0) < 0.65)
              .map((h) => h.h)
          : [];
    const base = lower.length ? Math.max(...lower) : y0 + bt;
    const underside = shell
      .hits(p)
      .map((h) => h.h)
      .filter((h) => h > base + 0.15)
      .sort((a, b) => a - b);
    const delta = underside.length ? underside[0] - base : null;
    crossings.push({
      name: s.name,
      osmId: s.id,
      lowerName: t.r.name,
      lowerOsmId: t.r.osmId,
      x: p[0],
      z: p[1],
      heading: s.heading,
      lowerHeading: heading(t.a, t.b),
      upperRel: top,
      lowerRel: bt,
      clearance: delta,
      lowerBase: lower.length ? 'deck' : 'DTM',
    });
  }
}
log('crossingClearance', {
  n: crossings.length,
  missing: crossings.filter((t) => t.clearance === null).length,
  summary: stats(crossings.map((t) => t.clearance)),
  underBus: crossings.filter((t) => t.clearance !== null && t.clearance < 3.25).length,
  examples: crossings.sort((a, b) => (a.clearance ?? 999) - (b.clearance ?? 999)).slice(0, 3),
});
csv('crossings', crossings);
// Inspect actual gaps between ramp and main. A missing strip beyond a supported edge does not count as an exposed opening if either barrier is continuous.
// 逐站量兩塊實際瀝青面的高程，縱向間隔最多 0.5 m，橫向最多 2.5 cm。
// 一併保留只用腳下地形推估的對照組，以辨別斜地及雙向橋共用高度軸時的量測差異。
const ramps = [];
for (const row of segments.filter((t) => t.road.endsWith('_link') && t.l >= 0.1 && Math.max(t.e0, t.e1) >= 4)) {
  const count = Math.ceil(row.l / 0.5);
  for (let step = 0; step <= count; step++) {
    const frac = (step + 0.5) / (count + 1),
      [x, z] = mid(row.a, row.b, frac),
      s = { ...row, x, z };
    let best;
    for (const index of nearMain(s.x, s.z, 24)) {
      const t = main[index];
      if (t.road !== 'trunk' || s.dx * t.dx + s.dz * t.dz < 0.85) continue;
      const dx = t.a[0] - s.x,
        dz = t.a[1] - s.z,
        v = -(dx * s.dx + dz * s.dz) / (s.dx * t.dx + s.dz * t.dz);
      if (v < 0 || v > t.l) continue;
      const lat = (dx + t.dx * v) * s.dz - (dz + t.dz * v) * s.dx;
      if (lat <= 0 || lat > 20 || lat >= best?.lat) continue;
      best = { t, lat, e: t.e0 + ((t.e1 - t.e0) * v) / t.l };
    }
    if (!best) continue;
    const n = Math.ceil(best.lat / 0.025),
      e0 = s.e0 + (s.e1 - s.e0) * frac;
    // 地形在分隔帶兩邊未必等高。以實際瀝青網格斷面對照，不將 DTM 橫坡當作缺板。
    // 同時計算舊版按腳下 DTM 加相對高程的結果，供歷史報告比對。
    const centerAt = (r, u) => mid(mid(r.q[0], r.q[1]), mid(r.q[2], r.q[3]), u)[2];
    const sx = s.x + s.dz * best.lat,
      sz = s.z - s.dx * best.lat;
    const v = ((sx - best.t.a[0]) * best.t.dx + (sz - best.t.a[1]) * best.t.dz) / best.t.l;
    const ya = centerAt(s, frac),
      yb = centerAt(best.t, v);
    let max = 0,
      oldMax = 0,
      oldRun = 0,
      oldRails = 0,
      jump = 0,
      prevY = ya,
      run = 0,
      railCount = 0,
      inRail = false;
    for (let j = 0; j <= n; j++) {
      const u = j / n,
        p = [s.x + s.dz * best.lat * u, s.z - s.dx * best.lat * u],
        h = y(...p),
        legacyLow = h + Math.min(e0, best.e),
        legacyHigh = h + Math.max(e0, best.e),
        lo = Math.min(ya, yb),
        hi = Math.max(ya, yb);
      const faces = surf.hits(p),
        walls = rail.hits(p);
      oldRun = faces.some((t) => t.h > legacyLow - 0.5 && t.h < legacyHigh + 0.5) ? 0 : oldRun + 1;
      oldMax = Math.max(oldMax, oldRun);
      if (walls.some((t) => t.h > legacyLow + 0.3 && t.h < legacyHigh + 1.7)) oldRails++;
      const heights = faces.filter((t) => t.h > lo - 0.5 && t.h < hi + 0.5).map((t) => t.h);
      const yes = heights.length > 0;
      if (yes) {
        // 取最上層板面。連續橫移時不得由無護欄的上層板跌落下層板。
        const top = Math.max(...heights);
        jump = Math.max(jump, Math.abs(top - prevY));
        prevY = top;
      }
      if (!yes) {
        run++;
        max = Math.max(run, max);
      } else run = 0;
      const r = walls.some((t) => t.h > lo + 0.3 && t.h < hi + 1.7);
      if (!inRail && r) railCount++;
      inRail = r;
    }
    ramps.push({
      osmId: s.id,
      x: s.x,
      z: s.z,
      heading: s.heading,
      length: s.l,
      other: best.t.id,
      sep: best.lat,
      deltaH: Math.abs(e0 - best.e),
      deckDelta: Math.abs(ya - yb),
      maxStep: Math.max(jump, Math.abs(yb - prevY)),
      terrainReferenceGap: oldRails ? 0 : (oldMax * best.lat) / n,
      nominalGap: best.lat - (s.width + best.t.width) / 2,
      railCount,
      gapWidth: (max * best.lat) / n,
    });
  }
}
const openRamps = ramps.filter((v) => !v.railCount);
log('ramps', {
  n: ramps.length,
  alongM: 0.5,
  acrossM: 0.025,
  open: openRamps.length,
  smallGap: openRamps.filter((v) => v.gapWidth > 0).length,
  terrainReferenceGap: ramps.filter((v) => v.terrainReferenceGap > 0.2).length,
  over10cm: openRamps.filter((v) => v.maxStep > 0.1).length,
  maxStep: Math.max(0, ...openRamps.map((v) => v.maxStep)),
  openGap: openRamps.filter((v) => v.gapWidth > 0.2).length,
  vertical: stats(openRamps.map((v) => v.deltaH)),
  widest: openRamps.sort((a, b) => b.gapWidth - a.gapWidth).slice(0, 2),
  highest: openRamps.sort((a, b) => b.deltaH - a.deltaH).slice(0, 2),
});
csv('ramp', ramps);
// Named bridge rail boxes. Search for generated concrete side rails at each expected midpoint.
const riverIndex = segLookup(riverRails.map((t) => [t.a, t.d]));
const railGaps = [];
const riverStats = roadWays
  .filter(({ r }) => !elevated(r) && (nameGate(r) || osmBridge(osm.get(r.osmId))))
  .map(({ r, length }) => {
    const parts = namedSegments.filter((t) => t.r.osmId === r.osmId && dist(t.a, t.b) >= 1);
    let expected = 0,
      found = 0;
    for (const t of parts) {
      const m = mid(t.a, t.b),
        d = dist(t.a, t.b),
        s = r.width / 2 + 0.25;
      for (const dir of r.oneway ? [-1] : [-1, 1]) {
        const p = [m[0] + ((t.b[1] - t.a[1]) / d) * s * dir, m[1] - ((t.b[0] - t.a[0]) / d) * s * dir];
        expected++;
        if (riverIndex(...p, 0.1).some((i) => dist(p, riverRails[i].p) < 0.02)) found++;
        else
          railGaps.push({
            name: r.name,
            osmId: r.osmId,
            key: t.key,
            x: p[0],
            z: p[1],
            heading: heading(t.a, t.b),
            side: dir === 1 ? 'left' : 'right',
            length: d,
          });
      }
    }
    const pts = line(r.points),
      j = Math.floor((pts.length - 1) / 2),
      p = mid(pts[j], pts[j + 1]);
    return {
      osmId: r.osmId,
      name: r.name,
      highway: r.highway,
      bridgeTag: osm.get(r.osmId)?.bridge,
      tagged: osmBridge(osm.get(r.osmId)),
      nameGate: nameGate(r),
      x: p[0],
      z: p[1],
      heading: heading(pts[j], pts[j + 1]),
      length,
      expected,
      found,
    };
  });
const named = riverStats.filter((t) => t.nameGate),
  tagged = riverStats.filter((t) => t.tagged);
log('riverBridge', {
  named: named.length,
  unique: unique(named.map((t) => t.name)).length,
  withRail: named.filter((t) => t.found > 0).length,
  incomplete: named.filter((t) => t.found < t.expected).length,
  missing: named
    .filter((t) => !t.found)
    .sort((a, b) => b.length - a.length)
    .slice(0, 3),
  tagged: tagged.length,
  noNameGate: tagged.filter((t) => !t.nameGate).length,
  taggedWithoutNameExamples: tagged
    .filter((t) => !t.nameGate)
    .sort((a, b) => b.length - a.length)
    .slice(0, 2),
});
csv('river', riverStats);
csv('river-gaps', railGaps);
// MRT spans and stations. Sample the visible bottom triangles and compare against underlying DTM.
const mrtRows = metroSpans.map((t) => {
  const p = mid(t.a, t.b),
    h = y(...p),
    hits = mrt.hits(p).map((z) => z.h - h);
  return {
    x: p[0],
    z: p[1],
    heading: heading(t.a, t.b),
    len: dist(t.a, t.b),
    bottom: hits.length ? Math.min(...hits) : null,
  };
});
const stations = idx.viaduct.stations.map((s) => {
  const a = s.a / 1000,
    d = [Math.cos(a), Math.sin(a)],
    corners = [];
  for (const i of [-50, 50])
    for (const j of [-14, 14]) corners.push(y(s.x + i * d[0] - j * d[1], s.z + i * d[1] + j * d[0]));
  const base = mrt
    .hits([s.x, s.z])
    .filter((t) => t.kind === 'hull')
    .map((t) => t.h - y(s.x, s.z));
  return {
    name: s.name,
    x: s.x,
    z: s.z,
    heading: heading([0, 0], d),
    bridgeLinks: s.b?.length ?? 0,
    cornerRange: Math.max(...corners) - Math.min(...corners),
    hullMin: base.length ? Math.min(...base) : null,
  };
});
const wayIndex = new Map(w.roads.map((r, i) => [r, i]));
const pierPoints = [...w.chunks.values()].flatMap(
    (c) =>
      c.furniture.viaduct?.piers.flatMap((v) => pierFeet(v).flatMap(([x, z]) => [x * 10, z * 10, v.a * 1000])) ?? [],
  ),
  metroPiers = [];
for (let i = 0; i < pierPoints.length; i += 3) {
  const x = pierPoints[i] / 10,
    z = pierPoints[i + 1] / 10,
    a = pierPoints[i + 2] / 1000;
  const d = [Math.cos(a), Math.sin(a)],
    hits = roads
      .near(x, z, 24)
      .filter((h) => h.y < 0.1)
      .map((h) => {
        const cos = Math.abs(h.dirX * d[0] + h.dirZ * d[1]),
          span = VIADUCT.pierHalf[1] * cos + VIADUCT.pierHalf[0] * Math.sqrt(Math.max(0, 1 - cos * cos));
        // 柱心向車道法向投影。僅估算柱旁平行直行的掃掠範圍，彎道和轉向另用實車驗證。
        const lateral = (z - h.z) * h.dirX - (x - h.x) * h.dirZ;
        const beside = cos >= VIADUCT.pierParallelCos && h.way.oneway && Math.abs(lateral) >= h.distance - 0.05;
        const lane = beside ? traffic.laneOf(wayIndex.get(h.way), lateral < 0 ? 0 : 0.9999) : null;
        const gap = beside ? Math.abs(lateral - lane) - span : null;
        return {
          name: h.way.name,
          osmId: h.way.osmId,
          carGap: beside ? gap - TRAFFIC.body[2] / 2 : null,
          busGap: beside && TRAFFIC.busRoads.includes(h.way.highway) ? gap - TRAFFIC.bus.size[2] / 2 : null,
          dist: h.distance,
          halfRoad: h.way.width / 2,
          margin: h.distance - h.way.width / 2 - span,
          cos,
        };
      })
      .sort((a, b) => a.margin - b.margin);
  const nearest = hits[0];
  metroPiers.push({ x, z, heading: heading([0, 0], d), ...nearest });
}
log('metro', {
  metres: fmt(num(mrtRows.map((t) => t.len))),
  clearance: stats(mrtRows.map((t) => t.bottom)),
  stations: stations.length,
  links: num(stations.map((t) => t.bridgeLinks)),
  stationTerrain: stations.sort((a, b) => b.cornerRange - a.cornerRange).slice(0, 2),
  carClearance: stats(metroPiers.map((t) => t.carGap)),
  busClearance: stats(metroPiers.map((t) => t.busGap)),
  feet: metroPiers.length,
  portalFrames: metroPiers.length - idx.viaduct.piers.length / 3,
  pierOverlaps: metroPiers.filter((t) => t.margin < 0).length,
  deepest: metroPiers.sort((a, b) => a.margin - b.margin).slice(0, 2),
});
csv('metro-stations', stations);
csv('metro-piers', metroPiers);

// Compare generated concrete shafts to other decks, including roads above ground. Match the post by its cap height instead of its nearest road name.
const pierResults = [];
for (const b of piers) {
  const p = [b.x, b.z],
    h = y(...p);
  const shells = shell
    .hits(p)
    .filter((t) => t.kind === 'pier')
    .map((t) => t.h - h)
    .sort((a, b) => a - b);
  if (!shells.length) continue;
  const top = shells[0],
    hits = roads.near(...p, 18);
  const owner = hits
    .filter((t) => t.y > 3 && t.distance < 0.2)
    .sort((a, b) => Math.abs(a.y - top - 2.02) - Math.abs(b.y - top - 2.02))[0];
  for (const t of hits) {
    if (owner?.way.osmId === t.way.osmId || t.y > top || t.y < 1) continue;
    const surface = surf.hits(p).some((q) => q.kind === 'road' && Math.abs(q.h - h - t.y) < 0.3);
    if (!surface) continue;
    const dir = (b.heading * Math.PI) / 180,
      cos = Math.abs(Math.sin(dir) * t.dirX - Math.cos(dir) * t.dirZ),
      extent = 0.75 * cos + Math.sqrt(Math.max(0, 1 - cos * cos));
    if (t.distance > t.way.width * 0.5 + extent) continue;
    pierResults.push({
      owner: owner?.way.name,
      sourceId: owner?.way.osmId,
      x: b.x,
      z: b.z,
      pierBottomY: b.y,
      pierTopY: h + top,
      otherName: t.way.name,
      other: t.way.osmId,
      heading: heading([0, 0], [t.dirX, t.dirZ]),
      centerlineDist: t.distance,
      baseY: h + t.y,
      pierAbove: top - t.y,
    });
  }
}
log('pierOnDeck', pierResults);
csv('pier-deck', pierResults);
fs.writeFileSync(join(out, 'bridge-summary.json'), JSON.stringify(summary, (k, v) => fmt(v, 5), 2) + '\n');
