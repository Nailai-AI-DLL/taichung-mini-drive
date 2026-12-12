// Node 22, built-ins only.
// node building-delta.mjs <old-snapshot> <repo> <out> [baseline-dir] [6C-2|7C|8A]
// Old snapshot: map/range-a/world.json + derived/building-changes-range-a.jsonl.
// New snapshot: public/map/range-a/world.json + data/osm/derived/{building-changes,section-profiles}-range-a.*
import { isDeepStrictEqual } from 'node:util';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [oldRoot,repo,out,base,version] = process.argv.slice(2);
assert(oldRoot && repo && out && (!version || ['6C-2','7C','8A'].includes(version)),
  'Usage: node building-delta.mjs <old-snapshot> <repo> <out> [baseline-dir] [6C-2|7C|8A]');
const baseline = base ?? join(repo,'docs/qa/space-fixes-2026-12-12');
const eight = version==='8A';
const seven = version==='7C';
const followup = eight || seven || version==='6C-2' || existsSync(join(baseline,'setback-followup.csv'));
const read = p => readFileSync(p,'utf8');
const sha = s => createHash('sha256').update(s).digest('hex');
const derived = root => existsSync(join(root,'derived')) ? join(root,'derived') : join(root,'data/osm/derived');
const map = root => join(root,existsSync(join(root,'map/range-a/world.json')) ? 'map' : 'public/map','range-a/world.json');
const geo = read(join(derived(repo),'section-profiles-range-a.json'));
const allWays = JSON.parse(geo), allIDs = new Set(allWays.map(e=>e.osmId));
const priorGeo = followup ? read(join(baseline,'sections.json')) : '[]';
const priorWays = new Map(JSON.parse(priorGeo).map(w=>[w.osmId,w]));
const ruleKey = r=>r.osmId+'@'+r.start.join('/');
const keys = list=>list.flatMap(w=>w.rules.map(ruleKey));
const priorRules = new Map([...priorWays.values()].flatMap(w=>w.rules.map(r=>[ruleKey(r),r])));
const priorKeys = new Set(priorRules.keys());
const currentKeys = new Set(keys(allWays));
assert.equal(priorKeys.size,eight ? 270 : seven ? 230 : followup ? 47 : 0);
assert.equal(currentKeys.size,keys(allWays).length,'duplicate profile key');
for(const key of priorKeys)assert(currentKeys.has(key),'missing prior profile '+key);
// A new rule can cover a different block of an already split OSM way.
const ways = allWays.map(w=>({...w,rules:w.rules.filter(r=>!priorKeys.has(ruleKey(r)) || (eight && !isDeepStrictEqual(priorRules.get(ruleKey(r)), r)))})).filter(w=>w.rules.length);
const wayIDs = new Set(ways.map(e=>e.osmId));
const same = (a,b) => a.length === b.length && a.every((q,i)=>q===b[i]);
const point = (p,i) => [p[2*i]/10,p[2*i+1]/10];
const find = (p,[x,z]) => p.findIndex((a,i)=>i%2===0 && a===x && p[i+1]===z);
const sections = ways.flatMap(({osmId,before,after,rules})=>rules.map(rule=>{
  const a = find(before.pts,rule.start), b = find(before.pts,rule.end);
  assert(a>=0 && b>a && rule.osmId===osmId);
  const changed = after.find(r=>same(r.pts.slice(0,2),rule.start) && same(r.pts.slice(-2),rule.end));
  assert(changed && same(rule.after,[changed.width,changed.sidewalk]));
  const old = priorWays.get(osmId)?.after.find(r=>same(r.pts.slice(0,2),rule.start) && same(r.pts.slice(-2),rule.end))
    ?? {...before,pts:before.pts.slice(a,b+2)};
  return {key:ruleKey(rule),osmId,name:rule.name,refs:rule.refs,old,changed,
    start:rule.start,end:rule.end,sources:new Set(),original:new Set()};
}));
const revised = sections.filter(s=>priorKeys.has(s.key)).length;
assert.equal(sections.length,followup ? currentKeys.size-priorKeys.size+revised : 47);
function parseCsv(text){
  const [head,...lines] = text.trim().split(/\r?\n/);
  const columns = head.split(',');
  return lines.map(line=>{
    const values = [...(line+',').matchAll(/("(?:[^"]|"")*"|[^,]*),/g)]
      .map(m=>m[1].startsWith('"')?m[1].slice(1,-1).replaceAll('""','"'):m[1]);
    assert.equal(values.length,columns.length);
    return Object.fromEntries(columns.map((k,i)=>[k,values[i]]));
  });
}
const sideKey = r=>r.id+'/'+r.direction;
const casesText = read(join(baseline,followup?'setback-followup.csv':'setback-review.csv'));
const areaText = followup ? read(join(baseline,'building-setbacks.csv')) : '';
const areas = new Map(followup ? parseCsv(areaText).map(r=>[sideKey(r),r]) : []);
if(followup)assert.equal(areas.size,eight ? 287 : seven ? 472 : 526);
const candidates = parseCsv(casesText).filter(r=>!followup || r.newMasked==='1');
if (eight) {
  // 永春東七路右側在 8A 重現，採用當版實測的來源面積，避免漏列新納入的第 279 側。
  const restored = parseCsv(read(join(baseline,'building-sources.csv'))).find(r=>r.sourceId==='8011515584');
  assert.equal(restored.status,'restored');
  const row = {id:'17236', direction:'right', road:'永春東七路', newGameId:restored.sourceId,
    osmIds:restored.newRoads, status:'matched'};
  areas.set(sideKey(row),restored);
  candidates.push(row);
}
const sides = candidates.map(r=>{
  const area = areas.get(sideKey(r));
  if(followup)assert(area && area.sourceId===r.newGameId && r.status==='matched' && +area.newM2>0,
    'invalid historical source or area '+sideKey(r));
  const building = +(followup ? r.newGameId : r.building);
  const baselineArea = +(followup ? area.newM2 : r.afterM2);
  const roads = r.osmIds.split(/\s+/).map(Number);
  const targets = sections.filter(s=>s.refs.includes(+r.id) && roads.includes(s.osmId));
  for (const s of targets) s.original.add(building);
  return {id:+r.id,direction:r.direction,road:r.road,building,baselineArea,roads,targets:targets.map(t=>t.key)};
});
assert.equal(new Set(sides.map(sideKey)).size,sides.length);
assert.equal(sides.length,eight ? 279 : seven ? 287 : followup ? 472 : 526);
const original = new Set(sides.map(t=>t.building)), targeted = new Set(sides.filter(t=>t.targets.length).map(t=>t.building));

// The log can include several events for a source, including clearance then water or place-sign removal.
function audit(root) {
  const data = read(join(derived(root),'building-changes-range-a.jsonl'));
  const events = new Map(), children = new Map();
  for (const line of data.trim().split(/\r?\n/)) {
    const e=JSON.parse(line);
    for (const child of e.children??[]) {
      assert.equal(Math.floor(-child/1024),e.id,'invalid child ID');
      children.set(child,e.id);
    }
    const id=e.id<0?Math.floor(-e.id/1024):e.id;
    if (id<8e9 || id>=9e9) continue;
    const rec=events.get(id)??{roads:[],reasons:[]};
    rec.reasons.push(e.reason);
    for (const road of e.roads??[]) if(!rec.roads.includes(road))rec.roads.push(road);
    events.set(id,rec);
  }
  return {events,children,auditHash:sha(data)};
}
const oldLog=audit(oldRoot), newLog=audit(repo);
const linked = new Set();
for(const log of [oldLog,newLog])for(const [id,t] of log.events)if(t.roads.some(x=>wayIDs.has(x)))linked.add(id);

// Exact area in 0.005 m² units. World coordinates are integer decimetres, not TM2 coordinates.
function twiceArea(q) {
  assert(q.length>=6 && q.length%2===0);
  let sum=0;
  for(let i=0,j=q.length-2;i<q.length;j=i,i+=2)sum+=q[j]*q[i+1]-q[i]*q[j+1];
  assert(Number.isSafeInteger(sum));
  return Math.abs(sum);
}
function snapshot(root,log,isCurrent) {
  const raw=readFileSync(map(root));
  const {meta,buildings,roads}=JSON.parse(raw);
  if (isCurrent || followup) {
    assert.equal(meta.stats.profiledSections,isCurrent ? currentKeys.size : priorKeys.size,'world.json 仍是舊版或與 section-profiles 不符');
    assert.equal(meta.stats.sectionProfiles,isCurrent ? allWays.length : priorWays.size);
  }
  const keyed=new Map(), gov=new Map(), geometry=new Map();
  let pieces=0, holes=0, net=0, splitChildren=0;
  for(const b of buildings) {
    if(b.g!==1)continue;
    const id=b.id<0?Math.floor(-b.id/1024):b.id;
    if(b.id<0) {
      assert.equal(log.children.get(b.id),id,'split lineage mismatch '+b.id);
      splitChildren++;
    }
    const area=b.rings.reduce((s,r,i)=>s+(i?-1:1)*twiceArea(r),0);
    assert(area>0 && !keyed.has(b.id));
    keyed.set(b.id,area);
    gov.set(id,(gov.get(id)??0)+area);
    if(linked.has(id)) {
      if(!geometry.has(id))geometry.set(id,[]);
      geometry.get(id).push(b.rings[0]);
    }
    holes+=b.rings.length-1;
    net+=area;
    pieces++;
  }
  assert.equal(meta.stats.govBuildingsFinal,pieces);
  const serialized = new Map();
  for(const r of roads)if(allIDs.has(r.osmId)){
    const a=serialized.get(r.osmId)??[];a.push(r);serialized.set(r.osmId,a);
  }
  const roadMismatch=[];
  for(const way of allWays){
    const list=serialized.get(way.osmId)??[];
    const expected=isCurrent ? way.after : priorWays.get(way.osmId)?.after ?? [way.before];
    for(const r of expected) if(!list.some(t=>same(t.pts,r.pts)&&t.width===r.width&&t.sidewalk===r.sidewalk))
      roadMismatch.push(way.osmId);
  }
  assert(!roadMismatch.length,'profile audit geometry mismatch '+roadMismatch.join(','));
  return {gov,keyed,geometry,origin:meta.origin,summary:{builtAt:meta.builtAt,sha256:sha(raw),auditSha256:log.auditHash,
    gameRows:buildings.length,govRows:pieces,splitChildren,govSources:gov.size,holes,netM2:net/200}};
}
const old=snapshot(oldRoot,oldLog,false), current=snapshot(repo,newLog,true);
assert.deepEqual(old.origin,current.origin);
const all=new Set([...old.gov.keys(),...current.gov.keys()]);
for(const id of original)assert(old.gov.has(id),'missing old source '+id);
for(const r of sides)assert(Math.abs(r.baselineArea-old.gov.get(r.building)/200)<.0011,'wrong baseline '+r.building);

// OSM IDs span multiple blocks. Restrict to finite old/new centreline segments, allowing one grid unit for snapping.
// The test uses final outer boundaries, not a replay of the historical clip. A source may touch several sections.
function d2([x,z],[a,b],[c,d]) {
  const u=c-a,v=d-b;
  const t=Math.max(0,Math.min(1,((x-a)*u+(z-b)*v)/(u*u+v*v||1)));
  return (x-a-u*t)**2+(z-b-v*t)**2;
}
const side=([x,z],[a,b],[c,d])=>(a-x)*(d-z)-(b-z)*(c-x);
function near(rings,r,pad) {
  const limit=(r.width/2+r.sidewalk+pad+.1)**2;
  for(let i=1;i<r.pts.length/2;i++) {
    const a=point(r.pts,i-1),b=point(r.pts,i);
    for (const q of rings) {
      let c=point(q,q.length/2-1);
      for(let j=0;j<q.length/2;j++){
        const d=point(q,j);
        if(d2(c,a,b)<=limit || d2(a,c,d)<=limit || d2(b,c,d)<=limit ||
          (side(a,b,c)*side(a,b,d)<0 && side(c,d,a)*side(c,d,b)<0))return true;
        c=d;
      }
    }
  }
  return false;
}
const nearby = new Map();
for(const id of linked){
  if(!all.has(id))continue;
  const rings=[...(old.geometry.get(id)??[]),...(current.geometry.get(id)??[])];
  const ids=new Set([...(oldLog.events.get(id)?.roads??[]),...(newLog.events.get(id)?.roads??[])]);
  for(const s of sections)if(ids.has(s.osmId) &&
    (near(rings,s.old,.30)||near(rings,s.changed,s.changed.sidewalk >= 1.5 ? .16 : .30))) {
    s.sources.add(id);
    if(!nearby.has(id))nearby.set(id,[]);
    nearby.get(id).push(s.key);
  }
}
const units = x => x/200;
const value = (data,id) => data.get(id)??0;
const status = (a,b) => !a ? (!b?'absentBoth':'restored') : !b?'removed' : a===b?'unchanged':b>a?'better':'worse';
function dist(a){
  if(!a.length)return {n:0};
  a.sort((x,y)=>x-y);
  const q=p=>units(a[Math.floor((a.length-1)*p)]);
  return {n:a.length,min:q(0),p10:q(.1),p50:units((a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2),
    p90:q(.9),max:q(1)};
}
function stats(ids,prev=old.gov,next=current.gov) {
  const counts={unchanged:0,better:0,worse:0,removed:0,restored:0,absentBoth:0};
  const gains=[],losses=[],before=[],after=[];
  let oldArea=0,newArea=0,nearZero=0,smallGain=0,smallLoss=0,restored=0,removed=0;
  for (const id of ids) {
    const a=value(prev,id),b=value(next,id);
    counts[status(a,b)]++;
    oldArea+=a;newArea+=b;
    if(!a)restored+=b;
    if(!b)removed+=a;
    if(a)before.push(a);
    if(b)after.push(b);
    if(b>a)gains.push(b-a);
    if(a>b)losses.push(a-b);
    if(a!==b && Math.abs(a-b)<=2){nearZero++;if(b>a)smallGain++;else smallLoss++;}
  }
  const sum=xs=>xs.reduce((a,b)=>a+b,0);
  assert.equal(sum(gains)-sum(losses),newArea-oldArea);
  return {n:sum(Object.values(counts)),...counts,nonzeroAtMost001:nearZero,smallGain,smallLoss,oldM2:units(oldArea),newM2:units(newArea),
    deltaM2:units(newArea-oldArea),gainM2:units(sum(gains)),lossM2:units(sum(losses)),
    betterM2:units(sum(gains)-restored),worseM2:units(sum(losses)-removed),restoredM2:units(restored),removedM2:units(removed),
    oldDistribution:dist(before),
    newDistribution:dist(after),gains:dist(gains),losses:dist(losses)};
}
function entry(id){
  const a=value(old.gov,id),b=value(current.gov,id),prev=oldLog.events.get(id),next=newLog.events.get(id);
  return {sourceId:id,status:status(a,b),oldM2:units(a),newM2:units(b),deltaM2:units(b-a),
    oldReasons:prev?.reasons.join(' '),newReasons:next?.reasons.join(' '),oldRoads:prev?.roads.join(' '),
    newRoads:next?.roads.join(' '),profiles:nearby.get(id)?.join(' '),original:+original.has(id),targeted:+targeted.has(id)};
}
function csv(name,list,emptyHeader) {
  const columns=Object.keys(list[0] ?? emptyHeader);
  const cell=x=>x==null?'':typeof x==='number'?x:'"'+String(x).replaceAll('"','""')+'"';
  writeFileSync(join(out,name+'.csv'),'\ufeff'+[columns.join(','),...list.map(row=>columns.map(k=>cell(row[k])).join(','))].join('\n')+'\n');
}
const relevant = [...all].filter(id=>original.has(id)||linked.has(id)||old.gov.get(id)!==current.gov.get(id));
const rows=relevant.map(entry).sort((a,b)=>b.deltaM2-a.deltaM2||a.sourceId-b.sourceId);
const retained = new Set(relevant);
const bothPieces = new Set([...old.keyed.keys(),...current.keyed.keys()]);
const pieceRows = [];
for(const id of bothPieces) {
  const sourceId=id<0?Math.floor(-id/1024):id;
  const a=value(old.keyed,id),b=value(current.keyed,id);
  if(retained.has(sourceId)||a!==b)pieceRows.push({id,sourceId,oldM2:units(a),newM2:units(b),deltaM2:units(b-a),status:status(a,b)});
}
pieceRows.sort((a,b)=>a.sourceId-b.sourceId || a.id-b.id);
const profileRow=s=>({profile:s.key,osmId:s.osmId,name:s.name,refs:s.refs.join(' '),
  originalSources:s.original.size,...Object.fromEntries(Object.entries(stats(s.sources)).filter(([,v])=>typeof v==='number'))});
const byRule=sections.map(profileRow);
const summary={
  method:{
    unit:'合併同源分片。只計 g=1，量化外環扣除內院，面積單位 m²。負 ID 用 floor(-id/1024) 回溯並核對 children。',
    comparison:'原始與新版至少一版留存的來源聯集。better/worse 僅指兩版均存在時淨面積增加或減少。分類按 0.005 m² 精度，unchanged 不保證形狀相同。分布按非零樣本。',
    profiles:`裁切紀錄關聯 ${ways.length} 個 OSM 道路編號時可能包含未改街廓。nearSections 另要求任一版外環距對應有限新舊路段不超過街半寬加裁切餘量及 0.1 m 量化容差。逐段可重複，不可相加。`,
    attribution:'比較實際版本而非單獨因果。相鄰道路、地標、水體、其他校正與裁切餘量亦可能改變留存。面積非地籍或樓地板面積。',
    csv:`來源表列全部面積異動、道路紀錄相關及原始 ${sides.length} 側來源。分片表另含來源總面積相同而分片變動者。逐側表不可直接加總。`,
    baseline:`原始 ${sides.length} 側依來源 ID 去重。targeted 另限 R0002 與涉入 OSM 道路皆命中規則。`
  },
  old:old.summary,current:current.summary,profilesHash:sha(geo),baselineHash:sha(casesText),
  ...(followup ? {baselineVersion:eight ? '8A' : seven ? '7C' : '6C-2',baselineProfilesHash:sha(priorGeo),baselineAreasHash:sha(areaText),
    excludedSections:priorKeys.size-revised,totalSections:currentKeys.size,totalWays:allWays.length} : {}),
  global:stats(all),pieceIds:stats(bothPieces,old.keyed,current.keyed),
  auditedWays:ways.length,auditedSections:sections.length,
  loggedWays:stats([...linked].filter(id=>all.has(id))),nearSections:stats(nearby.keys()),
  loggedOutsideSections:stats([...linked].filter(id=>all.has(id)&&!nearby.has(id))),
  outsideLoggedWays:stats([...all].filter(id=>!linked.has(id))),
  originalSides:sides.length,originalSources:stats(original),
  targetedSides:sides.filter(r=>r.targets.length).length,targetedSources:stats(targeted),
  untargetedOriginal:stats([...original].filter(id=>!targeted.has(id))),
  sharedProfileSources:[...nearby.values()].filter(ids=>ids.length>1).length,
  priorReasonsOfRestored:rows.filter(t=>t.status==='restored').reduce((counts,r)=>{
    const reason=r.oldReasons??'unrecorded';
    counts[reason]=(counts[reason]??0)+1;
    return counts;
  },{}),
  checks:{verifiedLineage:true,verifiedProfileGeometry:true,verifiedBaselineAreas:sides.length,sourceDetails:rows.length,pieceDetails:pieceRows.length,profilesWithNoNearby:byRule.filter(q=>!q.n).map(q=>q.profile)}
};
assert.equal(summary.global.deltaM2,summary.pieceIds.deltaM2);
assert.equal(summary.global.n,summary.loggedWays.n+summary.outsideLoggedWays.n);
assert.equal(summary.global.deltaM2,units(pieceRows.reduce((s,r)=>s+Math.round(200*r.deltaM2),0)));
assert.equal(summary.global.deltaM2,units(rows.reduce((s,r)=>s+Math.round(200*r.deltaM2),0)));
assert.equal(summary.loggedWays.n,summary.nearSections.n+summary.loggedOutsideSections.n);
mkdirSync(out,{recursive:true});
csv('building-sources',rows);
csv('building-profiles',byRule,profileRow({refs:[],original:new Set(),sources:new Set()}));
csv('building-pieces',pieceRows);
csv('building-setbacks',sides.map(r=>({id:r.id,direction:r.direction,road:r.road,refs:r.targets.join(' '),...entry(r.building)})));
writeFileSync(join(out,'building-delta.json'),JSON.stringify(summary,null,2)+'\n');
console.table(Object.fromEntries(['global','loggedWays','nearSections','originalSources','targetedSources'].map(k=>
  [k,Object.fromEntries(Object.entries(summary[k]).filter(([,v])=>typeof v==='number'))])));
