// node --import tsx tools/research/check-deck-height.mjs
import assert from 'node:assert/strict';
import R from '@dimforge/rapier3d-compat';
import { readFileSync as read } from 'node:fs';
import { fetchWorld } from '../../src/map/load.ts';
import { WorldSurface } from '../../src/world/surface.ts';
import { RoadIndex } from '../../src/map/road-index.ts';
import { Traffic } from '../../src/traffic/traffic.ts';
import { buildChunk } from '../../src/world/chunks.ts';
const w = await fetchWorld('range-a', {
  fetchFn: async (u) => new Response(read('public' + u)),
  initialTileRadius: -1,
});
const surface = new WorldSurface(w, new RoadIndex(w.roads), w.elevation),
  x = -527.6,
  z = -3679.9;
const traffic = new Traffic(w.roads, undefined, undefined, (x, z) => surface.terrainY(x, z));
await R.init();
const pw = new R.World({ x: 0, y: 0, z: 0 }),
  m = buildChunk(w.chunks.get('-3,-15'), false, w.elevation);
pw.createCollider(R.ColliderDesc.trimesh(m.roadDeck.position, m.roadDeckCollision));
pw.step();
const list = [];
function add({ x, y, z }, before, id, lane, s) {
  const h = pw.castRay(new R.Ray({ x, y: y + 1, z }, { x: 0, y: -1, z: 0 }), 2, true);
  const deck = y + 1 - h.timeOfImpact;
  list.push({
    x,
    z,
    before,
    after: y,
    deck,
    id,
    lane,
    s,
    oldError: Math.abs(deck - before - 0.03),
    newError: Math.abs(deck - y - 0.03),
  });
}
const hit = surface.roadIndex.nearest(x, z, 400, 0);
assert.equal(hit.way.osmId, 667428330);
const anchor = (i) => surface.terrainY(...hit.way.bridge[i].anchor);
const oldY = anchor(hit.segment) + (anchor(hit.segment + 1) - anchor(hit.segment)) * hit.fraction + hit.y;
add(surface.snapToRoad({ x, z, y: 0 }, [0, -1]), oldY, hit.way.osmId, 'R', 0);
for (const id of [667428330, 667428331]) {
  const way = w.roads.findIndex((r) => r.osmId === id),
    r = w.roads[way],
    from = id === 667428330 ? r.elev.length - 2 : 0;
  const h = (i) => r.elev[i] + surface.terrainY(...r.bridge[i].anchor),
    a = h(from),
    b = h(from + 1),
    p = r.points,
    i = 2 * from,
    len = Math.hypot(p[i] - p[i + 2], p[i + 1] - p[i + 3]);
  for (const lane of [-3, 0, 3])
    for (const s of [1, 3, 4])
      add(traffic.target({ way, from, s, lane, dir: 1 }), a + ((b - a) * s) / len, id, lane, s);
}
assert.equal(list.length, 19);
assert(list.every(({ newError }) => newError < 0.001));
console.log(
  JSON.stringify(
    { oldMax: Math.max(...list.map((r) => r.oldError)), newMax: Math.max(...list.map((r) => r.newError)), list },
    null,
    2,
  ),
);
pw.free();
