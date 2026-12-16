// Sample modeled terrain-following bridges. Interior XY crossings are candidates only.
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {GridElevationSampler} from '../../src/world/surface.ts';

const root=process.argv[2] ?? 'public/map/range-a';
const read=name=>JSON.parse(readFileSync(root+'/'+name+'.json'));
const {roads}=read('index'), g=read('elevation');
const dtm=new GridElevationSampler({...g,heights:g.heights.map(v=>v/g.quant)});
const rows=readFileSync('docs/qa/taichung-19/structures.csv','utf8').trim().split('\n').slice(1);
const segments=[];
for(const r of roads) for(let i=2;i<r.pts.length;i+=2){
  const [x,z,u,v]=r.pts.slice(i-2,i+2).map(n=>n/10);
  const length=Math.hypot(u-x,v-z);
  if(length) segments.push({r,x,z,dx:u-x,dz:v-z,length});
}
const report=rows.map(line=>{
  const [id,name,way]=line.split(',');
  const span=segments.filter(s=>s.r.osmId===+way);
  assert(span.length && span.every(s=>!s.r.layer&&!s.r.elev));
  const crossings=new Set(), samples=[];
  let distance=0;
  for(const {x,z,dx,dz,length} of span){
    for(const s of segments){
      if(s.r.osmId===+way)continue;
      const det=dx*s.dz-dz*s.dx;
      if(Math.abs(det)<1e-6)continue;
      const t=((s.x-x)*s.dz-(s.z-z)*s.dx)/det;
      const u=((s.x-x)*dz-(s.z-z)*dx)/det;
      if(t>0&&t<1&&u>0&&u<1)crossings.add(s.r.osmId);
    }
    const n=Math.ceil(length/2);
    for(let i=samples.length?1:0;i<=n;i++){
      const t=i/n;
      samples.push({d:distance+length*t,y:dtm.sampleY(x+t*dx,z+t*dz)});
    }
    distance+=length;
  }
  const first=samples[0].y,last=samples.at(-1).y;
  const residual=samples.map(s=>s.y-first-(last-first)*s.d/distance);
  const grade=Math.max(...samples.slice(1).map((s,i)=>100*Math.abs(s.y-samples[i].y)/(s.d-samples[i].d)));
  return {id:+id,name,way:+way,length:distance,first,last,maxGradePct:grade,sag:Math.max(0,-Math.min(...residual)),rise:Math.max(...residual),crossings:[...crossings],samples};
});
assert.equal(new Set(report.map(r=>r.id)).size,31);
writeFileSync(process.argv[3]??'docs/qa/taichung-20/bridges.json',JSON.stringify(report,(_,x)=>typeof x==='number'?+x.toFixed(4):x,2)+'\n');
console.table(report.sort((a,b)=>b.sag-a.sag).filter((r,i)=>i<6||r.crossings.length).map(({name,length,sag,maxGradePct,crossings})=>({name,length,sag,maxGradePct,crossings})));
