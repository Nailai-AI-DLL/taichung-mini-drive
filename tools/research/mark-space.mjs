// node --import tsx tools/research/mark-space.mjs [輸出目錄] [--quick]
// Inputs are read only. Output names start with mark-. No network or browser required.
import { paintedLines } from '../../src/world/gen/painted-lines.ts';
import { yellowAxis } from '../../src/world/gen/yellow-curves.ts';
import { MeshBuilder } from '../../src/world/gen/mesh.ts';
import { addStreetDetails } from '../../src/world/gen/street-details.ts';
import { terrainSurface } from '../../src/world/gen/terrain.ts';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import Flatbush from 'flatbush';
import { RoadIndex } from '../../src/map/road-index.ts';
import { fetchWorld } from '../../src/map/load.ts';
import { clipPolyline } from '../../src/world/gen/geom.ts';
import { offsetLine, cumLength, pointAt, dashes } from '../../src/world/gen/polyline.ts';
import { DASH_ON, DASH_OFF } from '../../src/config/street.ts';
import { buildChunk, decodeWorld } from '../../src/world/chunks.ts';
import { playableRoads } from '../../src/map/elevated.ts';
import { roadWayOf } from '../../src/map/types.ts';
import { subdivideLine2D } from '../../src/world/gen/terrain.ts';
import { sunkHolesOf } from '../../src/world/surface.ts';
import { join } from 'node:path';
const out = process.argv.slice(2).find((s) => !s.startsWith('--')) ?? 'tests/e2e/out/mark-space';
mkdirSync(out, { recursive: true });
const base = 'public/map/range-a/';
const raw = readFileSync(base + 'world.json');
const st = JSON.parse(raw.toString()).street;
const w = await fetchWorld('range-a', {
  fetchFn: async (u) => new Response(readFileSync('public' + u)),
  initialTileRadius: Infinity,
});
const ri = new RoadIndex(w.roads);
const r3 = (n) => Math.round(n * 1000) / 1000;
const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const dir = (a, b) => {
  const n = dist(a, b) || 1;
  return [(b[0] - a[0]) / n, (b[1] - a[1]) / n];
};
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const mul = (a, b) => a[0] * b[0] + a[1] * b[1];
const cross = (a, b) => a[0] * b[1] - a[1] * b[0];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]];
const dot = (p, a, b) => mul(sub(p, a), dir(a, b));
const head = (v) => r3(((Math.atan2(v[0], -v[1]) * 180) / Math.PI + 360) % 360);
const lineOf = (s) => Array.from({ length: s.pts.length / 2 }, (_, i) => [s.pts[2 * i] / 10, s.pts[2 * i + 1] / 10]);
const kind = (m) =>
  m.c
    ? m.d
      ? 'yellow_dash'
      : 'yellow_double'
    : m.d
      ? 'white_dash'
      : m.w === 40
        ? 'stop'
        : m.w === 15
          ? 'edge'
          : 'white_solid';
const where = (p, v) => {
  let r = ri
    .near(...p, 40)
    .filter((h) => h.y <= 0.05)
    .sort((a, b) => a.distance - b.distance);
  if (v) r = r.filter((h) => Math.abs(h.dirX * v[0] + h.dirZ * v[1]) > 0.85).concat(r);
  const h = r[0];
  return {
    x: r3(p[0]),
    z: r3(p[1]),
    heading: head(v ?? [h?.dirX ?? 0, h?.dirZ ?? -1]),
    road: h?.way.name || '(無名)',
    osm: h?.way.osmId ?? null,
    groundY: r3(w.elevation.sampleY(...p)),
  };
};
const flags = [],
  pavement = [],
  bends = [],
  crossings = [],
  dashTail = [],
  reversals = [],
  ends = [],
  gaps = [],
  actual = [],
  footprints = [],
  dups = [];
const stats = {
  version: readFileSync('map-data.lock', 'utf8').trim().split('commit=').pop(),
  sha256: createHash('sha256').update(raw).digest('hex'),
  bounds: w.json.meta.bounds,
  chunks: w.chunks.size,
  loadedTiles: w.tiles.loaded.size,
  totalTiles: w.tiles.available.size,
  counts: Object.fromEntries(Object.entries(st).map(([k, v]) => [k, v.length])),
  types: {},
  render: {},
  yellow: {},
  crossing: {},
  gaps: {},
  backward: {},
  short: {},
  extra: {},
};
if (stats.loadedTiles !== stats.totalTiles) throw Error('not all tiles loaded');
const key = (p, m) => p.join(',') + '|' + m.map((t) => [t.c, t.d, t.w, t.o].join('/')).join(',');
const ids = new Map();
let doubleCount = 0,
  doubleLength = 0;
