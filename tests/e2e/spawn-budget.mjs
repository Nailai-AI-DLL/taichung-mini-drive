// node --import tsx tests/e2e/spawn-budget.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fetchWorld } from '../../src/map/load.ts';
import { ChunkStreamer } from '../../src/world/streamer.ts';
import { addStaticTrimesh, addStaticFurniture, addStaticRoadDeck, removeBody } from '../../src/physics/world.ts';
import { colliderMeshes, furnitureCollision } from '../../src/world/chunks.ts';
import R from '@dimforge/rapier3d-compat';
await R.init();
async function probe(initialTileRadius) {
  let bytes = 0;
  const fetchFn = async (url) => {
    const data = readFileSync('public' + url);
    if (url.includes('tiles/')) bytes += data.byteLength;
    return new Response(data);
  };
  const w = await fetchWorld('range-a', { fetchFn, initialTileRadius });
  const { x, z } = w.json.spawn;
  const pw = { R, world: new R.World({ x: 0, y: 0, z: 0 }) };
  const live = new Map(),
    keys = [],
    h = createHash('sha256');
  const s = new ChunkStreamer(w, {
    onLoad(c, m) {
      assert(m.terrain?.index.length && m.buildings.index.length);
      const b = colliderMeshes(m).map((a) => {
        h.update(a.position).update(a.index);
        return addStaticTrimesh(pw, a.position, a.index);
      });
      h.update(m.terrain.position).update(m.terrain.index);
      b.push(addStaticRoadDeck(pw, m.terrain.position, m.terrain.index));
      if (m.roadDeckCollision?.length) {
        h.update(m.roadDeck.position).update(m.roadDeckCollision);
        b.push(addStaticRoadDeck(pw, m.roadDeck.position, m.roadDeckCollision));
      }
      live.set(c.key, b);
    },
    onFurniture(c) {
      const a = furnitureCollision(c, w.elevation);
      h.update(JSON.stringify(a));
      live.get(c.key).push(addStaticFurniture(pw, a));
      keys.push(c.key);
    },
    onUnload(c) {
      for (const b of live.get(c.key)) removeBody(pw, b);
      live.delete(c.key);
    },
  });
  s.loadAll(x, z);
  assert(keys.length === 45 && keys.every((k) => s.isReady(k, true)));
  const report = {
    tiles: w.tiles.loaded.size,
    bytes,
    chunks: live.size,
    colliders: pw.world.colliders.len(),
    bodies: pw.world.bodies.len(),
    hash: h.digest('hex'),
  };
  s.update(99999, 99999, 0, false);
  assert(live.size === 0 && pw.world.colliders.len() === 0 && pw.world.bodies.len() === 0);
  pw.world.free();
  return report;
}
const result = { before: await probe(1500), after: await probe() };
console.log(JSON.stringify(result, null, 2));
assert.equal(result.before.hash, result.after.hash);
assert(result.after.bytes < result.before.bytes && result.after.tiles < result.before.tiles);
assert.equal(result.after.colliders, result.before.colliders);
assert.equal(result.after.bodies, result.before.bodies);
