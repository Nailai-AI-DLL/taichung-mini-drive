// node --max-old-space-size=4608 --import tsx tools/research/plan-passages.mjs <out>
// 只讀 10A 的受阻開間、市府 b114 和對應分區。不將未完成雙向掃掠的候選直接寫回遊戲。
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchWorld } from '../../src/map/load.ts';
import { chunkTileKey } from '../../src/map/tiles.ts';
import { FrontageIndex } from '../../src/world/gen/frontage.ts';
import { planBuildings, chunkKey } from '../../src/world/chunks.ts';
import { signature } from '../../src/world/gen/entry-routes.ts';
import { cutPassage, matchPassages, passageKey } from '../../src/world/gen/front-passage.ts';
import { RoadIndex } from '../../src/map/road-index.ts';
import { readGovBuildings } from '../map-build/lib/gov-buildings.ts';
import { lonLatToWorld } from '../../src/map/projection.ts';
import { sectionBaselines } from './section-baselines.mjs';

const out = process.argv[2];
assert(out);
const base = sectionBaselines['10A'];
const [header, ...lines] = readFileSync(join(base.path, 'setback-entries.csv'), 'utf8').trim().split(/\r?\n/);
const entries = lines.map((line) => {
  const values = line.split(',');
  return Object.fromEntries(header.split(',').map((key, i) => [key, values[i]]));
});
assert.equal(entries.length, base.entries[2]);
const w = await fetchWorld('range-a', {
  tiled: true,
  fetchFn: async (url) => new Response(readFileSync('public' + url)),
  initialTileRadius: Infinity,
});
assert.deepEqual(w.tiles.loaded, w.tiles.available);
const ground = new RoadIndex(w.roads.filter((r) => !r.layer && !r.elev));
const { origin, stats } = w.json.meta;
const [x0, z1] = lonLatToWorld(120.61, 24.12, origin),
  [x1, z0] = lonLatToWorld(120.755, 24.21, origin);
const source = (id) => Math.floor((id - 8_000_000_000) / 64);
const ids = new Set(entries.map((e) => source(+e.hit)));
function sourceRecords() {
  const records = readGovBuildings('data/gov/buildings/shp/01-SHP/b114', [
    origin.e + x0,
    origin.n - z1,
    origin.e + x1,
    origin.n - z0,
  ]);
  assert.equal(records.length, stats.govRecordsInRect);
  return new Map(
    records.filter((g) => ids.has(g.id)).map(({ id, struct, type, floors }) => [id, { id, struct, type, floors }]),
  );
}
const gov = sourceRecords();
const host = (e) => chunkKey(+e.cx, +e.cz),
  obstacle = (e) => e.obstacleChunk.replace('/', ',');
const keys = new Set(entries.flatMap((e) => [host(e), obstacle(e)]));
const cells = new Map();
for (const key of keys) {
  const c = w.chunks.get(key);
  const roads = c.roads.filter((r) => !r.elev?.some((y) => y > 0.05));
  const index = new FrontageIndex(roads.concat(c.frontageContext ?? []), c.buildings);
  const plans = planBuildings(c.buildings, index, w.elevation);
  const tile = chunkTileKey(c.cx, c.cz, w.chunkSize, w.tiles.tileSize);
  cells.set(key, { tile, plans, fronts: index.shopfronts });
}
const rules = new Map();
const round = (v) => +v.toFixed(4);
function inspect(e, row) {
  const a = cells.get(host(e)),
    b = cells.get(obstacle(e));
  const selected = b.plans.filter((p) => p.bd.id === +e.hit && p.bd.t === 6 && p.bd.h === 2.9);
  if (selected.length !== 1) return 'otherBuilding';
  const { bd, terrain, plan } = selected[0];
  const g = gov.get(source(bd.id));
  row.gov = g;
  if (g?.struct !== '3' || g.floors !== 1 || bd.col || bd.s || bd.rings.length !== 1) return 'otherStructure';
  if (a.tile !== b.tile) return 'otherTile';
  const bay = +e.bay - 1;
  const fronts = a.fronts.filter((f) => f.id === +e.building && f.roadId === +e.roadId && f.bays === +e.bays);
  if (fronts.length !== 1) return 'ambiguous';
  const f = fronts[0];
  const [nx, nz] = f.normal;
  const u = (Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]) * (bay + 0.5)) / f.bays;
  const x = f.a[0] - nz * u,
    z = f.a[1] + nx * u;
  assert(Math.hypot(x - e.x, z - e.z) < 0.001);
  const ring = plan.walls.rings[0];
  const passage = cutPassage(ring, f, bay);
  if (!passage) return 'walls';
  if (terrain.maxY - terrain.minY > 0.8 || Math.abs(terrain.maxY - f.baseY) > 0.31) return 'slope';
  // 中山路三段 19 巷的窄路肩從簷外 20 cm 起步，其他維持 36 cm，整條道路檢查另有膠囊半徑的路緣餘裕。拒絕鄰路與路口的車道內起步。
  const d = Math.max(0.7, passage.depth + (bd.id === 8041944256 ? 0.20 : 0.36));
  const near = ground.near(x + nx * d, z + nz * d);
  const approach = near.find((h) => h.way.osmId === f.roadId && (h.x - x) * nx + (h.z - z) * nz > d);
  if (!approach) return 'road';
  const clearance = Math.min(...near.map((h) => h.distance - h.way.width / 2));
  Object.assign(row, {
    name: approach.way.name,
    startM: round(d),
    roadGapM: round(clearance),
    passageM: round(passage.depth),
    normal: [nx, nz],
    center: [x, z],
  });
  if (clearance < 0.32) return 'curb';
  const rule = rules.get(bd.id) ?? {
    id: bd.id,
    cell: obstacle(e),
    shopCell: host(e),
    ring: passageKey(ring),
    targets: [],
  };
  if (rule.cell !== obstacle(e) || rule.shopCell !== host(e)) return 'otherCell';
  const next = { ...rule, targets: [...rule.targets, { front: signature(f), bay }] };
  if (!matchPassages(next, bd, ring, terrain.maxY, a.fronts)) return 'overlap';
  rules.set(bd.id, next);
  return 'candidate';
}
const result = entries.map((e) => {
  const row = { id: +e.hit, host: +e.building, bay: +e.bay, cell: host(e), obstacle: obstacle(e), kind: e.reason };
  row.status = inspect(e, row);
  return row;
});
mkdirSync(out, { recursive: true });
for (const [file, items] of [
  ['passage-review', result],
  ['front-passages', [...rules.values()]],
]) {
  writeFileSync(join(out, file + '.json'), JSON.stringify(items, null, 2) + '\n');
}
console.log(Object.fromEntries([...Map.groupBy(result, (r) => r.status)].map(([k, v]) => [k, v.length])), rules.size);
