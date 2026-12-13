// node --import tsx tests/e2e/front-passages.mjs <passage-review.json> <out.json>
// 在串流後的物理世界複驗。逐開間獨立卸載，檢查簷外至後牆、左右牆、簷底、橫招及同店繞行。
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import R from '@dimforge/rapier3d-compat';
import { RoadIndex } from '../../src/map/road-index.ts';
import { terrainSurface } from '../../src/world/gen/terrain.ts';
import { chunkKey } from '../../src/world/chunks.ts';
import { arcadeWorld } from './arcade-world.mjs';

const rows = JSON.parse(readFileSync(process.argv[2], 'utf8')).filter((r) => r.status === 'candidate');
const { w, pw, live, streamer } = await arcadeWorld();
const far = w.json.meta.bounds[2] + streamer.opts.unloadRadius + 2 * w.chunkSize;
const rotation = { x: 0, y: 0, z: 0, w: 1 };
const walker = new R.Capsule(0.55, 0.32);
const ground = new RoadIndex(w.roads.filter((r) => !r.layer && !r.elev));
const result = { tiles: w.tiles.loaded.size, entries: [], failures: [], unloaded: 0 };
const at = (x, z) => {
  const key = chunkKey(Math.floor(x / w.chunkSize), Math.floor(z / w.chunkSize));
  return { x, z, y: terrainSurface(w.chunks.get(key).rect, w.elevation).sampleY(x, z) + 0.9 };
};
function clearance({ x, z }) {
  return Math.min(...ground.near(x, z).map((h) => h.distance - h.way.width / 2));
}
function sweep(p, q) {
  const delta = { x: q.x - p.x, y: q.y - p.y, z: q.z - p.z };
  return pw.world.castShape(p, rotation, delta, walker, 0, 1, true);
}
function ray(p, dir, length) {
  return pw.world.castRay(new R.Ray(p, dir), length, true)?.timeOfImpact;
}
const round = (n) => +n.toFixed(4);
function inspect(row, entry) {
  const {
    cell,
    obstacle,
    host,
    bay,
    center: [x, z],
    normal: [nx, nz],
    startM,
    passageM,
  } = row;
  streamer.prepareLanding(x, z);
  pw.world.step();
  for (const key of [cell, obstacle]) assert(streamer.isReady(key, true), '未完成載入 ' + key);
  const fronts = live.get(cell).fronts.filter((f) => f.id === host);
  assert.equal(fronts.length, 1);
  const f = fronts[0];
  const header = f.passageHeaders?.[bay - 1];
  assert(header, '缺少橫招');
  const [hx, hz] = header.center,
    [ex, ez] = header.normal;
  assert.equal(
    ray({ x: hx + ex * 3, z: hz + ez * 3, y: header.y }, { x: -ex, y: 0, z: -ez }, 2.98),
    undefined,
    '橫招正面受阻',
  );
  const pos = (u, v) => at(x + nx * v - nz * u, z + nz * v + nx * u);
  const mid = pos(0, passageM / 2);
  const vertical = ray(mid, { x: 0, y: 1, z: 0 }, 4);
  assert(vertical && Math.abs(mid.y + vertical - (header.y - 0.25)) < 0.005, '簷底不連續');
  entry.height = round(vertical + 0.9);
  entry.width = 0;
  for (const side of [-1, 1]) {
    const distance = ray(mid, { x: -nz * side, y: 0, z: nx * side }, 1);
    assert(Math.abs(distance - 0.68) < 0.005, '未命中側牆 ' + distance);
    entry.width += round(distance);
  }
  const check = (line) => {
    for (const p of line) assert(clearance(p) >= 0.32, '車道餘裕不足');
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1],
        b = line[i];
      for (const [p, q] of [
        [a, b],
        [b, a],
      ]) {
        const hit = sweep(p, q);
        assert(!hit, '掃掠受阻 ' + R.ShapeType[hit?.collider.shapeType()] + ' ' + hit?.time_of_impact);
        entry.sweeps++;
      }
    }
  };
  for (const u of [0, -0.22, 0.22]) check([pos(u, startM), pos(u, -f.depth + 0.35)]);
  entry.alt = [];
  for (const [target, path] of Object.entries(f.entryRoutes ?? {})) {
    if (path.sourceId !== host || path.sourceBay !== bay - 1 || path.via !== 'sibling') continue;
    const points = path.points.map(([a, b]) => at(a, b));
    assert(Math.hypot(points[0].x - x - 1.5 * nx, points[0].z - z - 1.5 * nz) < 0.001);
    check(points);
    entry.alt.push(+target + 1);
  }
}
for (const row of rows) {
  const entry = { id: row.id, host: row.host, bay: row.bay, name: row.name, sweeps: 0 };
  result.entries.push(entry);
  try {
    inspect(row, entry);
  } catch (error) {
    result.failures.push({ ...entry, reason: error.message });
  }
  streamer.update(far, far, 0, false);
  assert.equal(live.size + streamer.loaded.size + pw.world.bodies.len() + pw.world.colliders.len(), 0, '卸載殘留');
  result.unloaded++;
}
pw.world.free();
writeFileSync(process.argv[3], JSON.stringify(result, null, 2) + '\n');
const { entries, ...summary } = result;
console.log({
  ...summary,
  count: entries.length,
  sweeps: entries.reduce((n, e) => n + e.sweeps, 0),
  alternate: entries.flatMap((e) => e.alt ?? []).length,
});
assert(entries.length > 0 && !result.failures.length);
