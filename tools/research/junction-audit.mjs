// 與 mark-space 共用成品全圖索引；核對每個符號實際進入的批次、跨格片段與漆面落點。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hexToRgb, PALETTE } from '../../src/config/palette.ts';
import { addJunctionSymbols, createJunctionPainter, JUNCTION_PAINT } from '../../src/world/gen/junction-symbols.ts';
import { MEDIAN_NOSE_BASE } from '../../src/world/gen/median-noses.ts';
import { MeshBuilder } from '../../src/world/gen/mesh.ts';
import { terrainSurface } from '../../src/world/gen/terrain.ts';

const base = hexToRgb(MEDIAN_NOSE_BASE);
const matches = (a, i, rgb) => rgb.every((v, j) => a[i + j] === v);
const id = ({ kind, osmId, x, z }) => [kind, osmId, x, z].join('/');
const round = (n) => Math.round(n * 1000) / 1000;
// 比較經格界、柏油裁切後面積與完整圖案面積。使用相同世界座標的 Float32 精度。
function area(p, ix, i = 0) {
  let a = 0;
  for (; i < ix.length; i += 3) {
    const x = 3 * ix[i],
      y = 3 * ix[i + 1],
      z = 3 * ix[i + 2];
    a += Math.abs((p[y] - p[x]) * (p[z + 2] - p[x + 2]) - (p[z] - p[x]) * (p[y + 2] - p[x + 2])) / 2;
  }
  return a;
}
function referenceArea(m) {
  const { kind, osmId, x, z, dx, dz, mask, width, length } = m;
  const draw = createJunctionPainter(
    kind === 'arrow'
      ? { arrows: [[osmId, x, z, dx, dz, mask]], boxes: [] }
      : { arrows: [], boxes: [[osmId, x, z, dx, dz, width, length]] },
  );
  const part = new MeshBuilder(),
    road = new MeshBuilder();
  road.flatPolygon(
    [
      [x - 16, z - 8],
      [x, z + 16],
      [x + 16, z - 8],
    ],
    0.03,
    [0, 0, 0],
  );
  draw(part, { minX: x - 10, minZ: z - 10, maxX: x + 10, maxZ: z + 10 }, road.toArrays(), undefined, 0.045);
  const full = area(part.pos, part.idx);
  assert(full > 0);
  return full;
}
export function junctionAudit() {
  const inventory = JSON.parse(readFileSync('src/world/gen/approach-marks.json', 'utf8'));
  const marks = new Map(),
    noses = [],
    paint = [],
    islands = [],
    old = [],
    seen = new Set();
  function record(c, mesh, elevation, start) {
    const {
      roadSurface,
      roadMarks: { position: p, index, color },
    } = mesh;
    const borders = [],
      curb = hexToRgb(PALETTE.curb);
    for (let j = 0; j < index.length && index[j] < start; j += 3)
      if (matches(color, 3 * index[j], curb)) borders.push(index[j], index[j + 1], index[j + 2]);
    if (borders.length) islands.push({ position: p, index: borders });
    const check = new MeshBuilder();
    if (c.street.strips.length)
      addJunctionSymbols(check, c.rect, roadSurface, terrainSurface(c.rect, elevation), 0.045, (m) => {
        const key = id(m),
          item = marks.get(key) ?? { ...m, parts: 0, triangles: 0, area: 0 };
        item.area += area(check.pos, check.idx, check.idx.length - 3 * m.triangles);
        item.parts++;
        item.triangles += m.triangles;
        marks.set(key, item);
      });
    if (check.vertexCount) {
      assert.deepEqual(index.subarray(0, check.idx.length), new index.constructor(check.idx));
      assert.deepEqual(p.subarray(0, check.pos.length), new Float32Array(check.pos));
      for (let i = 0; i < check.pos.length; i += 3) assert(matches(color, i, JUNCTION_PAINT));
      paint.push({ position: p, index: index.subarray(0, check.idx.length) });
    }
    if (start * 3 < p.length) {
      const from = index.findIndex((k) => k >= start);
      if (from >= 0) old.push({ position: p, index: index.subarray(from) });
    }
    for (let j = check.pos.length; j < start * 3; j += 3) {
      if (!matches(color, j, base)) continue;
      const mid = (i, k) => (p[i] + p[k]) / 2;
      const x = mid(j, j + 3),
        z = mid(j + 2, j + 5),
        dx = (mid(j + 6, j + 9) - x) / 2,
        dz = (mid(j + 8, j + 11) - z) / 2;
      assert(Math.abs(Math.hypot(dx, dz) - 1) < 0.001);
      const key = round(x) + ',' + round(z);
      assert(!seen.has(key));
      seen.add(key);
      noses.push({
        x: round(x),
        z: round(z),
        heading: round((Math.atan2(dx, -dz) * 180) / Math.PI),
        width: round(Math.hypot(p[j] - p[j + 3], p[j + 2] - p[j + 5])),
        base: Array.from(p.subarray(j, j + 12)),
      });
      j += 9;
    }
  }
  function summarize({ triQuery, bar, green, road, terrain, terrainDrop, write }) {
    const original = triQuery(old),
      island = triQuery(islands),
      issues = [],
      missing = [],
      counts = {};
    const samples = { symbol: 0, nose: 0 };
    const probe = (kind, x, y, z) => {
      samples[kind]++;
      const problem = (k) => {
        counts[k] = (counts[k] ?? 0) + 1;
        if (issues.length < 12) issues.push({ kind, k, x: round(x), z: round(z) });
      };
      const t = terrain.at(x, z),
        r = road.at(x, z, true),
        g = green.at(x, z);
      if (t !== null && t - terrainDrop > y + 0.02) problem('terrain');
      if (bar.at(x, z) !== null) problem('crosswalk');
      if (original.at(x, z) !== null) problem('previousMark');
      if (kind === 'nose') {
        if (r !== null) problem('roadOnNose');
        if (island.at(x, z) === null) problem('outsideIsland');
      } else {
        if (r === null) problem('outsideRoad');
        else if (Math.abs(y - r) > 0.1) problem('height');
        if (g !== null || island.at(x, z) !== null) problem('onIsland');
      }
    };
    for (const { position: p, index } of paint) {
      for (let i = 0; i < index.length; i += 3) {
        const a = index[i] * 3,
          b = index[i + 1] * 3,
          c = index[i + 2] * 3;
        for (const k of [a, b, c]) probe('symbol', p[k], p[k + 1], p[k + 2]);
        const center = (k) => (p[a + k] + p[b + k] + p[c + k]) / 3;
        probe('symbol', center(0), center(1), center(2));
      }
    }
    for (const n of noses) {
      const p = n.base;
      for (const i of [0, 3, 6, 9]) probe('nose', p[i], p[i + 1], p[i + 2]);
      probe('nose', (p[0] + p[6]) / 2, (p[1] + p[7]) / 2, (p[2] + p[8]) / 2);
      delete n.base;
    }
    for (const kind of ['box', 'arrow'])
      for (const [osmId, x, z] of inventory[kind === 'box' ? 'boxes' : 'arrows']) {
        if (!marks.has(id({ kind, osmId, x, z }))) missing.push({ kind, osmId, x, z });
      }
    const emitted = [...marks.values()];
    let maxAreaError = 0;
    for (const item of emitted) {
      const error = Math.abs(item.area / referenceArea(item) - 1);
      maxAreaError = Math.max(error, maxAreaError);
      if (error > 0.005) counts.incomplete = (counts.incomplete ?? 0) + 1;
      item.area = round(item.area);
    }
    const stats = {
      maxAreaErrorPct: round(maxAreaError * 100),
      arrows: emitted.filter((m) => m.kind === 'arrow').length,
      boxes: emitted.filter((m) => m.kind === 'box').length,
      noses: noses.length,
      crossChunk: emitted.filter((m) => m.parts > 1).length,
      triangles: paint.reduce((n, p) => n + p.index.length / 3, 0),
      samples,
      counts,
      issues,
      missing,
    };
    write('junctions', { stats, emitted, noses });
    return stats;
  }
  return { record, summarize };
}
