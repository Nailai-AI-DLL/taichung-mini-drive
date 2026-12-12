// node --import tsx tests/e2e/arcade-seams.mjs [結果.json]
// 掃描實際分區圖資。每個跨格共有壁都獨立降落、雙向掃掠與卸載，不沿用前一處碰撞。
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import R from '@dimforge/rapier3d-compat';
import { furnitureShowFromSearch, setFurnitureShow } from '../../src/config/furniture.ts';
import { fetchWorld } from '../../src/map/load.ts';
import { applyWorldTile, chunkTileKey, parseTileKey, unloadWorldTile } from '../../src/map/tiles.ts';
import { addStaticFurniture, addStaticRoadDeck, addStaticTrimesh, removeBody } from '../../src/physics/world.ts';
import { colliderMeshes, furnitureCollision, planBuildings } from '../../src/world/chunks.ts';
import { FrontageIndex } from '../../src/world/gen/frontage.ts';
import { terrainSurface } from '../../src/world/gen/terrain.ts';
import { ChunkStreamer } from '../../src/world/streamer.ts';

const out = process.argv[2];
const show = furnitureShowFromSearch('');
setFurnitureShow(show);
const w = await fetchWorld('range-a', {
  tiled: true, initialTileRadius: Infinity,
  fetchFn: async url => new Response(readFileSync(new URL('../../public' + url, import.meta.url))),
});
assert.ok(w.elevation && w.tiles, '需要分區圖資與 DTM');
assert.deepEqual(w.tiles.loaded, w.tiles.available, '分區未全部載入');
const result = {
  tiles: w.tiles.loaded.size, show, fronts: 0, pairs: 0, crossChunk: 0, crossTile: 0, sweeps: 0, clear: 0,
  sealed: 0, reloaded: 0, unloaded: 0, failures: [],
};

// 先以和 buildChunk 一致的道路、48 棟預算及高程產生候選。雙端由各自的格子獨立回報。
const endpoints = new Map();
for (const c of w.chunks.values()) {
  if (!c.buildings.length) continue;
  const roads = c.roads.filter(r => !r.elev?.some(y => y > 0.05));
  const index = new FrontageIndex(roads.concat(c.frontageContext ?? []), c.buildings);
  planBuildings(c.buildings, index, w.elevation, c);
  result.fronts += index.shopfronts.length;
  const tile = chunkTileKey(c.cx, c.cz, w.chunkSize, w.tiles.tileSize);
  for (const f of index.shopfronts) {
    for (const [flag, point] of [['openStart', f.a], ['openEnd', f.b]]) {
      if (!f[flag]) continue;
      const key = point.join(',');
      if (!endpoints.has(key)) endpoints.set(key, []);
      endpoints.get(key).push({ chunk: c.key, tile, id: f.id, flag });
    }
  }
}

