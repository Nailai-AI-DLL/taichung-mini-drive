// node --max-old-space-size=4800 --import tsx tools/research/building-retention.mjs <output.json>
// 計數單位是市府建物的來源外環。面積扣中庭、合併同源子片，不跨 ID 去重。
// 重心差反映裁切後形狀的改變，不能解讀為地籍退縮、整棟平移或道路法向距離。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { lonLatToWorld } from '../../src/map/projection.ts';
import { QUANT } from '../../src/map/types.ts';
import { sharpFlags } from '../../src/world/chunks.ts';
import { roundCorners } from '../../src/world/gen/extrude.ts';
import { areaCentroid, cleanRing, interiorPoint, inRect, pointInPolygon, signedArea } from '../../src/world/gen/geom.ts';
import { readGovBuildings, simplifyRing, GOV_MIN_AREA, govKind } from '../map-build/lib/gov-buildings.ts';

// Optional <profiles.jsonl> <rays.jsonl> reuses exactly the same eligible source set.
// For paired audits supply the archived world and its matching building change log together.
const [output, profiles, rays, archivedWorld, archivedChanges] = process.argv.slice(2);
assert.equal(!!archivedWorld, !!archivedChanges);
if (profiles) assert.ok(rays?.endsWith('.jsonl') && resolve(profiles)!==resolve(rays));
const sourcePolygons = [], modelPolygons = [];
assert.ok(output?.endsWith('.json'), '請指定摘要輸出檔 <output.json>');
const mapFile = archivedWorld ?? 'public/map/range-a/world.json';
const changesFile = archivedChanges ?? 'data/osm/derived/building-changes-range-a.jsonl';
const base = 'data/gov/buildings/shp/01-SHP/b114';
assert.notEqual(resolve(output), resolve(mapFile));
const bytes = readFileSync(mapFile);
const { buildings, meta, landmarks } = JSON.parse(bytes);
const { origin, bounds, stats } = meta;
assert.equal(meta.area, 'range-a');
assert.equal(buildings.length, stats.buildings);

// 同 tools/map-build/build.ts 的 range-a 擴大讀取框，先篩 SHP 記錄，再逐外環檢查遊戲邊界。
const [x0, z1] = lonLatToWorld(120.61, 24.12, origin);
const [x1, z0] = lonLatToWorld(120.755, 24.21, origin);
const box = [origin.e + x0, origin.n - z1, origin.e + x1, origin.n - z0];
const records = readGovBuildings(base, box);
assert.equal(records.length, stats.govRecordsInRect, '建物圖版本或讀取範圍不符');
const rect = { minX: Math.max(x0, bounds[0]), minZ: Math.max(z0, bounds[1]),
  maxX: Math.min(x1, bounds[2]), maxZ: Math.min(z1, bounds[3]) };
const increment = (object, key) => { object[key] = (object[key] ?? 0) + 1; };
const round = (n) => +n.toFixed(6);
const decode = (r) => Array.from({ length: r.length / 2 }, (_, i) => [r[2*i] / QUANT, r[2*i+1] / QUANT]);
const quantize = (r) => r.map((p) => p.map((v) => Math.round(v * QUANT) / QUANT));

// 一筆來源可能先記橋下淨空，之後又裁切、拆分或移除。最終去向和全部事件分開計數。
const last = new Map(), events = {}, parents = new Map();
for (const line of readFileSync(changesFile, 'utf8').trim().split('\n')) {
  const event = JSON.parse(line);
  increment(events, event.reason);
  last.set(event.id, event);
  for (const child of event.children ?? []) parents.set(child, event.id);
}
assert.equal(events.clearance, stats.buildingsClippedOffRoad, '建物異動紀錄與地圖不同版');
assert.equal(parents.size, stats.buildingSplitParts ?? 0);

// 有洞的多邊形與多片建物都按淨面積加權，避免頂點多寡造成重心偏移。
function measure(polygons) {
  let area = 0, mx = 0, mz = 0;
  for (const rings of polygons) {
    for (const [i, ring] of rings.entries()) {
      const a = Math.abs(signedArea(ring)) * (i ? -1 : 1);
      const [x, z] = areaCentroid(ring);
      area += a;
      mx += x * a;
      mz += z * a;
    }
  }
  assert.ok(area > 0, '輪廓淨面積必須為正');
  return { area, x: mx / area, z: mz / area };
}

