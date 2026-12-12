// node --import tsx tools/research/service-overlap.mjs <spacing.csv> <rays.jsonl> <output.csv>
// 逐筆覆核中站 gameGap < −0.5 m 的同棟及異棟配對。只報剖線長度，不能解讀為全街侵入面積。
import assert from 'node:assert/strict';
import { readFileSync as read, writeFileSync as write } from 'node:fs';
import { join } from 'node:path';
import { fetchWorld } from '../../src/map/load.ts';
import { buildChunk } from '../../src/world/chunks.ts';
import { cuts } from './space-rays.mjs';
import { hit, interval, merge } from './mesh-cuts.mjs';
import R from '@dimforge/rapier3d-compat';
import { addStaticTrimesh } from '../../src/physics/world.ts';
import { DEFAULT_PARAMS } from '../../src/vehicle/params.ts';

const [csv, profiles, output] = process.argv.slice(2);
assert(output, '需要 spacing.csv、rays.jsonl 和輸出 CSV');
const [header, ...lines] = read(csv, 'utf8').trim().split(/\r?\n/);
// A previous service-overlap.csv fixes the cohort even after the source building no longer overlaps.
const fields = header.replaceAll('"','').split(',');
const fixed = fields.includes('osmId');
const selected = [];
for (const line of lines) {
  // street-space quotes text fields, escaping a literal quote by doubling it.
  const vals = [...(line+',').matchAll(/("(?:[^"]|"")*"|[^,]*),/g)]
    .map(m => m[1].startsWith('"') ? m[1].slice(1,-1).replaceAll('""','"') : m[1]);
  assert.equal(vals.length, fields.length);
  const r = Object.fromEntries(fields.map((k,i) => [k, vals[i]]));
  if (fixed || (['same','different'].includes(r.category) && +r.gameGap < -0.5)) selected.push(r);
}
const ids = new Set(selected.map(r => +r.id)), mid = new Map();
for (const line of read(profiles,'utf8').trim().split('\n')) {
  const p = JSON.parse(line);
  if (ids.has(+p.id)) mid.set(+p.id, p);
}
const samples = selected.map(r => {
  const p = mid.get(+r.id), m = p.samples.find(s => +s.ds === 0);
  assert(Math.hypot(m.x-r.x,m.z-r.z) < 0.001);
  const sign = r.direction === 'left' ? 1 : -1;
  const side = ([a,b]) => sign === 1 ? [a,b] : [-b,-a];
  const [lo, hi] = fixed ? [0,0] : m.gameBuildings.filter(b => String(b[2]) === r.gameId).map(side)
    .find(b => Math.abs(b[0]-r.gameFace) < 0.001);
  return {r, x:m.x, z:m.z, dx:p.dx, dz:p.dz, u:sign*p.dz, v:-sign*p.dx, lo, hi, buildings:[], asphalt:[], walls:[], ways:new Map()};
});

const game = process.env.GAME ?? 'public/map';
const w = await fetchWorld('range-a', {
  fetchFn: async url => new Response(read(join(game, url.slice(5)))),
  initialTileRadius: Infinity,
});
assert.equal(w.tiles.loaded.size, w.tiles.available.size);
assert.ok(w.elevation);
await R.init();
const physics = { R, world:new R.World({x:0,y:0,z:0}) };
const body = new R.Cuboid(...DEFAULT_PARAMS.halfExtents);

// Compare two straight 12 m paths on the same bearing and at the vehicle reset height.
// This tests static building surfaces only. A sweep wholly inside a hollow mesh can miss.
function sweep(q, offset) {
  if (!Number.isFinite(offset)) return null;
  const {dx,dz}=q;
  function at(d) {
    const x=q.x+offset*q.u+dx*d, z=q.z+offset*q.v+dz*d;
    return {x,y:w.elevation.sampleY(x,z)+0.9,z};
  }
  const a=at(-6), b=at(6), angle=Math.atan2(-dz,dx);
  const rotation={x:0,y:Math.sin(angle/2),z:0,w:Math.cos(angle/2)};
  const contact=physics.world.castShape(a,rotation,{x:b.x-a.x,y:b.y-a.y,z:b.z-a.z},body,0,1,true);
  return Number(!!contact);
}

// 用相同街景與鄰樓生成整格。切出垂直剖線後，在地表上 1 m 取最近外牆，保留轉角與凹口影響。
// 地表高度在三角形交線的兩端取樣、線性內插。這是牆面覆核，並非物理引擎射線測試。
function walls(q, {position:p, index}) {
  for (let i=0; i<index.length; i+=3) {
    const cuts = [];
    for (let k=0; k<3; k++) {
      const a=index[i+k]*3, b=index[i+(k+1)%3]*3;
      const s=(p[a]-q.x)*q.v-(p[a+2]-q.z)*q.u, t=(p[b]-q.x)*q.v-(p[b+2]-q.z)*q.u;
      if ((s>=0)===(t>=0)) continue;
      const at = j => p[a+j]+s/(s-t)*(p[b+j]-p[a+j]);
      const x=at(0), z=at(2);
      cuts.push([(x-q.x)*q.u+(z-q.z)*q.v, at(1)-(w.elevation?.sampleY(x,z) ?? 0)-1]);
    }
    if (cuts.length !== 2) continue;
    const [[a,y],[b,z]] = cuts;
    if ((y>=0)===(z>=0)) continue;
    const x = a+y/(y-z)*(b-a);
    if (x>=0 && x<=60) q.walls.push(x);
  }
}
function overlap(q, intervals) {
  return merge(intervals).reduce((n,[a,b]) => n+Math.max(0, Math.min(b,q.hi)-Math.max(a,q.lo)),0);
}
for (const c of w.chunks.values()) {
  const near = samples.filter(q => c.rect.maxX>q.x-100 && c.rect.minX<q.x+100 &&
    c.rect.maxZ>q.z-100 && c.rect.minZ<q.z+100);
  if (!near.length) continue;
  const m = buildChunk(c,false,w.elevation,[],w.json.meta.bounds);
  if (m.buildings.index.length) addStaticTrimesh(physics,m.buildings.position,m.buildings.index);
  for (const q of near) {
    interval(q,m.roadSurface,q.asphalt);
    walls(q,m.buildings);
    if (fixed) for (const b of c.buildings) {
      q.buildings.push(...cuts(b.rings,q.x,q.z,-q.v,q.u));
    }
  }
  for (const r of c.roads) {
    if (r.elev?.some(h => h>0.05)) continue;
    const one = buildChunk({...c, roads:[r], buildings:[], areas:[], waterways:[], landmarks:[],
      street:{junctions:[],strips:[],crosswalks:[],medians:[]},
    },false,w.elevation,[],w.json.meta.bounds);
    for (const q of near) {
      const h=[];
      interval(q,one.roadSurface,h);
      if (fixed ? +q.r.osmId!==r.osmId || !h.length : !overlap(q,h)) continue;
      const e = q.ways.get(r.osmId) ?? {kind:r.highway, axis:[], spans:[]};
      e.spans.push(...h);
      for (let i=1; i<r.pts.length; i++) {
        const x=hit(q,...r.pts[i-1],...r.pts[i]);
        if (Math.abs(x)<60) e.axis.push(x);
      }
      q.ways.set(r.osmId,e);
    }
  }
}
physics.world.step();
const names = ['id','road','x','z','direction','category','gameId','gameGap','footStart','footEnd',
  'asphaltOverlap','wallAt1m','asphaltPastWall','osmId','highway','axisOffset','ownOverlap',
  'axisInFootprint','gameAxisHit','referenceAxisHit'];
const table = [fixed ? ['id','road','osmId','axisBefore','axisAfter','overlapBefore','overlapAfter',
  'axisInsideBefore','axisInsideAfter','hitBefore','hitAfter','referenceHitAfter'] : names];
for (const q of samples) {
  const { r }=q, ap=merge(q.asphalt);
  const wall = q.walls.length ? Math.min(...q.walls) : null;
  const past = wall===null ? null : (ap.find(([a,b])=>a<=wall && b>=wall)?.[1] ?? wall)-wall;
  const ways = [...q.ways];
  if (fixed) {
    assert.equal(ways.length,1,'缺少原道路 '+r.id);
    const way=ways[0][1], offset=way.axis.sort((a,b)=>Math.abs(a)-Math.abs(b))[0];
    assert.ok(Number.isFinite(offset),'缺少中心線 '+r.id);
    const spans=merge(way.spans), buildings=merge(q.buildings);
    const inside=buildings.some(([a,b])=>a<offset && offset<b);
    let overlap=0;
    for(const [l,h] of spans) for(const [a,b] of buildings) overlap+=Math.max(0,Math.min(h,b)-Math.max(l,a));
    table.push([r.id,r.road,r.osmId,r.axisOffset,offset,r.ownOverlap,overlap,r.axisInFootprint,Number(inside),
      r.gameAxisHit,sweep(q,offset),sweep(q,0)]);
    continue;
  }
  if (!ways.length) ways.push([null,{axis:[],spans:[]}]);
  for (const [id,w] of ways) {
    const offset = w.axis.sort((a,b)=>Math.abs(a)-Math.abs(b))[0];
    table.push([...names.slice(0,8).map(k=>r[k]),q.lo,q.hi,overlap(q,ap),wall,past,id,w.kind,
      offset,overlap(q,w.spans),offset==null?null:Number(offset>q.lo && offset<q.hi),sweep(q,offset),sweep(q,0)]);
  }
}
physics.world.free();
const cell = v => v==null ? '' : typeof v === 'number' ? +v.toFixed(4) : '"'+String(v).replaceAll('"','""')+'"';
write(output,'\ufeff'+table.map(row=>row.map(cell).join(',')).join('\n')+'\n');
console.log(samples.length,'個斷面側，逐路列出', table.length-1, '筆');
