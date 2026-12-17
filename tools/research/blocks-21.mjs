// Geometry in decimetres. A block here is a fixed 250 m sample cell, not a parcel.
import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const w=read('public/map/range-a/world.json');
const industrial=new Set(read('data/osm/raw/range-a/range-a_area.json').elements
  .filter(e=>e.type==='way' && ['warehouse','industrial','factory'].includes(e.tags?.building)).map(e=>e.id));
const kinds=['generic','house','apartment','commercial','school','temple','low','public'];
const groups={},cells=new Map(), industrialIds=new Set();
function area(p){
  let a=0;
  for(let i=0,j=p.length-2;i<p.length;j=i,i+=2)a+=p[j]*p[i+1]-p[i]*p[j+1];
  return Math.abs(a)/200;
}
for(const b of w.buildings){
  const [p,...holes]=b.rings;
  const footprint=area(p)-holes.reduce((sum,h)=>sum+area(h),0);
  const height=b.h/10;
  assert(footprint>0 && height>0 && kinds[b.t]);
  const tagged=!b.g && industrial.has(b.id);
  if(tagged)industrialIds.add(b.id);
  const category=tagged?'industrial':b.s?'shop':kinds[b.t];
  const g=groups[category]??={heights:[],areas:[],floors:[]};
  g.heights.push(height);g.areas.push(footprint);g.floors.push(Math.max(1,Math.round(height/3.2)));
  let x=0,z=0;
  for(let i=0;i<p.length;i+=2){x+=p[i];z+=p[i+1]}
  const key=[Math.floor(x*2/p.length/2500),Math.floor(z*2/p.length/2500)].join(',');
  const cell=cells.get(key)??{n:0,sum:0,shops:0};
  cell.n++;cell.sum+=footprint;cell.shops+=Number(!!b.s);cells.set(key,cell);
}
const summary={builtAt:w.meta.builtAt,records:w.buildings.length,cells:cells.size,groups:{}};
for(const [k,g] of Object.entries(groups)){
  const row=summary.groups[k]={n:g.heights.length};
  for(const [field,values] of Object.entries(g)){
    values.sort((a,b)=>a-b);
    row[field]=[.1,.5,.9].map(q=>+values[Math.floor(q*(values.length-1))].toFixed(2));
  }
}
const save=(file,data)=>writeFileSync('docs/qa/taichung-21/'+file,data);
save('inventory.json',JSON.stringify(summary,null,2)+'\n');
save('cells.csv','cx,cz,records,footprintM2,shopFlags\n'+[...cells].sort().map(([k,v])=>[k,v.n,v.sum.toFixed(2),v.shops].join(',')).join('\n')+'\n');
console.table(summary.groups);
// Store only explicitly tagged OSM way IDs. Never infer industrial use from floor count.
writeFileSync('src/world/gen/industrial-ways.json',JSON.stringify([...industrialIds].sort((a,b)=>a-b),null,2)+'\n');