const rough = [];
const rawYellow = { samples: 0, stripsOver2cm: 0, samplesOver2cm: 0, maxCm: 0, curved: 0 };
function measureRaw(line) {
  const cum = cumLength(line);
  let peak = 0;
  for (let d = 1; d + 1 <= cum.at(-1); d++) {
    const a = pointAt(line, cum, d - 1).p,
      b = pointAt(line, cum, d + 1).p,
      p = pointAt(line, cum, d).p;
    const dev = Math.abs(cross(sub(p, a), dir(a, b)));
    rawYellow.samples++;
    if (dev >= 0.02) rawYellow.samplesOver2cm++;
    peak = Math.max(dev, peak);
  }
  if (peak >= 0.02) rawYellow.stripsOver2cm++;
  rawYellow.maxCm = Math.max(rawYellow.maxCm, r3(peak * 100));
}
stats.rawYellow = rawYellow;
for (let sid = 0; sid < st.strips.length; sid++) {
  const s = st.strips[sid],
    raw = lineOf(s),
    line = yellowAxis(raw, s.m),
    cum = cumLength(line),
    len = cum.at(-1);
  const k = key(s.pts, s.m);
  if (ids.has(k)) dups.push([ids.get(k), sid]);
  ids.set(k, sid);
  const y = s.m.filter((m) => m.c === 1 && !m.d),
    pair = y.length === 2;
  if (pair) {
    measureRaw(raw);
    if (line !== raw) rawYellow.curved++;
    doubleCount++;
    doubleLength += len;
    for (const i of [0, line.length - 1]) {
      const p = line[i],
        q = line[i ? i - 1 : 1];
      ends.push({ p, v: dir(q, p), sid, len });
    }
    let max = 0,
      maxAt;
    for (let d = 1; d + 1 <= len; d++) {
      const a = pointAt(line, cum, d - 1).p,
        b = pointAt(line, cum, d + 1).p,
        p = pointAt(line, cum, d).p;
      const dev = Math.abs(cross(sub(p, a), dir(a, b)));
      rough.push(dev);
      if (dev > max) {
        max = dev;
        maxAt = { p, v: dir(a, b) };
      }
    }
    if (max >= 0.02)
      bends.push({
        type: 'yellow_rough_cm',
        value: r3(max * 100),
        sid,
        other: null,
        len: r3(len),
        ...where(maxAt.p, maxAt.v),
      });
    if (len < 2)
      flags.push({
        type: 'short_double_m',
        value: r3(len),
        sid,
        other: null,
        ...where(line[0], dir(line[0], line.at(-1))),
      });
  }
  for (const [j, m] of s.m.entries()) {
    const t = kind(m),
      axis = m.c && !m.d ? line : raw;
    const o = m.o ? offsetLine(axis, m.o / 100) : axis;
    const L = cumLength(o).at(-1);
    stats.types[t] ??= { n: 0, broken: 0, short: 0, length: 0 };
    stats.types[t].n++;
    stats.types[t].length += L;
    if (m.d) {
      const runs = dashes(o, DASH_ON, DASH_OFF);
      const end = runs.at(-1);
      if (end) {
        const l = cumLength(end).at(-1);
        if (l < 0.5) {
          stats.types[t].short++;
          dashTail.push({
            type: t + '_tail_m',
            value: r3(l),
            sid,
            other: j,
            ...where(end[0], dir(end[0], end.at(-1))),
          });
        }
      }
    }
    for (let i = 1; i < o.length; i++) {
      const a = o[i - 1],
        b = o[i],
        rev = dot(b, a, [a[0] + axis[i][0] - axis[i - 1][0], a[1] + axis[i][1] - axis[i - 1][1]]);
      if (rev < -0.02) {
        stats.types[t].broken++;
        reversals.push({ type: t + '_reversed_m', value: r3(-rev), sid, other: j, ...where(mid(a, b), dir(a, b)) });
      }
    }
  }
}
for (const k in stats.types) stats.types[k].length = r3(stats.types[k].length);
rough.sort((a, b) => a - b);
const pct = (q) => r3(100 * rough[Math.min(rough.length - 1, Math.floor(q * rough.length))]);
stats.yellow = {
  count: doubleCount,
  lengthM: r3(doubleLength),
  under2m: flags.length,
  samples: rough.length,
  p50cm: pct(0.5),
  p95cm: pct(0.95),
  p99cm: pct(0.99),
  maxCm: pct(1),
  samplesOver2cm: rough.filter((v) => v >= 0.02).length,
  stripsOver2cm: bends.length,
  stripsOver5cm: bends.filter((v) => v.value >= 5).length,
  isolatedYellowPairOnly: st.strips.filter((s) => s.m.length === 2 && s.m.every((m) => m.c === 1 && !m.d)).length,
};
stats.extra.duplicateStrips = dups.length;
const pointIndex = (pts) => {
  const ix = new Flatbush(pts.length || 1);
  for (const p of pts) ix.add(...p, ...p);
  if (!pts.length) ix.add(0, 0, 0, 0);
  ix.finish();
  return ix;
};
const ep = pointIndex(ends.map((e) => e.p));
for (const [i, a] of ends.entries()) {
  for (const j of ep.search(a.p[0] - 5, a.p[1] - 5, a.p[0] + 5, a.p[1] + 5)) {
    if (i >= j) continue;
    const b = ends[j];
    if (a.sid === b.sid) continue;
    const d = dist(a.p, b.p),
      v = dir(a.p, b.p),
      p = mid(a.p, b.p);
    if (d < 0.2 || d > 5 || mul(a.v, v) < 0.9 || mul(b.v, v) > -0.9 || mul(a.v, b.v) > -0.98) continue;
    const wa = where(a.p, a.v),
      wb = where(b.p, b.v);
    if (wa.road !== wb.road || wa.road === '(無名)') continue;
    gaps.push({
      type: 'double_gap_m',
      value: r3(d),
      sid: a.sid,
      other: b.sid,
      ...where(p, v),
      ax: r3(a.p[0]),
      az: r3(a.p[1]),
      bx: r3(b.p[0]),
      bz: r3(b.p[1]),
      shorter: r3(Math.min(a.len, b.len)),
    });
  }
}
const write = (name, data) => writeFileSync(join(out, 'mark-' + name + '.json'), JSON.stringify(data, null, 2) + '\n');
const csv = (name, rows, columns = []) => {
  if (!rows.length && !columns.length) return;
  const fields = rows.length ? [...new Set(rows.flatMap((x) => Object.keys(x)))] : columns;
  const quote = (s) => '"' + String(s ?? '').replaceAll('"', '""') + '"';
  writeFileSync(
    join(out, 'mark-' + name + '.csv'),
    '\ufeff' +
      fields.map(quote).join(',') +
      '\n' +
      rows.map((r) => fields.map((k) => quote(r[k])).join(',') + '\n').join(''),
  );
};
const desc = (a, b) => b.value - a.value;
const tier1 = {
  stats,
  bends: bends.sort(desc).slice(0, 10),
  possibleGaps: gaps.sort(desc).slice(0, 10),
  backward: reversals.sort(desc).slice(0, 10),
};
if (process.argv.includes('--quick')) {
  console.log(JSON.stringify(tier1, null, 2));
  process.exit(0);
}
// Rebuild with native mesh code, omitting only building and landmark solids. Provenance
// follows the same per-chunk offset/dash/clip order as streetGeometry; compare every
// reconstructed center with the actual average of the two emitted ribbon edges.
import { PALETTE, hexToRgb } from '../../src/config/palette.ts';
const white = hexToRgb(PALETTE.markWhite),
  yellow = hexToRgb(PALETTE.markYellow),
  median = hexToRgb(PALETTE.median);
