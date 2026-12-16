import {GridElevationSampler} from '../../src/world/surface.ts'
import fs from 'node:fs'
const read=k=>JSON.parse(fs.readFileSync('public/map/range-a/'+k+'.json'))
const g=read('elevation');g.heights=g.heights.map(x=>x/g.quant)
const a=new GridElevationSampler({...g,riverSpans:[]}),b=new GridElevationSampler(g)
const span=new Set(JSON.parse(fs.readFileSync('docs/qa/taichung-20/river-routes.json')).map(r=>r.id))
const diff=(x,z)=>b.sampleY(x,z)-a.sampleY(x,z)
let other=[],homes=[]
const w=read('world')
for(const r of w.roads){
 if(span.has(r.osmId))continue
 let m=0
 for(let i=2;i<r.pts.length;i+=2){
 const [x,z,u,v]=r.pts.slice(i-2,i+2).map(x=>x/10)
 let n=Math.ceil(Math.hypot(u-x,v-z)/3)
 for(let j=0;j<=n;j++)m=Math.max(m,diff(x+(u-x)*j/n,z+(v-z)*j/n))
 }
 if(m>.01)other.push([r.osmId,r.name,m])
}
for(const r of w.buildings){
 const pts=r.rings[0]
 let m=0
 for(let i=0;i<pts.length;i+=2)m=Math.max(m,diff(pts[i]/10,pts[i+1]/10))
 if(m>.01)homes.push([r.id,m])
}
console.log(other.length,other.sort((a,b)=>b[2]-a[2]).slice(0,3),homes.length,homes.sort((a,b)=>b[1]-a[1]).slice(0,3))
if(other.length || homes.some(([,height])=>height>0.1)) throw Error('Review off-span terrain changes')
