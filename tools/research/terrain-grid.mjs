// node --import tsx tools/research/terrain-grid.mjs [輸出.json] [public/map] [每公尺取樣數]
// 取 [-3,2] 格內等距子格中心。垂直切所有柏油三角形，取最高層，排除被別幅覆蓋的低面。
// 臺灣大道二段依地面道路實際三角形足跡分類，另列最高層來源。未計高架、路緣或路面漆。
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchWorld } from '../../src/map/load.ts';
import { applyWorldTile, chunkTileKey, parseTileKey } from '../../src/map/tiles.ts';
import { buildChunk } from '../../src/world/chunks.ts';
import { terrainSurface } from '../../src/world/gen/terrain.ts';

const [output, root='public/map', density='4'] = process.argv.slice(2);
const scale = Number(density), cx = -3, cz = 2, target = '臺灣大道二段';
assert(Number.isInteger(scale) && scale >= 1 && scale <= 8);
const world = await fetchWorld('range-a', {
  initialTileRadius: 0, baseUrl:'/', envMapUrl:'', search:'',
  fetchFn: async url => {
    assert(url.startsWith('/map/'));
    return new Response(readFileSync(join(root,url.slice(5))));
  },
});
const {tiles, elevation, chunkSize} = world;
assert(tiles && elevation);
const keys = [];
for (let i=cx-1; i<=cx+1; i++) for (let j=cz-1; j<=cz+1; j++) {
  keys.push(i+','+j);
  const k = chunkTileKey(i,j,chunkSize,tiles.tileSize);
  if (!tiles.available.has(k) || tiles.loaded.has(k)) continue;
  applyWorldTile(world, await tiles.fetchTile(...parseTileKey(k)), tiles.tileSize);
  tiles.loaded.add(k);
}
const rect = world.chunks.get(cx+','+cz).rect;
const surface = terrainSurface(rect,elevation);
const side = scale*chunkSize, count = side*side;
const top = new Float64Array(count).fill(-Infinity), byRoad = new Float64Array(count).fill(-Infinity);
const owner = new Int32Array(count), onTarget = new Uint8Array(count), roads = [null];
const X = i => rect.minX + (i+0.5)/scale, Z = j => rect.minZ + (j+0.5)/scale;

// 在 XZ 投影中計算重心座標，再以同樣權重內插 Y。共邊重複命中只保留最大值。
function paint({position:p,index}, road=0) {
  const layer = road ? byRoad : top;
  for (let k=0; k<index.length; k+=3) {
    const a=3*index[k], b=3*index[k+1], c=3*index[k+2];
    const x=p[a], z=p[a+2], u=p[b]-x, v=p[b+2]-z, w=p[c]-x, h=p[c+2]-z;
    const det = u*h-v*w;
    if (Math.abs(det)<1e-10) continue;
    const i0=Math.max(0,Math.ceil((x+Math.min(0,u,w)-rect.minX)*scale-0.5));
    const i1=Math.min(side-1,Math.floor((x+Math.max(0,u,w)-rect.minX)*scale-0.5));
    const j0=Math.max(0,Math.ceil((z+Math.min(0,v,h)-rect.minZ)*scale-0.5));
    const j1=Math.min(side-1,Math.floor((z+Math.max(0,v,h)-rect.minZ)*scale-0.5));
    for (let j=j0; j<=j1; j++) for (let i=i0; i<=i1; i++) {
      const dx=X(i)-x, dz=Z(j)-z;
      const s=(dx*h-dz*w)/det, t=(u*dz-v*dx)/det;
      if (s < -1e-9 || t < -1e-9 || s+t > 1+1e-9) continue;
      const n=j*side+i, y=p[a+1]*(1-s-t)+s*p[b+1]+t*p[c+1];
      if (road && roads[road].name===target) onTarget[n]=1;
      if (y>layer[n]) {
        layer[n]=y;
        if (road) owner[n]=road;
      }
    }
  }
}

for (const key of keys) {
  const chunk = world.chunks.get(key);
  if (!chunk) continue;
  const src = {...chunk, areas:[], waterways:[], buildings:[], landmarks:[]};
  paint(buildChunk(src,false,elevation).roadSurface);
  for (const r of chunk.roads) {
    if (r.elev?.some(h=>h>0.05)) continue;
    const street = {strips:[],crosswalks:[],medians:[],junctions:[]};
    const mesh = buildChunk({...src,roads:[r],street},false,elevation).roadSurface;
    paint(mesh,roads.push({osmId:r.osmId,name:r.name,sourceChunk:key})-1);
  }
}
const stats = () => ({pavedSamples:0, over2cm:0, worst:null});
const all=stats(), avenue=stats(), other=stats();
for (let n=0; n<count; n++) {
  if (!Number.isFinite(top[n])) continue;
  const x=X(n%side), z=Z(Math.floor(n/side)), ground=surface.sampleY(x,z);
  const delta = ground-top[n];
  for (const s of [all, onTarget[n] ? avenue : other]) {
    s.pavedSamples++;
    if (delta>0.02) s.over2cm++;
    if (!s.worst || delta>s.worst.deltaM) {
      const source = Math.abs(byRoad[n]-top[n])<1e-5 ? roads[owner[n]] : '路口或補面';
      s.worst={x,z,terrainY:ground,asphaltY:top[n],deltaM:delta,onTarget:!!onTarget[n],source};
    }
  }
}
assert(avenue.pavedSamples > 0, '格內未找到目標路段，請檢查地圖或路名');
for (const s of [all,avenue,other]) {
  s.areaOver2cmM2=s.over2cm/(scale*scale);
  s.percentOver2cm=s.pavedSamples ? 100*s.over2cm/s.pavedSamples : null;
}
const result = {chunk:[cx,cz],rect,sourceChunks:keys,stepM:1/scale,gridSamples:count,target,all,avenue,other};
const json = JSON.stringify(result, (k,v)=>typeof v==='number'?+v.toFixed(6):v, 2);
if (output) writeFileSync(output,json+'\n');
console.log(json);
