// node tools/research/verify-wide-18.mjs wide-sources.json output.json
import assert from 'node:assert/strict';
import {readFileSync, writeFileSync} from 'node:fs';
const [input, output] = process.argv.slice(2);
const rows = JSON.parse(readFileSync(input,'utf8')).filter(r=>r.current?.consistent==='1' && r.nominal>=40);
assert.equal(new Set(rows.map(r=>r.id)).size,139);
assert.equal(rows.length,139);
const targets = rows.filter(r=>[97822,100158].includes(r.id));
assert.equal(targets.length,2);
const span = ([a,b])=>b-a;
const median = a=>a.sort((x,y)=>x-y)[1];
const checks = targets.map(t=>{
  assert.deepEqual(t.sections.map(s=>s.d),[-6,0,6]);
  const stations = t.sections.map(s=>{
    const roads = Object.entries(s.ways).map(([osmId,w])=>({osmId,name:w.name,kind:w.kind,asphalt:w.ap}));
    const {reference,street} = s;
    if (t.id===100158) {
      const parking = roads.find(w=>w.osmId==='863656658');
      assert.equal(parking?.kind,'service');
      assert.ok(parking.asphalt.length && parking.asphalt.every(([a,b])=>b<street[0] || a>street[1]));
    } else assert.ok(roads.filter(w=>w.name===t.road).length>=4);
    const delta = span(street)-span(reference);
    assert.ok(Math.abs(delta)<=2, t.road+' station '+s.d);
    return {offset:s.d, reference,street,delta,roads,medians:s.med};
  });
  return {id:t.id,road:t.road,rasterDelta:+t.current.delta,vectorDelta:median(stations.map(s=>span(s.street)))-median(stations.map(s=>span(s.reference))),stations};
});
writeFileSync(output,JSON.stringify({comparable:rows.length,checks},null,2)+'\n');