const matches = (arr, i, rgb) => arr[i] === rgb[0] && arr[i + 1] === rgb[1] && arr[i + 2] === rgb[2];
const curbRgb = hexToRgb(PALETTE.curb);
// src/render/scene.ts 的視覺地形比實體地形低 20 cm。此位移與雙黃線的間距無關。
const terrainDrop = 0.2;
const stores = { road: [], terrain: [], bar: [], median: [], curb: [] };
const junctions = process.argv.includes('--junctions') ? (await import('./junction-audit.mjs')).junctionAudit() : undefined;
const holes = sunkHolesOf(w.json.landmarks);
const seen = new Set();
const drains = { frames: 0, bars: 0 };
let maxErr = 0,
  markTriangles = 0;
for (const c of w.chunks.values()) {
  const mesh = buildChunk({ ...c, buildings: [], landmarks: [] }, false, w.elevation, holes, w.json.meta.bounds);
  const { position: pos, index: ix, color: col } = mesh.roadMarks;
  markTriangles += ix.length / 3;
  const pieces = [];
  let vCount = 0;
  const { minX, minZ, maxX, maxZ } = c.rect;
  const paint = paintedLines(c.street.strips);
  for (const s of c.street.strips) {
    const stroke = paint(s);
    const sid = ids.get(
      key(
        s.line.flat().map((v) => Math.round(v * 10)),
        s.m,
      ),
    );
    if (sid === undefined) throw Error('unmatched strip');
    for (const [j, m] of s.m.entries()) {
      const runs = stroke(m);
      for (const path of m.d ? runs : runs.flatMap((off) => clipPolyline(off, c.rect))) {
        if (m.d) {
          let x = 0,
            z = 0;
          for (const p of path) {
            x += p[0];
            z += p[1];
          }
          x /= path.length;
          z /= path.length;
          if (x < minX || x >= maxX || z < minZ || z >= maxZ) continue;
        }
        const pts = subdivideLine2D(path, 8);
        pieces.push({
          pts,
          sid,
          j,
          type: kind(m),
          width: m.w / 100,
        });
        vCount += 2 * pts.length;
      }
    }
  }
  // 停車格與樹穴在車道標線後寫入，先核對其 XZ，再從末端回推車道標線的第一個頂點。
  const details = new MeshBuilder();
  addStreetDetails(details, { ...c, buildings: [], landmarks: [] }, 0.045, terrainSurface(c.rect, w.elevation));
  // 由實際頂點辨識單段 64×4 cm 外框及 30×8 cm 橫條，不用標線總數倒推。
  for (let i = 0; i < details.idx.length; i += 6) {
    const k = details.idx[i] * 3, p = details.pos;
    const width = Math.hypot(p[k+3]-p[k], p[k+5]-p[k+2]);
    const length = Math.hypot(p[k+6]-p[k], p[k+8]-p[k+2]);
    if (Math.abs(width-0.04)<1e-5 && Math.abs(length-0.64)<1e-5) drains.frames++;
    if (Math.abs(width-0.08)<1e-5 && Math.abs(length-0.30)<1e-5) drains.bars++;
  }
  for (let i = 0; i < details.pos.length; i++)
    if (i % 3 !== 1 && Math.fround(details.pos[i]) !== pos[pos.length - details.pos.length + i])
      throw Error('details mismatch');
  let start = pos.length / 3 - vCount - details.vertexCount;
  junctions?.record(c, mesh, w.elevation, start);
  stores.road.push(mesh.roadSurface);
  if (mesh.terrain) stores.terrain.push(mesh.terrain);
  const curbIndex = [];
  for (let i = 0; i < mesh.ground.index.length; i += 3) {
    const ids = mesh.ground.index;
    if (matches(mesh.ground.color, ids[i] * 3, curbRgb)) curbIndex.push(ids[i], ids[i + 1], ids[i + 2]);
  }
  if (curbIndex.length) stores.curb.push({ position: mesh.ground.position, index: curbIndex });
  const bars = [],
    med = [];
  for (let ii = 0; ii < ix.length && ix[ii] < start; ii += 3) {
    const vc = ix[ii] * 3;
    if (matches(col, vc, white)) bars.push(ix[ii], ix[ii + 1], ix[ii + 2]);
    else if (matches(col, vc, median)) med.push(ix[ii], ix[ii + 1], ix[ii + 2]);
  }
  for (const [name, index] of [
    ['bar', bars],
    ['median', med],
  ])
    if (index.length) stores[name].push({ position: pos, index });
  for (const item of pieces) {
    const { type, sid, j, pts, width } = item;
    let last, ly;
    const pid = footprints.length;
    for (const p of pts) {
      const b = start * 3;
      const a = [(pos[b] + pos[b + 3]) / 2, (pos[b + 2] + pos[b + 5]) / 2],
        y = (pos[b + 1] + pos[b + 4]) / 2;
      const err = dist(a, p);
      maxErr = Math.max(maxErr, err);
      if (err > 0.001 || !matches(col, b, type.startsWith('yellow') ? yellow : white))
        throw Error('geometry mismatch ' + [sid, j, err]);
      if (last && dist(last, a) > 0.0001) {
        const seg = { a: last, b: a, y0: ly, y1: y, len: dist(last, a), pid, sid, j, type, width };
        actual.push(seg);
        seen.add(sid);
      }
      last = a;
      ly = y;
      start += 2;
    }
    footprints.push({ sid, j, type });
  }
}
stats.render = {
  markTriangles,
  centerSegments: actual.length,
  ribbons: footprints.length,
  maxCenterErrorMm: r3(maxErr * 1000),
  stripsSeen: seen.size,
  missing: st.strips.map((_, s) => s).filter((s) => !seen.has(s)),
};
// World-scale accelerators over the native road, terrain, crosswalk and median triangles.
function triQuery(meshes) {
  const count = meshes.reduce((n, m) => n + m.index.length / 3, 0);
  const idx = new Flatbush(count),
    table = new Uint32Array(2 * count);
  for (const [mi, m] of meshes.entries()) {
    const p = m.position;
    for (let i = 0; i < m.index.length; i += 3) {
      const a = 3 * m.index[i],
        b = 3 * m.index[i + 1],
        c = 3 * m.index[i + 2];
      const k = idx.add(
        Math.min(p[a], p[b], p[c]),
        Math.min(p[a + 2], p[b + 2], p[c + 2]),
        Math.max(p[a], p[b], p[c]),
        Math.max(p[a + 2], p[b + 2], p[c + 2]),
      );
      table[2 * k] = mi;
      table[2 * k + 1] = i;
    }
  }
  idx.finish();
  return {
    count,
    at: (x, z, highest = false) => {
      let best = null;
      const near = idx.search(x, z, x, z);
      for (const k of near) {
        const m = meshes[table[2 * k]],
          p = m.position,
          i = table[2 * k + 1];
        const a = 3 * m.index[i],
          b = 3 * m.index[i + 1],
          c = 3 * m.index[i + 2];
        const bx = p[b] - p[a],
          bz = p[b + 2] - p[a + 2],
          cx = p[c] - p[a],
          cz = p[c + 2] - p[a + 2],
          qx = x - p[a],
          qz = z - p[a + 2];
        const den = bx * cz - bz * cx;
        if (Math.abs(den) < 1e-10) continue;
        const u = (qx * cz - qz * cx) / den,
          v = (bx * qz - bz * qx) / den;
        if (u >= -1e-6 && v >= -1e-6 && u + v <= 1.000001) {
          const y = p[a + 1] + u * (p[b + 1] - p[a + 1]) + v * (p[c + 1] - p[a + 1]);
          if (!highest) return y;
          best = best === null ? y : Math.max(best, y);
        }
      }
      return best;
    },
  };
}
const road = triQuery(stores.road),
  terrain = triQuery(stores.terrain),
  bar = triQuery(stores.bar),
  green = triQuery(stores.median),
  curb = triQuery(stores.curb);