// 凸包各邊方向的最小面積旋轉外接矩形，長短邊不綁定世界座標軸。
function dimensions(points) {
  const sorted = points.slice().sort((a,b) => a[0]-b[0] || a[1]-b[1]);
  function half(sequence) {
    const q = [];
    for (const p of sequence) {
      while (q.length >= 2) {
        const a = q.at(-2), b = q.at(-1);
        if ((p[1]-a[1]) * (b[0]-a[0]) - (p[0]-a[0]) * (b[1]-a[1]) > 1e-9) break;
        q.pop();
      }
      q.push(p);
    }
    return q.slice(0,-1);
  }
  const hull = [...half(sorted), ...half(sorted.reverse())];
  let long = Infinity, short = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const [x, z] = hull[i], [u, v] = hull[(i + 1) % hull.length];
    const dx = u-x, dz = v-z, length = Math.hypot(dx,dz);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const [a, b] of hull) {
      const s = (a*dx + b*dz) / length, t = (b*dx - a*dz) / length;
      x0 = Math.min(x0,s); x1 = Math.max(x1,s);
      z0 = Math.min(z0,t); z1 = Math.max(z1,t);
    }
    const w = x1-x0, h = z1-z0;
    if (w*h < long*short) { long = Math.max(w,h); short = Math.min(w,h); }
  }
  return [long, short];
}

const world = { rows: buildings.length, government: 0, osm: 0, fill: 0, landmarks: landmarks.length,
  governmentChildren: 0, otherChildren: 0, exactOuterDuplicates: 0, skippedFill: stats.fillSkippedInGov ?? 0 };
const bySource = new Map(), seen = new Set();
let roundedArea = 0;
for (const b of buildings) {
  const key = b.rings[0].join(',');
  if (seen.has(key)) world.exactOuterDuplicates++;
  seen.add(key);
  increment(world, b.g === 1 ? 'government' : b.f === 1 ? 'fill' : 'osm');
  const source = b.id < 0 ? Math.floor(-b.id / 1024) : b.id;
  if (b.id < 0) {
    assert.equal(parents.get(b.id), source, '拆分 ID 與建置紀錄不符');
    increment(world, b.g ? 'governmentChildren' : 'otherChildren');
  }
  const rings = b.rings.map(decode);
  if (profiles) modelPolygons.push({id: b.g ? source : (b.f ? 'fill-' : 'osm-') + b.id, rings});
  if (!b.g) continue;
  // 實際擠出只對無內院的外環圓角。此面積不含一樓店面凹口、女兒牆及屋頂附加物。
  assert.ok(signedArea(rings[0]) > 0);
  const flags = b.c && sharpFlags(rings[0].length, b.c);
  roundedArea += rings.length > 1 ? measure([rings]).area : signedArea(roundCorners(rings[0], undefined, undefined, flags));
  if (!bySource.has(source)) bySource.set(source, []);
  bySource.get(source).push({ rings, height: b.h });
}
assert.equal(world.government, stats.govBuildingsFinal);
const sourceCount = bySource.size;
const counts = { recordsRead: records.length, inBounds: 0, tooSmall: 0, eligible: 0, matched: 0, splitSources: 0,
  missing: 0, noFloorCount: 0, ironFrameKnownFloors: 0, heightMismatch: 0,
  lossOver10Pct: 0, lossOver25Pct: 0, shiftOver1m: 0, shiftOver2m: 0, shiftOver5m: 0 };
