import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const read=p=>JSON.parse(readFileSync(p,'utf8'));
const {riverSpans}=read('public/map/range-a/elevation.json');
const {roads}=read('public/map/range-a/index.json');
const routes=riverSpans.map(([a,b,c,d,half])=>{
  const way=roads.find(r=>r.pts[0]===a*10 && r.pts[1]===b*10 && r.pts.at(-2)===c*10 && r.pts.at(-1)===d*10);
  const distance=Math.hypot(c-a,d-b),dx=(c-a)/distance,dz=(d-b)/distance;
  const lane=Math.min(1.6,half/2);
  return {id:way.osmId,name:way.name,x:a+6*dx-lane*dz,z:b+6*dz+lane*dx,dx,dz,distance};
});
assert.equal(new Set(routes.map(r=>r.id)).size,6);
writeFileSync('docs/qa/taichung-20/river-routes.json',JSON.stringify(routes,null,2)+'\n');