if (process.argv.includes('--edges')) {
  const {auditPavementEdges} = await import('./pavement-edges.mjs');
  write('edges', auditPavementEdges(stores.road,road,terrain,terrainDrop,w.chunkSize));
}
stats.render.triangles = {
  road: road.count,
  terrain: terrain.count,
  bar: bar.count,
  medianGreen: green.count,
  curb: curb.count,
};
if (junctions) stats.junctions = junctions.summarize({ triQuery, bar, green, road, terrain, terrainDrop, write });
const segIndex = new Flatbush(actual.length);
for (const { a, b } of actual)
  segIndex.add(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]));
segIndex.finish();
const crossMap = new Map();
for (const [i, A] of actual.entries()) {
  const { a, b } = A;
  const ids = segIndex.search(Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1]));
  for (const j of ids) {
    if (j <= i) continue;
    const B = actual[j];
    if (A.pid === B.pid && j === i + 1) continue;
    const v = sub(b, a),
      u = sub(B.b, B.a),
      d = sub(B.a, a),
      den = cross(v, u);
    if (Math.abs(den) < 1e-8) continue;
    const f = cross(d, u) / den,
      g = cross(d, v) / den;
    if (f <= 1e-5 || g <= 1e-5 || f >= 0.99999 || g >= 0.99999) continue;
    const p = [a[0] + f * v[0], a[1] + f * v[1]];
    const endDist = Math.min(f * A.len, (1 - f) * A.len, g * B.len, (1 - g) * B.len);
    const k = [A.sid, B.sid].sort((a, b) => a - b).join(',') + '-' + [A.type, B.type].sort().join('+');
    const theta = r3((Math.asin(Math.min(1, Math.abs(den) / A.len / B.len)) * 180) / Math.PI);
    const label = [A.type, B.type].sort().join('+');
    const c = crossMap.get(k) ?? {
      type: label,
      value: theta,
      sid: A.sid,
      other: B.sid,
      ...where(p, dir(a, b)),
      n: 0,
      interior_m: r3(endDist),
    };
    if (r3(endDist) > c.interior_m) Object.assign(c, { ...where(p, dir(a, b)), value: theta, interior_m: r3(endDist) });
    c.n++;
    crossMap.set(k, c);
  }
}
for (const c of crossMap.values()) crossings.push(c);
stats.crossing = {};
for (const c of crossings) stats.crossing[c.type] = (stats.crossing[c.type] ?? 0) + 1;
stats.crossingPairTypes = crossings.length;
const crossKey = (r) => [r.sid, r.other].sort((a, b) => a - b).join(',');
stats.crossingDistinctPairs = new Set(crossings.map(crossKey)).size;
stats.crossingInterior025 = {};
for (const c of crossings)
  if (c.interior_m >= 0.25) stats.crossingInterior025[c.type] = (stats.crossingInterior025[c.type] ?? 0) + 1;