const areas = { missing: 0, rawMatched: 0, simplifiedQuantized: 0, game: 0, roundedOuter: roundedArea };
const groups = {}, missingReasons = {}, top = [];
function observe(group, values) {
  const samples = groups[group] ??= {};
  for (const [key, value] of Object.entries(values)) {
    assert.ok(Number.isFinite(value), key);
    (samples[key] ??= []).push(value);
  }
}
for (const g of records) {
  const parts = g.parts.map((part) => {
    const raw = cleanRing(part.map(([e,n]) => [e-origin.e, origin.n-n]));
    return { raw, simple: simplifyRing(raw) };
  }).filter((p) => p.simple.length >= 3);
  const outer = parts.filter((p) => signedArea(p.simple) > 0);
  const inner = parts.filter((p) => signedArea(p.simple) < 0);
  for (const [k, part] of outer.entries()) {
    if (!inRect(interiorPoint(part.simple), rect)) continue;
    counts.inBounds++;
    if (signedArea(part.simple) < GOV_MIN_AREA) { counts.tooSmall++; continue; }
    counts.eligible++;
    const id = 8_000_000_000 + g.id * 64 + k;
    const rings = [part, ...inner.filter((p) => pointInPolygon(p.simple[0], part.simple))];
    const raw = rings.map((r) => r.raw);
    if (profiles) sourcePolygons.push({ id, rings: raw });
    const src = measure([raw]);
    const rows = bySource.get(id), event = last.get(id);
    if (!rows) {
      assert.ok(event && (event.afterM2 === 0 || event.reason === 'under-osm'), '缺少建物移除原因 ' + id);
      increment(missingReasons, event.reason);
      counts.missing++;
      areas.missing += src.area;
      continue;
    }
    bySource.delete(id);
    counts.matched++;
    if (rows.length > 1) counts.splitSources++;
    if (!g.floors) counts.noFloorCount++;
    else if (g.struct === '3') counts.ironFrameKnownFloors++;
    if (rows.some((b) => b.height !== Math.round(govKind(g).height * QUANT))) counts.heightMismatch++;
    const pre = measure([rings.map((r) => quantize(r.simple))]);
    const game = measure(rows.map((b) => b.rings));
    const reason = event?.reason ?? 'untouched';
    if (event?.beforeM2 !== undefined) {
      assert.ok(Math.abs(event.beforeM2 - pre.area) < 0.0011, '裁切前面積不符 ' + id);
      assert.ok(Math.abs(event.afterM2 - game.area) < 0.0011, '裁切後面積不符 ' + id);
    } else assert.ok(Math.abs(pre.area - game.area) < 0.0011, '未記錄的面積異動 ' + id);
    areas.rawMatched += src.area;
    areas.simplifiedQuantized += pre.area;
    areas.game += game.area;
    const [l, w] = dimensions(part.raw), [ll, ww] = dimensions(rows.flatMap((b) => b.rings[0]));
    const dx = game.x-src.x, dz = game.z-src.z;
    const shift = Math.hypot(dx, dz), ratio = game.area/src.area;
    const values = { centroidShiftM: shift, dxM: dx, dzM: dz, areaRatio: ratio, longRatio: ll/l, shortRatio: ww/w };
    observe('all', values);
    observe(reason, values);
    if (ratio < 0.9) counts.lossOver10Pct++;
    if (ratio < 0.75) counts.lossOver25Pct++;
    for (const n of [1,2,5]) if (shift > n) counts['shiftOver' + n + 'm']++;
    if (reason === 'clearance' && (top.length < 10 || shift > top.at(-1).centroidShiftM)) {
      top.push({ id, roadIds: event.roads, originalXZ: [round(src.x), round(src.z)], finalXZ: [round(game.x), round(game.z)],
        centroidShiftM: round(shift), areaRatio: round(ratio) });
      top.sort((a,b) => b.centroidShiftM - a.centroidShiftM || a.id - b.id);
      if (top.length > 10) top.pop();
    }
  }
}
assert.equal(bySource.size, 0, '有遊戲建物無法追溯至市府來源');
assert.equal(sourceCount, counts.matched);
assert.equal(counts.eligible, counts.matched + counts.missing);
assert.equal(counts.eligible - missingReasons['under-osm'], stats.govBuildings);
assert.equal(counts.heightMismatch, 0, '輸出高度不符合政府建物高度推估規則');
for (const [group, samples] of Object.entries(groups)) {
  const summary = { count: samples.areaRatio.length };
  for (const [key, values] of Object.entries(samples)) {
    values.sort((a,b) => a-b);
    summary[key] = Object.fromEntries([5,50,90,95,99].map((p) => ['p'+p, round(values[Math.floor((values.length-1)*p/100)])]));
  }
  groups[group] = summary;
}
const report = {
  builtAt: meta.builtAt, worldSha256: createHash('sha256').update(bytes).digest('hex'), origin, bounds,
  world, counts, missingReasons, matchedNetLossFraction: round(1 - areas.game/areas.rawMatched),
  matchedFraction: round(sourceCount/counts.eligible),
  areasM2: Object.fromEntries(Object.entries(areas).map(([k,v]) => [k, round(v)])),
  groups, largestClearanceCentroidShifts: top,
  selfCheck: { unmatchedGameSources: bySource.size, auditedChildren: parents.size, clearanceEvents: events.clearance,
    sourceCountsAndAreasVerified: true },
};
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, JSON.stringify(report, null, 2) + '\n');

if (profiles) {
  const { trace } = await import('./space-rays.mjs');
  trace(sourcePolygons, modelPolygons, profiles, rays);
}
