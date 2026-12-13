// node tools/research/street-space.mjs <rays.jsonl> <5A output folder>
// Primary population uses the historical 4A raster. Wide examples use a second, vector measurement.
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { first } from './space-rays.mjs';

const [input,out] = process.argv.slice(2);
const vectors = new Map(JSON.parse(readFileSync(join(out,'wide-sources.json'))).map(t=>[t.id,t]));
const rows = [], samples = [], cards = [];
const pictures = new Map();
for (const [file,folder] of [['views','views'],['extra-views','extra'],['service-views','service']]) {
  // 有同版照片才附連結。尺寸驗證可在拍攝之前執行，也不需要借用舊版清單。
  const path = join(out,file+'.json');
  if (!existsSync(path)) continue;
  for (const [name] of JSON.parse(readFileSync(path))) {
    const [id,view] = name.split('-');
    if (!Number.isInteger(+id)) continue;
    if (!pictures.has(+id)) pictures.set(+id,{});
    pictures.get(+id)[view] = folder+'/'+name+'.jpg';
  }
}
const edge = ([width,offset]) => [offset-width/2,offset+width/2];
const span = ([a,b]) => b-a;
const outer = (interval, sign) => sign===1 ? interval[1] : -interval[0];
const round = n => +n.toFixed(4);
const encode = (k,v) => typeof v==='number' ? round(v) : v;

function side(s, sign) {
  const gov = outer(s.ref,sign), game = outer(s.street,sign);
  const limit = Math.min(gov+30,60);
  const a = first(s.govBuildings,sign,limit), b = first(s.gameBuildings,sign,limit);
  const category = a?.start<0 || b?.start<0 ? 'axis'
    : a && b ? a.id===b.id ? 'same' : 'different'
    : a ? 'referenceOnly' : b ? 'gameOnly' : 'neither';
  // Only the asphalt belonging to the chosen street. Interior medians are never added to the verge.
  const asphalt = s.asphalt.filter(([l,h])=>l<s.street[1] && h>s.street[0]);
  const paved = asphalt.length ? Math.min(game,Math.max(...asphalt.map(r=>outer(r,sign)))) : null;
  const refFace = a && a.start>=0 ? a.start : null;
  const gameFace = b && b.start>=0 ? b.start : null;
  const both = refFace!==null && gameFace!==null;
  const refGap = refFace===null ? null : refFace-gov;
  const gameGap = gameFace===null ? null : gameFace-game;
  const asphaltGap = gameFace!==null && paved>0 ? gameFace-paved : null;
  const edgeDiff = game-gov, faceDiff = both ? gameFace-refFace : null;
  const gapDiff = both ? gameGap-refGap : null;
  if (both) assert.ok(Math.abs(gapDiff-(faceDiff-edgeDiff))<1e-8);
  return {category,refId:a?.id??null,gameId:b?.id??null,refEdge:gov,gameEdge:game,refFace,gameFace,
    refGap,gameGap,asphaltGap,edgeDiff,faceDiff,gapDiff};
}

function station(s,vector) {
  const q = {...s,ref:vector?vector.reference:edge(s.ref),street:vector?vector.street:edge(s.street),
    surface:vector?vector.ref:s.surface, asphalt:vector?vector.full:s.asphalt,other:vector?vector.live:s.other};
  const left=side(q,1), right=side(q,-1);
  return {...q,left,right};
}

for (const line of readFileSync(input,'utf8').trim().split('\n')) {
  const p = JSON.parse(line), {id,road,district,nominal,status} = p;
  const v = vectors.get(id);
  const three = p.samples.map(s=>station(s));
  const m=three[1];
  if (status==='ok') {
    const label={id,road,district,x:m.x,z:m.z,nominal};
    const sides = [];
    for (const direction of ['left','right']) {
      const side = m[direction];
      const allSame = three.every(s=>s[direction].category==='same');
      const continuous = allSame && ['refFace','gameFace'].every(k=>{
        const distances = three.map(s=>s[direction][k]);
        return Math.max(...distances)-Math.min(...distances)<=2;
      });
      const entry = {...label,direction,...side,allSame:+allSame,continuous:+continuous};
      rows.push(entry);
      sides.push(entry);
    }
    if (sides.every(s=>s.category==='same')) {
      const refWidth = m.left.refFace+m.right.refFace;
      const gameWidth = m.left.gameFace+m.right.gameFace;
      assert.ok(refWidth>0 && gameWidth>0);
      const refPct = 100*span(m.ref)/refWidth, gamePct = 100*span(m.street)/gameWidth;
      samples.push({...label,refWidth,gameWidth,diff:gameWidth-refWidth,refPct,gamePct,
        change:gamePct-refPct,continuous:+sides.every(s=>s.continuous)});
    }
  }
  if (v || pictures.has(id) || m.left.gameGap<-.5 || m.right.gameGap<-.5) {
    const stations = p.samples.map((s,i)=>{
      const q=v?.sections[i];
      if (q) assert.ok(Math.hypot(s.x-q.x,s.z-q.z)<.001 && q.d===s.ds && q.reference && q.street);
      return station(s,q);
    });
    cards.push({id,road,district,nominal,status,vector:!!v,photos:pictures.get(id)??{},stations});
  }
}