stats.crossingInterior025Pairs = new Set(crossings.filter((c) => c.interior_m >= 0.25).map(crossKey)).size;
stats.crossingSegments = crossings.reduce((a, r) => a + r.n, 0);
stats.gaps.candidates = gaps.length;
for (const g of gaps) {
  const { ax, az, bx, bz } = g;
  let greenHits = 0,
    roadHits = 0,
    otherMarks = 0,
    barHits = 0;
  const N = 9;
  for (let i = 1; i <= N; i++) {
    const x = ax + ((bx - ax) * i) / (N + 1),
      z = az + ((bz - az) * i) / (N + 1);
    if (green.at(x, z) !== null) greenHits++;
    if (road.at(x, z) !== null) roadHits++;
    if (bar.at(x, z) !== null) barHits++;
    if (
      segIndex.search(x - 0.25, z - 0.25, x + 0.25, z + 0.25).some((k) => {
        const a = actual[k];
        if (a.sid === g.sid || a.sid === g.other) return false;
        const d = Math.min(a.len, Math.max(0, dot([x, z], a.a, a.b)));
        const v = dir(a.a, a.b);
        return dist([x, z], [a.a[0] + d * v[0], a.a[1] + d * v[1]]) < a.width / 2 + 0.15;
      })
    )
      otherMarks++;
  }
  Object.assign(g, { roadHits, barHits, greenHits, otherMarks });
  g.pavedBlank = roadHits === N && !greenHits && !otherMarks && !barHits;
}
stats.gaps.pavedBlank = gaps.filter((g) => g.pavedBlank).length;
// Counterfactual: isolated road surfaces for disabled zero-height link ways only.
// A neutral highway value bypasses the name gate on temporary in-memory copies.
// The production ground mesh uses dimensions + centerline only, no road metadata.
const available = new Set(playableRoads(w.json.roads));
const inactive = w.json.roads.filter((r) => !available.has(r));
const flat = inactive.filter((r) => !r.elev?.some((y) => y > 0));
const disabledIndex = new RoadIndex(flat.map(roadWayOf));
const shadowWorld = decodeWorld({
  meta: w.json.meta,
  roads: flat.map((r) => ({ ...r, highway: 'unclassified' })),
  waterways: [],
  areas: [],
  buildings: [],
  landmarks: [],
});
const shadow = flat.length
  ? triQuery(
      Array.from(
        shadowWorld.chunks.values(),
        (c) => buildChunk(c, false, w.elevation, holes, w.json.meta.bounds).roadSurface,
      ),
    )
  : null;
