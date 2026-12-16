import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {GridElevationSampler} from '../../src/world/surface.ts';
import {terrainSurface} from '../../src/world/gen/terrain.ts';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const root='public/map/range-a/';
const g=read(root+'elevation.json');
const size=read(root+'index.json').meta.chunkSize;
function sample(riverSpans){
  const dtm=new GridElevationSampler({...g,riverSpans,heights:g.heights.map(v=>v/g.quant)});
  const cache=new Map();
  return (x,z)=>{
    const minX=Math.floor(x/size)*size,minZ=Math.floor(z/size)*size,key=minX+','+minZ;
    if(!cache.has(key)) cache.set(key,terrainSurface({minX,minZ,maxX:minX+size,maxZ:minZ+size},dtm));
    return cache.get(key).sampleY(x,z);
  };
}
const fields=[sample([]),sample(g.riverSpans)];
const results=read('docs/qa/taichung-20/river-routes.json').map(({name,x,z,dx,dz,distance})=>{
  const n=Math.ceil(distance*2);
  const measurements=fields.map(field=>{
    const y=Array.from({length:n+1},(_,i)=>field(x+dx*(i*distance/n-6),z+dz*(i*distance/n-6)));
    const sag=Math.max(...y.map((h,i)=>y[0]+(y[n]-y[0])*i/n-h));
    const grade=Math.max(...y.slice(1).map((h,i)=>100*Math.abs(h-y[i])*n/distance));
    return {sag,grade,start:y[0],end:y[n]};
  });
  return {name,before:measurements[0],after:measurements[1]};
});
console.table(results.map(r=>[r.name,r.before.sag,r.after.sag,r.before.grade,r.after.grade]));
assert(results.length===6 && results.every(r=>r.after.sag<r.before.sag));
writeFileSync('docs/qa/taichung-20/mesh.json',JSON.stringify(results,null,2)+'\n');
