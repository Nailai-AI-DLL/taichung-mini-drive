// node --import tsx tests/e2e/stepped-portals.mjs
import assert from 'node:assert/strict';
import R from '@dimforge/rapier3d-compat';
import { arcadeWorld } from './arcade-world.mjs';
import { signature } from '../../src/world/gen/entry-routes.ts';
import { passagesAt } from '../../src/world/gen/front-passage.ts';
import { terrainSurface } from '../../src/world/gen/terrain.ts';
const {w,pw,streamer,live} = await arcadeWorld();
import { RoadIndex } from '../../src/map/road-index.ts';
const ground = new RoadIndex(w.roads.filter(r=>!r.layer && !r.elev));
const key = '7,8';
const rule = passagesAt.get(key).find(r=>r.stepped);
const terrain = terrainSurface(w.chunks.get(key).rect,w.elevation);
streamer.prepareLanding(1928,2051);
pw.world.step();
const walker = new R.Capsule(0.55,0.32);
let sweeps = 0;
for (const {front,bay} of rule.targets) {
  const f = live.get(key).fronts.find(f=>signature(f)===front);
  assert.ok(f,front);
  const [nx,nz] = f.normal;
  const pos = (u,v) => {
    const t = (bay+0.5)/f.bays;
    const x = f.a[0]+(f.b[0]-f.a[0])*t+nx*v-nz*u;
    const z = f.a[1]+(f.b[1]-f.a[1])*t+nz*v+nx*u;
    return {x,z,y:terrain.sampleY(x,z)+0.9};
  };
  for (const u of [0,-0.22,0.22]) {
    const a=pos(u,1.5), b=pos(u,-f.depth+0.35);
    for (const p of [a,b]) {
      const gap = Math.min(...ground.near(p.x,p.z).map(h=>h.distance-h.way.width/2));
      assert.ok(gap>=0.32,`${f.id} clearance ${gap}`);
    }
    for (const [p,q] of [[a,b],[b,a]]) {
      const v = {x:q.x-p.x,y:q.y-p.y,z:q.z-p.z};
      const hit = pw.world.castShape(p,{x:0,y:0,z:0,w:1},v,walker,0,1,true);
      assert.ok(!hit,`${f.id} bay ${bay} offset ${u} hit ${hit?.time_of_impact}`);
      sweeps++;
    }
  }
}
assert.equal(sweeps,36);
console.log({sweeps});
pw.world.free();