const owner = new Map(),
  matched = [];
for (const [sid, s] of st.strips.entries()) {
  const line = lineOf(s),
    cum = cumLength(line),
    len = cum.at(-1);
  const keys = new Map();
  for (const f of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    const { p, dir: v } = pointAt(line, cum, f * len);
    for (const hit of disabledIndex.near(...p, 0.15)) {
      if (Math.abs(v[0] * hit.dirX + v[1] * hit.dirZ) < 0.98) continue;
      const id = hit.way.osmId,
        rec = keys.get(id) ?? {
          sid,
          disabledOSM: id,
          disabledType: hit.way.highway,
          hits: 0,
          axisM: r3(len),
          offStrokeM: 0,
          recoveredStrokeM: 0,
        };
      rec.hits++;
      keys.set(id, rec);
    }
  }
  const ids = [...keys.values()].filter((r) => r.hits === 5);
  if (ids.length !== 1) continue;
  const at = pointAt(line, cum, len / 2);
  const rec = { ...ids[0], ...where(at.p, at.dir) };
  matched.push(rec);
  owner.set(sid, rec);
}
const emptyFacts = () => ({
  lengthM: 0,
  samples: 0,
  offAsphaltM: 0,
  offOnCurbM: 0,
  offCoveredByDisabledFlatM: 0,
  offWithMatchedDisabledFlatAxisM: 0,
  offWithElevatedNearbyM: 0,
  offWithUpperLayerNearbyM: 0,
  underTerrainM: 0,
  onCrosswalkM: 0,
  onMedianGreenM: 0,
});
const coverage = {};
const badRuns = { offAsphaltM: [], underTerrainM: [], onCrosswalkM: [], onMedianGreenM: [] };
const run = new Map();
for (const s of actual) {
  const m = (coverage[s.type] ??= emptyFacts());
  const n = Math.max(1, Math.ceil(s.len / 0.5));
  m.samples += n;
  m.lengthM += s.len;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n,
      x = s.a[0] + t * (s.b[0] - s.a[0]),
      z = s.a[1] + t * (s.b[1] - s.a[1]),
      y = s.y0 + (s.y1 - s.y0) * t;
    const yr = road.at(x, z),
      yt = terrain.at(x, z);
    if (yr === null) {
      if (curb.at(x, z) !== null) m.offOnCurbM += s.len / n;
      const rec = owner.get(s.sid);
      if (rec) rec.offStrokeM += s.len / n;
      if (shadow && shadow.at(x, z) !== null) {
        m.offCoveredByDisabledFlatM += s.len / n;
        if (rec) {
          rec.recoveredStrokeM += s.len / n;
          m.offWithMatchedDisabledFlatAxisM += s.len / n;
        }
      }
      const near = ri.near(x, z, 24).filter((h) => h.distance <= h.way.width * 0.5);
      if (near.some((h) => h.y > 0.05)) m.offWithElevatedNearbyM += s.len / n;
      if (near.some((h) => h.layer > 0)) m.offWithUpperLayerNearbyM += s.len / n;
    }
    const tests = [
      yr === null,
      yt !== null && yt - terrainDrop > y + 0.02,
      bar.at(x, z) !== null,
      green.at(x, z) !== null,
    ];
    for (let q = 0; q < 4; q++) {
      const k = ['offAsphaltM', 'underTerrainM', 'onCrosswalkM', 'onMedianGreenM'][q];
      if (!tests[q]) {
        run.delete(k);
        continue;
      }
      m[k] += s.len / n;
      if (run.get(k)?.pid !== s.pid) {
        const rec = {
          type: k,
          value: 0,
          sid: s.sid,
          other: s.j,
          line: s.type,
          pid: s.pid,
          points: [],
          v: dir(s.a, s.b),
          maxDepthM: 0,
        };
        run.set(k, rec);
        badRuns[k].push(rec);
      }
      const rec = run.get(k);
      rec.value += s.len / n;
      rec.points.push([x, z]);
      if (yt !== null) rec.maxDepthM = Math.max(rec.maxDepthM, yt - terrainDrop - y);
    }
  }
}
for (const m of Object.values(coverage)) for (const k in m) m[k] = r3(m[k]);
for (const r of matched) {
  r.offStrokeM = r3(r.offStrokeM);
  r.recoveredStrokeM = r3(r.recoveredStrokeM);
}
csv(
  'inactive',
  matched.sort((a, b) => b.recoveredStrokeM - a.recoveredStrokeM),
);
stats.inactive = {
  inactive: inactive.length,
  flat: flat.length,
  matchedStrips: owner.size,
  uniqueRoads: new Set(matched.map((r) => r.disabledOSM)).size,
  offWithMatch: matched.filter((r) => r.offStrokeM > 0).length,
  recoveredStrokeM: r3(Object.values(coverage).reduce((v, m) => v + m.offCoveredByDisabledFlatM, 0)),
  strictRecoveredStrokeM: r3(Object.values(coverage).reduce((v, m) => v + m.offWithMatchedDisabledFlatAxisM, 0)),
};
stats.coverage = coverage;
stats.contiguous = {};
for (const k in badRuns) {
  const runs = badRuns[k];
  stats.contiguous[k] = {
    all: runs.length,
    atLeast1m: runs.filter((r) => r.value >= 1).length,
    atLeast3m: runs.filter((r) => r.value >= 3).length,
    max: r3(Math.max(0, ...runs.map((r) => r.value))),
  };
  for (const r of runs) {
    const { type, value, sid, other, line, points, v, maxDepthM } = r;
    pavement.push({
      type,
      value: r3(value),
      sid,
      other,
      line,
      ...where(points[Math.floor(points.length / 2)], v),
      maxDepthM: r3(maxDepthM),
    });
  }
}
stats.backward = { offsetSegments: reversals.length };
for (const r of reversals) {
  const p = [r.x, r.z];
  const ids = segIndex.search(r.x - 1, r.z - 1, r.x + 1, r.z + 1);
  r.drawn = ids.some((k) => {
    const s = actual[k];
    if (s.sid !== r.sid || s.j !== r.other) return false;
    const v = dir(s.a, s.b);
    return (
      Math.abs(head(v) - r.heading) < 2 &&
      Math.abs(cross(sub(p, s.a), v)) < 0.002 &&
      dot(p, s.a, s.b) >= -0.001 &&
      dot(p, s.a, s.b) <= s.len + 0.001
    );
  });
}
stats.backward.drawnReversals = reversals.filter((r) => r.drawn).length;
for (const t of ['yellow_dash', 'white_dash'])
  stats.short[t] = {
    renderedDashes: footprints.filter((f) => f.type === t).length,
    tailsUnderHalfM: dashTail.filter((f) => f.type.startsWith(t)).length,
  };
