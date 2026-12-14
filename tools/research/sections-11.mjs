// node tools/research/sections-11.mjs <新版量測目錄> [輸出檔]
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const [current, output='docs/qa/taichung-11/sections.js'] = process.argv.slice(2);
assert(current);
const base = 'docs/qa/taichung-10-2026-12-13/sections';
const focus = [3061, 8128, 130045, 12068];
function table(folder, file) {
  const [header, ...lines] = readFileSync(join(folder,file),'utf8').trim().split(/\r?\n/);
  const keys=header.split(',');
  return lines.map(line => {
    const values = line.split(',');
    assert.equal(values.length,keys.length);
    return Object.fromEntries(keys.map((key,i) => [key,values[i].replace(/^"|"$/g,'')]));
  });
}
function measure(folder) {
  const roads = table(folder,'current.csv').filter(r=>r.consistent==='1');
  const sides = table(folder,'spacing.csv');
  const marked = sides.filter(r=>r.category==='same' && Math.abs(+r.faceDiff)>2 && Math.abs(+r.gapDiff)<1);
  const over = roads.filter(r=>Math.abs(+r.delta)>2);
  const targets = focus.map(id=>{
    const road = roads.find(r=>+r.r0002_id===id);
    const cross = ['left','right'].map(direction=>{
      const side = sides.find(s=>+s.id===id && s.direction===direction);
      const value = k => side[k]==='' ? null : +side[k];
      return {ref:value('refEdge'), game:value('gameEdge'), refWall:value('refFace'),
        wall:value('gameFace'), match:side.category==='same', id:side.gameId};
    });
    return {id,name:road.road, width:+road.street_span, ref:+road.gov_span, shift:+road.centre_delta,cross};
  });
  return {roads, over, marked, targets};
}
const a=measure(base), b=measure(current);
const ids = r=>r.map(x=>+x.r0002_id).sort((a,b)=>a-b);
assert.deepEqual(ids(a.roads),ids(b.roads));
const fixed = ids(a.over).filter(id=>!ids(b.over).includes(id));
const newErrors = ids(b.over).filter(id=>!ids(a.over).includes(id));
const summary = v=>({n:v.roads.length,over:v.over.length,masked:v.marked.length,targets:v.targets});
const data={before:summary(a),after:summary(b),fixed,newErrors};
writeFileSync(output,'const streets11 = '+JSON.stringify(data,null,2)+';\n');
console.log({fixed,newErrors,masked:b.marked.length});
