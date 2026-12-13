// node --import tsx tests/e2e/minquan-doors.mjs <result.json>
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import R from '@dimforge/rapier3d-compat';
import { SHOP_HEAD } from '../../src/world/gen/frontage.ts';
import { terrainSurface } from '../../src/world/gen/terrain.ts';
import { arcadeWorld } from './arcade-world.mjs';

const { w, pw, live, streamer } = await arcadeWorld();
const far = w.json.meta.bounds[2] + streamer.opts.unloadRadius + 2 * w.chunkSize;
const rotation = { x: 0, y: 0, z: 0, w: 1 };
const walker = new R.Capsule(0.55, 0.32);
const cell = '4,6';
const surface = terrainSurface(w.chunks.get(cell).rect, w.elevation);
const pos = (x, z) => ({ x, z, y: surface.sampleY(x, z) + 0.9 });
const result = { tiles: w.tiles.loaded.size, sweeps: 0, unloads: 0, checks: [] };
for (let pass = 1; pass <= 2; pass++) {
  for (const [id, z] of [
    [8023138880, 1591.45],
    [8023138944, 1586.4],
  ]) {
    streamer.prepareLanding(1054, z);
    pw.world.step();
    assert(streamer.isReady(cell, true));
    const [f, ...other] = live.get(cell).fronts.filter((f) => f.id === id);
    assert(f && !other.length && f.roadId === 898487486 && f.bays === 1 && f.depth === 1.75);
    for (const off of [-0.22, 0, 0.22]) {
      const start = pos(1055.2, z + off),
        end = pos(1051.78, z + off);
      for (const [a, b] of [
        [start, end],
        [end, start],
      ]) {
        const hit = pw.world.castShape(a, rotation, { x: b.x - a.x, y: b.y - a.y, z: 0 }, walker, 0, 1, true);
        assert(!hit, '入口受阻 ' + id + ' ' + off);
        result.sweeps++;
      }
    }
    const wall = pw.world.castRay(new R.Ray(pos(1054, z), { x: -1, y: 0, z: 0 }), 5, true)?.timeOfImpact;
    assert(Math.abs(wall - 3.05) < 0.005, '後牆缺失 ' + wall);
    const ceiling = pw.world.castRay(new R.Ray(pos(1051.78, z), { x: 0, y: 1, z: 0 }), 4, true)?.timeOfImpact;
    assert(
      Math.abs(pos(1051.78, z).y + ceiling - f.baseY - SHOP_HEAD) < 0.005 && ceiling + 0.9 > 2.15,
      '簷下高度異常 ' + ceiling,
    );
    result.checks.push({ pass, id, z, wallX: +(1054 - wall).toFixed(3), clearance: +(ceiling + 0.9).toFixed(3) });
    streamer.update(far, far, 0, false);
    assert.equal(live.size + streamer.loaded.size + pw.world.bodies.len() + pw.world.colliders.len(), 0, '卸載殘留');
    result.unloads++;
  }
}
pw.world.free();
writeFileSync(process.argv[2], JSON.stringify(result, null, 2) + '\n');
console.log(result);