// 比照 WorldChunkManager 載入靜態碰撞，包含地形、橋面、建物及第二階段的街道物件。
await R.init();
const pw = { R, world: new R.World({ x: 0, y: 0, z: 0 }) };
const live = new Map();
const streamer = new ChunkStreamer(w, {
  onLoad(c, m) {
    assert.ok(!live.has(c.key), '重複載入 ' + c.key);
    const bodies = colliderMeshes(m).map(a => addStaticTrimesh(pw, a.position, a.index));
    if (m.terrain?.index.length) bodies.push(addStaticRoadDeck(pw, m.terrain.position, m.terrain.index));
    if (m.roadDeck && m.roadDeckCollision?.length) bodies.push(addStaticRoadDeck(pw, m.roadDeck.position, m.roadDeckCollision));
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

// 在各自騎樓深度的一半、距共有壁 60 cm 的位置取樣，使用高 1.70 m、直徑 60 cm 的直立膠囊。
const walker = new R.Capsule(0.55, 0.30);
const rotation = { x: 0, y: 0, z: 0, w: 1 };
function sample({ chunk, id, flag }, key) {
  assert.ok(streamer.isReady(chunk, true), '格子或街道物件未生成 ' + chunk);
  const { fronts, bodies } = live.get(chunk);
  const f = fronts.find(f => f.id === id && f[flag]);
  assert.ok(f && bodies[0]?.numColliders(), '缺少門面開口或建物碰撞 ' + id);
  const point = flag === 'openEnd' ? f.b : f.a;
  assert.equal(point.join(','), key, '實際生成的開口位置不同');
  const d = flag === 'openEnd' ? -0.60 : 0.60;
  const [nx, nz] = f.normal;
  const x = point[0] - nz * d - nx * f.depth / 2;
  const z = point[1] + nx * d - nz * f.depth / 2;
  const y = terrainSurface(w.chunks.get(chunk).rect, w.elevation).sampleY(x, z) + 0.90;
  return { x, y, z };
}

const far = w.json.meta.bounds[2] + streamer.opts.unloadRadius + 2 * w.chunkSize;
for (const [key, pair] of endpoints) {
  if (pair.length !== 2 || pair[0].flag === pair[1].flag) {
    result.failures.push({ key, pair, reason: '共有壁未雙向配對' });
    continue;
  }
  result.pairs++;
  if (pair[0].chunk === pair[1].chunk) continue;
  result.crossChunk++;
  const crossTile = pair[0].tile !== pair[1].tile;
  if (crossTile) result.crossTile++;
  const land = () => {
    streamer.prepareLanding(...key.split(',').map(Number));
    pw.world.step();
  };
  const sweep = (p, q) => pw.world.castShape(p, rotation, { x: q.x-p.x, y: q.y-p.y, z: q.z-p.z }, walker, 0, 1, true);
  try {
    land();
    const [a, b] = pair.map(side => sample(side, key));
    for (const [p, q] of [[a, b], [b, a]]) {
      const hit = sweep(p, q);
      result.sweeps++;
      if (hit) result.failures.push({
        key, pair, reason: '穿越共有壁時撞到物件', from: p, to: q,
        shape: R.ShapeType[hit.collider.shapeType()], toi: hit.time_of_impact,
      });
      else result.clear++;
    }
    if (crossTile) {
      // 分別卸載左右磚。留在場上的鄰棟必須恢復實牆，載回後同一條路徑恢復雙向通行。
      for (const [drop, keep, from, to] of [[pair[0], pair[1], b, a], [pair[1], pair[0], a, b]]) {
        const [tx, tz] = parseTileKey(drop.tile);
        const tile = await w.tiles.fetchTile(tx, tz);
        const old = pair.flatMap(side => live.get(side.chunk).bodies.filter(Boolean));
        w.tiles.loaded.delete(drop.tile);
        streamer.invalidateChunks(unloadWorldTile(w, tx, tz, w.tiles.tileSize));
        try {
          land();
          assert.ok(old.every(body => !body.isValid()), '舊碰撞未移除');
          assert.ok(!live.get(drop.chunk)?.fronts.length, '缺磚仍有店面');
          const remaining = live.get(keep.chunk).fronts.find(f => f.id === keep.id);
          assert.ok(remaining && !remaining[keep.flag], '鄰棟仍開單側門');
          assert.ok(sweep(from, to), '鄰棟未恢復實牆碰撞');
          result.sealed++;
        } finally {
          const touched = applyWorldTile(w, tile, w.tiles.tileSize);
          w.tiles.loaded.add(drop.tile);
          streamer.invalidateChunks(touched);
          land();
        }
        assert.deepEqual(pair.map(side => sample(side, key)), [a, b]);
        assert.ok(!sweep(a, b) && !sweep(b, a), '載回後雙向通行失敗');
        result.reloaded++;
      }
    }
  } catch (error) {
    result.failures.push({ key, pair, reason: error.message });
  }
  streamer.update(far, far, 0, false);
  const retained = { live: live.size, loaded: streamer.loaded.size, bodies: pw.world.bodies.len(), colliders: pw.world.colliders.len() };
  if (Object.values(retained).some(Boolean)) {
    result.failures.push({ key, pair, reason: '卸載後仍有格子或碰撞', retained });
    break;
  }
  result.unloaded++;
}
pw.world.free();
if (!result.crossChunk) result.failures.push({ reason: '未找到跨格騎樓，無法驗證' });
if (!result.crossTile) result.failures.push({ reason: '未找到跨磚騎樓，無法驗證' });
const json = JSON.stringify(result, null, 2);
if (out) {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, json + '\n');
}
console.log(json);
if (result.failures.length || result.clear !== 2 * result.crossChunk || result.unloaded !== result.crossChunk) process.exitCode = 1;
