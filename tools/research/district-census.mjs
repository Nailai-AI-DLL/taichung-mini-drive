// node --import tsx tools/research/district-census.mjs <output.json> [source checkout]
// 同版圖資切換程式，將碰撞、廊下門面、道路和顯示數分開記錄。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const [out, root = '.'] = process.argv.slice(2);
assert(out);
const moduleOf = (path) => import(pathToFileURL(resolve(root, 'src', path + '.ts')));
const { fetchWorld } = await moduleOf('map/load');
const { buildChunk, buildingRgb, colliderMeshes, furnitureCollision } = await moduleOf('world/chunks');
const { centroid } = await moduleOf('world/gen/geom');
const { districtFacade, DISTRICT } = await moduleOf('world/gen/district');
const { sunkHolesOf } = await moduleOf('world/surface');
const { KIND } = await moduleOf('config/buildings');
const { furnitureShowFromSearch, setFurnitureShow } = await moduleOf('config/furniture');
setFurnitureShow(furnitureShowFromSearch(process.argv.includes('--scooters') ? '?scooters=on' : ''));
const world = await fetchWorld('range-a', {
  fetchFn: async (path) => new Response(readFileSync('public' + path)),
  initialTileRadius: Infinity,
});
const holes = sunkHolesOf(world.json.landmarks);
assert.equal(world.tiles.available.size, world.tiles.loaded.size);
const hash = () => createHash('sha256');
const parts = { collisions: hash(), furniture: hash(), fronts: hash(), roads: hash(), marks: hash() };
const inspectLand = process.argv.includes('--land');
const { extrudeBuilding, planBuildings } = await moduleOf('world/chunks');
const { MeshBuilder } = await moduleOf('world/gen/mesh');
const { FrontageIndex } = await moduleOf('world/gen/frontage');
const { extendBuildingSkirt } = await moduleOf('world/gen/terrain');
const doors = [];
if (inspectLand) {
  parts.closed = hash();
  parts.terrain = hash();
}
// 將民權路的兩面複本單獨還原為實牆，逐筆重建該格。所有其餘碰撞須能還原前一版雜湊。
function closeCopies(c) {
  const roads = c.roads.filter((r) => !r.elev?.some((y) => y > 0.05)).concat(c.frontageContext ?? []);
  const plans = planBuildings(c.buildings, new FrontageIndex(roads, c.buildings), world.elevation, c);
  const b = new MeshBuilder({ wall: true });
  for (const { bd, terrain, plan } of plans) {
    const start = b.vertexCount;
    if ([8023356992, 8023357056].includes(bd.id) && plan.walls.front) {
      const { roadId, bays, depth } = plan.walls.front;
      doors.push({ id: bd.id, roadId, bays, depth });
      plan.walls.front = undefined;
    }
    extrudeBuilding(b, bd, plan);
    extendBuildingSkirt(
      b.pos,
      start,
      b.vertexCount,
      terrain.maxY,
      Math.max(3, terrain.maxY - terrain.minY + 2.5),
      b.wall,
    );
  }
  return b.toArrays();
}
const total = {
  buildings: 0,
  physicalTriangles: 0,
  drawnTriangles: 0,
  propsTriangles: 0,
  fronts: 0,
  visibleFronts: 0,
  shopBays: 0,
  customColor: 0,
  landmarks: 0,
};
const groups = {};
const styles = Object.keys(DISTRICT);
function geometry(h, m) {
  h.update(JSON.stringify([m.position.length, m.index.length]));
  h.update(m.position).update(m.index);
}
for (const [key, c] of [...world.chunks.entries()].sort(([a], [b]) => a.localeCompare(b, 'en'))) {
  const m = buildChunk(c, false, world.elevation, holes, world.json.meta.bounds);
  for (const h of Object.values(parts)) h.update(key + '|');
  for (const item of colliderMeshes(m)) geometry(parts.collisions, item);
  if (inspectLand) {
    for (const item of colliderMeshes(m))
      geometry(parts.closed, key === '4,6' && item === m.buildings ? closeCopies(c) : item);
    geometry(parts.terrain, m.terrain);
    total.groundTriangles = (total.groundTriangles ?? 0) + m.ground.index.length / 3;
    total.groundBatches = (total.groundBatches ?? 0) + Number(!!m.ground.index.length);
  }
  parts.furniture.update(JSON.stringify(furnitureCollision(c, world.elevation)));
  for (const surface of [m.roadSurface, m.roadDeck, m.roadBarrier]) if (surface) geometry(parts.roads, surface);
  if (m.roadDeckCollision) parts.roads.update(m.roadDeckCollision);
  geometry(parts.marks, m.roadMarks);
  total.buildings += c.buildings.length;
  total.landmarks += m.landmarkSolids.length;
  total.physicalTriangles += m.buildings.index.length / 3;
  total.drawnTriangles += (m.buildingDrawIndex ?? m.buildings.index).length / 3;
  total.propsTriangles += m.roofProps.index.length / 3;
  total.visibleFronts += (m.visibleShops ?? m.shopfronts ?? []).length;
  for (const f of m.shopfronts ?? []) {
    total.fronts++;
    total.shopBays += f.bays;
    parts.fronts.update(JSON.stringify([f.id, f.roadId, f.a, f.b, f.bays, f.depth, f.openStart, f.openEnd]));
  }
  for (const b of c.buildings) {
    if (b.col) total.customColor++;
    const local = !b.col ? districtFacade(centroid(b.rings[0]), b.t, b.h, b.id, buildingRgb(b.id, b.t)) : undefined;
    const name = b.col ? 'named' : b.t > KIND.Commercial ? 'other' : styles[local?.style ?? 0];
    const g = (groups[name] ??= { count: 0, houses: 0, apartments: 0, shops: 0, towers: 0, colors: new Set() });
    g.count++;
    g.houses += +(b.t === KIND.House);
    g.apartments += +(b.t === KIND.Apartment);
    g.shops += +b.s;
    g.towers += +(b.h >= 32);
    g.colors.add((b.col ?? local?.color ?? buildingRgb(b.id, b.t)).join());
  }
}
for (const g of Object.values(groups)) g.colors = g.colors.size;
const hashes = Object.fromEntries(Object.entries(parts).map(([name, h]) => [name, h.digest('hex')]));
hashes.index = hash().update(readFileSync('public/map/range-a/index.json')).digest('hex');
writeFileSync(
  out,
  JSON.stringify(
    { tiles: world.tiles.loaded.size, chunks: world.chunks.size, hashes, total, groups, ...(inspectLand && { doors }) },
    null,
    2,
  ) + '\n',
);
console.log(total);
