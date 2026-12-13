import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import R from '@dimforge/rapier3d-compat';
import { furnitureShowFromSearch, setFurnitureShow } from '../../src/config/furniture.ts';
import { fetchWorld } from '../../src/map/load.ts';
import { addStaticFurniture, addStaticRoadDeck, addStaticTrimesh, removeBody } from '../../src/physics/world.ts';
import { colliderMeshes, furnitureCollision } from '../../src/world/chunks.ts';
import { ChunkStreamer } from '../../src/world/streamer.ts';

export async function arcadeWorld() {
  const show = furnitureShowFromSearch('');
  setFurnitureShow(show);
  const w = await fetchWorld('range-a', {
    tiled: true,
    initialTileRadius: Infinity,
    fetchFn: async (url) => new Response(readFileSync(new URL('../../public' + url, import.meta.url))),
  });
  assert.ok(w.elevation && w.tiles, '需要分區圖資與 DTM');
  assert.deepEqual(w.tiles.loaded, w.tiles.available, '分區未全部載入');
  // 比照 WorldChunkManager 載入靜態碰撞，包含地形、橋面、建物及第二階段的街道物件。
  await R.init();
  const pw = { R, world: new R.World({ x: 0, y: 0, z: 0 }) };
  const live = new Map();
  const streamer = new ChunkStreamer(w, {
    onLoad(c, m) {
      assert.ok(!live.has(c.key), '重複載入 ' + c.key);
      const bodies = colliderMeshes(m).map((a) => addStaticTrimesh(pw, a.position, a.index));
      if (m.terrain?.index.length) bodies.push(addStaticRoadDeck(pw, m.terrain.position, m.terrain.index));
      if (m.roadDeck && m.roadDeckCollision?.length)
        bodies.push(addStaticRoadDeck(pw, m.roadDeck.position, m.roadDeckCollision));
      live.set(c.key, { bodies, fronts: m.shopfronts ?? [] });
    },
    onFurniture(c) {
      live.get(c.key).bodies.push(addStaticFurniture(pw, furnitureCollision(c, w.elevation)));
    },
    onUnload(c) {
      for (const body of live.get(c.key).bodies) removeBody(pw, body);
      live.delete(c.key);
    },
  });

  return { w, show, pw, live, streamer };
}