// Reconstruct the double-yellow axis once per strip. Sample both actual stroke
// projections at equal parametric distance on corresponding offset line segments.
const baseRows = [],
  spacing = [],
  spacingOut = [];
const counts = () => ({
  strips: 0,
  anyBothOut: 0,
  samples: 0,
  lenM: 0,
  bothOutM: 0,
  oneOutM: 0,
  bothOutCurbM: 0,
  axisOutM: 0,
  axisOutCurbM: 0,
  bothOutGap45to55M: 0,
});
stats.doubleBase = { paired: counts(), twoWay: counts() };
for (const [sid, s] of st.strips.entries()) {
  const y = s.m.filter((m) => m.c && !m.d);
  if (y.length !== 2) continue;
  const source = s.m.length === 2 ? 'paired' : 'twoWay',
    m = stats.doubleBase[source];
  const line = yellowAxis(lineOf(s), s.m),
    [left, right] = y.map((t) => offsetLine(line, t.o / 100));
  const row = { sid, source, ...counts() };
  let loc, first;
  for (let i = 1; i < line.length; i++) {
    const len = dist(line[i - 1], line[i]),
      n = Math.max(1, Math.ceil(len / 0.5)),
      d = len / n;
    if (len < 1e-6) continue;
    row.lenM += len;
    row.samples += n;
    for (let j = 0; j < n; j++) {
      const t = (j + 0.5) / n,
        pAt = (l) => [l[i - 1][0] + t * (l[i][0] - l[i - 1][0]), l[i - 1][1] + t * (l[i][1] - l[i - 1][1])];
      const a = pAt(left),
        b = pAt(right),
        p = pAt(line),
        v = dir(line[i - 1], line[i]);
      const A = road.at(...a) === null,
        B = road.at(...b) === null;
      if (road.at(...p) === null) {
        row.axisOutM += d;
        if (curb.at(...p) !== null) row.axisOutCurbM += d;
      }
      if (A && B) {
        row.bothOutM += d;
        if (curb.at(...a) !== null && curb.at(...b) !== null) row.bothOutCurbM += d;
        const near = ri
          .near(...p, 24)
          .filter((h) => h.y <= 0.05 && h.way.oneway && h.way.name)
          .sort((a, b) => a.distance - b.distance);
        const first = near[0],
          second =
            first &&
            near.find((h) => h.way.name === first.way.name && h.dirX * first.dirX + h.dirZ * first.dirZ < -0.8);
        const gap = second ? first.distance + second.distance - (first.way.width + second.way.width) / 2 : null;
        if (gap !== null && gap >= 0.45 && gap <= 0.55) row.bothOutGap45to55M += d;
        if (!loc) loc = { ...where(p, v), gapNearM: gap === null ? null : r3(gap) };
      } else if (A || B) row.oneOutM += d;
      if (!first) first = { p, v };
    }
  }
  row.anyBothOut = +(row.bothOutM > 0);
  row.strips = 1;
  for (const k in m) {
    m[k] += row[k];
    row[k] = r3(row[k]);
  }
  const { strips, anyBothOut, ...item } = row;
  baseRows.push({ ...item, ...(loc ?? where(first.p, first.v)) });
}
for (const m of Object.values(stats.doubleBase)) for (const k in m) m[k] = r3(m[k]);
for (const k in stats.doubleBase) {
  const ids = baseRows.filter((r) => r.source === k).map((r) => r.sid),
    m = stats.doubleBase[k];
  m.bends2cm = bends.filter((r) => ids.includes(r.sid)).length;
  m.bends5cm = bends.filter((r) => ids.includes(r.sid) && r.value >= 5).length;
  m.short = flags.filter((r) => ids.includes(r.sid)).length;
  m.dense = baseRows.filter(
    (r) => r.source === k && st.strips[r.sid].pts.length / 2 / Math.max(1, r.lenM) >= 0.8,
  ).length;
}
csv(
  'double-base',
  baseRows.sort((a, b) => b.bothOutM - a.bothOutM),
);
for (const s of actual.filter((s) => s.type === 'yellow_double')) {
  const p = mid(s.a, s.b);
  let best = Infinity;
  for (const id of segIndex.search(p[0] - 1, p[1] - 1, p[0] + 1, p[1] + 1)) {
    const o = actual[id];
    if (o.sid !== s.sid || o.j === s.j) continue;
    const d = Math.max(0, Math.min(o.len, dot(p, o.a, o.b))),
      v = dir(o.a, o.b);
    best = Math.min(best, dist(p, [o.a[0] + v[0] * d, o.a[1] + v[1] * d]));
  }
  const err = Math.abs(best - 0.2);
  if (err > 0.01) spacingOut.push({ sid: s.sid, errMM: r3(err * 1000), ...where(p, dir(s.a, s.b)) });
  spacing.push(err * 1000);
}
spacing.sort((a, b) => a - b);
stats.spacing = {
  segmentMids: spacing.length,
  p99ErrorMM: r3(spacing[Math.floor(spacing.length * 0.99)]),
  maxErrorMM: r3(spacing.at(-1)),
  over10MM: spacingOut.length,
};
csv('spacing', spacingOut);
// Ignore projection-dependent polygonOffset in this geometric depth check.
// Overlapping road triangles count separately. Check highest road at each sample too.
const triBad = [];
const terrainStats = { roadCentroids: 0, roadAbove2cm: 0, allRoadsBelow2cm: 0, maxDepthM: 0, maxDepthVsTopM: 0 };
for (const m of stores.road) {
  const p = m.position;
  for (let i = 0; i < m.index.length; i += 3) {
    const a = m.index[i] * 3,
      b = m.index[i + 1] * 3,
      c = m.index[i + 2] * 3;
    const center = (j) => (p[a + j] + p[b + j] + p[c + j]) / 3;
    const x = center(0),
      y = center(1),
      z = center(2),
      yt = terrain.at(x, z);
    terrainStats.roadCentroids++;
    if (yt === null || yt - terrainDrop - y <= 0.02) continue;
    terrainStats.roadAbove2cm++;
    const depth = yt - terrainDrop - y;
    terrainStats.maxDepthM = Math.max(terrainStats.maxDepthM, depth);
    const top = road.at(x, z, true);
    if (top === null || yt - terrainDrop - top <= 0.02) continue;
    const topDepth = yt - terrainDrop - top;
    terrainStats.maxDepthVsTopM = Math.max(terrainStats.maxDepthVsTopM, topDepth);
    terrainStats.allRoadsBelow2cm++;
    triBad.push({
      value: r3(topDepth),
      ...where([x, z], null),
      triY: r3(y),
      highestY: r3(top),
      visualTerrainY: r3(yt - terrainDrop),
      areaM2: r3(Math.abs((p[b] - p[a]) * (p[c + 2] - p[a + 2]) - (p[c] - p[a]) * (p[b + 2] - p[a + 2])) * 0.5),
    });
  }
}
terrainStats.uniqueMMcenters = new Set(triBad.map((r) => r.x + ',' + r.z)).size;
terrainStats.over10cm = triBad.filter((r) => r.value > 0.1).length;
stats.terrain = terrainStats;
csv('terrain', triBad.sort(desc));
const sortedX = crossings.sort((a, b) => b.interior_m - a.interior_m);
// 重跑結果為零也保留表頭，避免沿用上次的交叉明細。
csv('crossings', sortedX, [
  'type',
  'value',
  'sid',
  'other',
  'x',
  'z',
  'heading',
  'road',
  'osm',
  'groundY',
  'n',
  'interior_m',
]);
csv('pavement', pavement.sort(desc));
csv('double-gaps', gaps.sort(desc));
csv('roughness', bends.sort(desc));
csv('short-or-reversed', [...reversals, ...flags, ...dashTail]);
const picks = { terrain: triBad.slice(0, 10), bothOut: baseRows.slice(0, 8) };
for (const k of Object.keys(badRuns)) picks[k] = pavement.filter((r) => r.type === k).slice(0, 8);
picks['yellowCross'] = sortedX.filter((r) => r.type.includes('yellow') && !r.type.includes('stop')).slice(0, 10);
picks['longitudinalWhiteCross'] = sortedX
  .filter((r) => !r.type.includes('yellow') && !r.type.includes('stop'))
  .slice(0, 10);
picks['pavedBlank'] = gaps.filter((g) => g.pavedBlank).slice(0, 7);
picks['reversals'] = reversals.filter((r) => r.drawn);
picks['bends'] = bends.slice(0, 8);
write('drains', drains);
write('summary', { stats, picks });
console.log(JSON.stringify(stats, null, 2));