function stats(a) {
  if (!a.length) return null;
  a.sort((x,y)=>x-y);
  const q=p=>a[Math.floor((a.length-1)*p)];
  return {n:a.length,p10:q(.1),p50:(a[Math.floor((a.length-1)/2)]+a[Math.floor(a.length/2)])/2,p90:q(.9)};
}
function fields(list, names) {
  return Object.fromEntries(names.map(k=>[k,stats(list.map(r=>r[k]).filter(Number.isFinite))]));
}
const count=(list,fn)=>list.filter(fn).length;
function groups(list) {
  const same = list.filter(r=>r.category==='same');
  const over = same.filter(r=>Math.abs(r.gapDiff)>2);
  const byCategory = {};
  for (const r of list) byCategory[r.category]=(byCategory[r.category]??0)+1;
  return {n:list.length,byCategory, ...fields(same,['refGap','gameGap','asphaltGap','edgeDiff','faceDiff','gapDiff']),
    absGap:stats(same.map(r=>Math.abs(r.gapDiff))), absEdge:stats(same.map(r=>Math.abs(r.edgeDiff))),
    absFace:stats(same.map(r=>Math.abs(r.faceDiff))),
    maskedFaceShift:count(same,r=>Math.abs(r.faceDiff)>2 && Math.abs(r.gapDiff)<1),
    over2:over.length,over2Wider:count(over,r=>r.gapDiff>2),
    over2EdgeDominates:count(over,r=>Math.abs(r.faceDiff)<Math.abs(r.edgeDiff)),
    over2FaceDominates:count(over,r=>Math.abs(r.faceDiff)>Math.abs(r.edgeDiff)),
    refOverlapHalf:count(same,r=>r.refGap<-.5),gameOverlapHalf:count(same,r=>r.gameGap<-.5),
    asphaltOverlapHalf:count(same,r=>r.asphaltGap<-.5),
    clearToOverlapIfEdgeRestored:count(same,r=>r.gameGap>=0 && r.gameFace-r.refEdge<-.5)};
}
function streets(segments) {
  return {...fields(segments,['refWidth','gameWidth','diff','refPct','gamePct','change']),
    absWidthDiff:stats(segments.map(r=>Math.abs(r.diff))),absPctDiff:stats(segments.map(r=>Math.abs(r.change))),
    gameOver100:count(segments,r=>r.gamePct>100),refOver100:count(segments,r=>r.refPct>100)};
}
const groupsByWidth = {};
for (const [lo,hi] of [[0,8],[8,15],[15,25],[25,40],[40,Infinity]]) {
  const test=r=>r.nominal>=lo && r.nominal<hi;
  groupsByWidth[lo] = {sides:groups(rows.filter(test)), streets:streets(samples.filter(test))};
}
const outside = new Set(rows.filter(r=>r.gameEdge<0 || r.refEdge<0).map(r=>r.id));
const summary = {segments:rows.length/2,sides:groups(rows),
  outsideRoad:outside.size,
  bothAxesInside:groups(rows.filter(r=>!outside.has(r.id))),
  allThreeMatched:groups(rows.filter(s=>s.allSame)),
  continuous:groups(rows.filter(s=>s.continuous)),streets:streets(samples),
  continuousStreets:streets(samples.filter(s=>s.continuous)),
  withoutOverlap:streets(samples.filter(s=>s.refPct<=100 && s.gamePct<=100)),groupsByWidth};
function csv(name,list) {
  const columns=Object.keys(list[0]);
  const quote = v=>typeof v==='number'?round(v):v===null?'':'"'+String(v).replaceAll('"','""')+'"';
  writeFileSync(join(out,name+'.csv'),'\ufeff'+columns.join(',')+'\n'+list.map(row=>columns.map(k=>quote(row[k])).join(',')).join('\n')+'\n');
}
csv('spacing',rows);
csv('wall-width',samples);
writeFileSync(join(out,'spacing.json'),JSON.stringify(summary,encode,2)+'\n');
writeFileSync(join(out,'profiles.js'),'const streets = '+JSON.stringify(cards,encode)+';\n');
console.log(rows.length, '中站單側，雙側同來源',samples.length,'個路段，圖表',cards.length);
