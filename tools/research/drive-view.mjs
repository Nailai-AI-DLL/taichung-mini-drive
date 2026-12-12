// node tools/research/drive-view.mjs [9E 報告目錄] [輸出頁面]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [folder = 'docs/qa/taichung-9-2026-12-13/final', out = join(folder, 'drive-view.html')] = process.argv.slice(2);
const read = (file) => readFileSync(join(folder, file));
const runs = JSON.parse(read('drive.json'));
const sha = (data) => createHash('sha256').update(data).digest('hex');
const index = readFileSync('public/map/range-a/index.json');
assert.equal(sha(index), runs.indexHash);
assert.equal(sha(read('routes.json')), runs.routesHash);
assert.deepEqual(
  runs.runs.map((r) => r.id),
  ['wenxin', 'chongde', 't74'],
);
const routes = JSON.parse(read('routes.json')).map(({ id, name, points }, i) => {
  assert.equal(id, runs.runs[i].id);
  const run = runs.runs.find((r) => r.id === id);
  assert.equal(run.stop, 'complete');
  return { ...run, name, points: points.map(([x, z]) => [Math.round(x), Math.round(z)]) };
});
// 只標出行程附近的主幹道。保留原始公尺比例，路線偏差直接讀取未簡化的量測值。
const roads = JSON.parse(index)
  .roads.filter(
    (r) =>
      ['trunk', 'primary', 'motorway', 'secondary', 'tertiary'].includes(r.highway) &&
      r.pts.some((v, i, p) => i % 2 === 0 && v >= -28000 && v < 66000 && p[i + 1] < 32000),
  )
  .map((r) => [
    r.highway === 'tertiary' ? 0 : r.highway === 'trunk' || r.highway === 'motorway' ? 2 : 1,
    r.pts.map((n) => Math.round(n / 10)),
  ]);
const data = JSON.stringify({ routes, roads }).replaceAll('<', '\\u003c');
const html = `<!doctype html>
<html lang="zh-Hant">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>台中連續駕駛實測 · 9E</title>
<style>
*{box-sizing:border-box}
:root{font:16px/1.55 system-ui,"PingFang TC",sans-serif;color:#152f3f;background:#eef2f2;font-variant-numeric:tabular-nums}
body{max-width:1360px;margin:auto;padding:26px}
h1,h2,p{margin:0}h1{font-size:clamp(24px,2vw,32px);letter-spacing:.03em}
h2{font-size:20px}small,footer,.note{font-size:13px;color:#48616d}
header,.legend,.controls,.line,nav{display:flex;align-items:center;gap:10px}
header,.line{justify-content:space-between}
nav{margin:20px 0 14px;flex-wrap:wrap}
b{font-weight:650}
button{cursor:pointer;border:1px solid #c3d0d0;background:white;padding:10px 15px;font:inherit;font-size:15px;font-weight:600;color:inherit;border-radius:8px}
button:hover{border-color:#187366}
:focus-visible{outline:3px solid #de812f;outline-offset:2px}
[aria-pressed=true]{background:#14384a;color:white;border-color:#14384a}
main{display:grid;grid-template-columns:minmax(0,1.52fr) minmax(370px,1fr);gap:14px;align-items:stretch}
figure,section{margin:0;border-radius:14px;overflow:hidden}
figure{display:flex;flex-direction:column;background:#102c3a;color:white}
#map{flex:1 1 0;width:100%;height:0;min-height:365px;display:block;touch-action:pan-y}
figcaption{padding:10px 15px;background:#0d2633;color:#ccdade;font-size:12px;display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap}
.legend span:before{content:'';display:inline-block;width:16px;height:4px;background:#4ed3bd;margin-right:6px;vertical-align:middle}
.legend span+span:before{background:#ffb366;border-radius:50%;height:9px;width:9px}
section{padding:20px;background:#fff;border:1px solid #dbe3e4}
dl{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));margin:14px 0;gap:12px}
dt{font-size:13px;color:#48616d}
dd{font-size:22px;font-weight:650;margin:0}
#readout{background:#f0f6f5;color:#164e4b;padding:10px 14px;border-radius:8px;font-size:14px}
#readout b{color:#112d3c;font-size:17px}
#readout span{display:inline-block}
hr{border:0;border-top:1px solid #d8e2e2;margin:17px 0}
#plot{display:block;width:100%;height:110px;cursor:crosshair;touch-action:pan-y}
input{width:100%;min-width:0;accent-color:#14796f;cursor:pointer}
.controls{margin-top:8px}.controls button{padding:3px 12px;font-size:20px}
#caption{font-weight:700;color:#137466;letter-spacing:.08em;font-size:12px}
footer{margin-top:14px;display:grid;gap:8px}a{color:#0d695e}
@media(max-width:880px){body{padding:15px}main{grid-template-columns:minmax(0,1fr)}#map{flex:none;height:340px;min-height:0}nav{gap:6px}nav button{flex:1 1 auto;font-size:14px;padding:8px}header{align-items:flex-start;flex-direction:column;gap:3px}section{padding:15px}}
@media(max-width:480px){#map{height:282px}dd{font-size:19px}dt{font-size:12px}dl{gap:6px}nav button{font-size:13px;padding:8px 4px}figcaption{padding:8px 11px}}
</style>
<header><div><div id="caption">台中 MINI 兜風　／　9E　車輛物理測試</div><h1>跨區連續駕駛紀錄</h1></div><small>1920 × 1080　平衡畫質　無 AI 車流</small></header>
<nav aria-label="選取測試路線"></nav>
<main>
<figure><canvas id="map" aria-label="三條實測路線位置，可點選路段切換取樣點"></canvas>
<figcaption><div class="legend"><span>選取路線</span><span>取樣位置</span></div><span>道路底圖 © OpenStreetMap contributors</span></figcaption></figure>
<section>
<h2 id="name"></h2>
<dl id="totals"></dl>
<hr>
<div class="line"><b>幀間隔 (ms)</b><small>柱高 P99　橫線為最長單幀</small></div>
<canvas id="plot" aria-label="每約十秒的幀間隔第 99 百分位與最長單幀"></canvas>
<div id="readout" aria-live="polite"></div>
<div class="controls">
<button id="prev" aria-label="上一筆">‹</button>
<input id="pos" type="range" min="0" step="1" value="0" aria-label="選取行駛時間">
<button id="next" aria-label="下一筆">›</button>
</div>
</section>
</main>
<footer>
<p>點擊路線、圖表或拖曳滑桿，查看取樣點的畫面負載。橘色標出選取的區間與實際車身位置。綠柱代表日間，藍柱代表夜間。日夜與記憶體取區間末幀的讀值。每 45 秒切換一次日夜，區間可能跨越切換點。路線為預定車道中心，底圖只畫主要道路，座標四捨五入至公尺。</p>
<p>車輛沿三條路線各連續行駛一次，起點單獨定位，路段之間回到出生點檢查資源。圖磚總數含預載和回訪保留的圖磚。偏移為車身中心至預定線的最大平面距離。JS 堆積用量不包含所有圖形與物理資源。<a href="drive.json">原始紀錄</a>　<a href="../compare.html">街景對照</a>　<a href="https://www.openstreetmap.org/copyright">路網出處</a></p>
</footer>
<script>
const {routes,roads}=${data};
const get=id=>document.getElementById(id);
const nav=document.querySelector('nav'),slider=get('pos'),minmax=(v,l,h)=>Math.max(l,Math.min(h,v));
let current=0,idx=0,markers=[],cols=[];
const clock=t=>Math.floor(t/60)+'′ '+String(Math.floor(t%60)).padStart(2,'0')+'″';
function canvas(id) {
 const el=get(id),w=el.clientWidth,h=el.clientHeight,dpr=Math.min(devicePixelRatio||1,2);
 if(el.width!==Math.round(w*dpr)||el.height!==Math.round(h*dpr)){el.width=Math.round(w*dpr);el.height=Math.round(h*dpr);}
 const ctx=el.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
 ctx.lineJoin=ctx.lineCap='round';ctx.font='12px system-ui';return {ctx,w,h};
}
function map(){
 const {ctx,w,h}=canvas('map'),scale=Math.min((w-44)/5050,(h-65)/4260);
 const X=x=>w/2+(x-1920)*scale,Z=z=>h/2+(z+1860)*scale;
 for(let g=0;g<3;g++){
   ctx.beginPath();for(const [kind,p] of roads){if(kind!==g)continue;ctx.moveTo(X(p[0]),Z(p[1]));for(let k=2;k<p.length;k+=2)ctx.lineTo(X(p[k]),Z(p[k+1]));}
   ctx.lineWidth=[.6,1,1.7][g];ctx.strokeStyle=['#254552','#315364','#416372'][g];ctx.stroke();
 }
 markers=[];
 for(const i of [0,1,2].filter(i=>i!==current).concat(current)){
  const r=routes[i];ctx.beginPath();r.points.forEach(([x,z],j)=>j?ctx.lineTo(X(x),Z(z)):ctx.moveTo(X(x),Z(z)));
  ctx.lineWidth=i===current?4:2;ctx.strokeStyle=i===current?'#4ed3bd':'#92a9b1';ctx.stroke();
  for(const [j,s] of r.windows.entries())markers.push({x:X(s.x),y:Z(s.z),i,j});
  const [a,b]=r.points[0];ctx.fillStyle='#102c3a';ctx.strokeStyle=i===current?'#fff':'#9ab9c1';ctx.beginPath();ctx.arc(X(a),Z(b),4,0,7);ctx.fill();ctx.stroke();
 }
 ctx.fillStyle='#e3f1f5';ctx.strokeStyle='#112c39';ctx.lineWidth=4;ctx.font='bold 12px system-ui';
 for(const [s,x,z] of [['台 74 線',490,-4025],['文心路',435,-114],['崇德路',2720,-2060]]){
  ctx.strokeText(s,X(x)+5,Z(z));ctx.fillText(s,X(x)+5,Z(z));
 }
 const m=markers.find(p=>p.i===current&&p.j===idx);
 ctx.beginPath();ctx.arc(m.x,m.y,7,0,7);ctx.fillStyle='#ffb366';ctx.fill();ctx.strokeStyle='white';ctx.lineWidth=2;ctx.stroke();
 ctx.fillStyle='#d0e9ed';ctx.fillText('北 ↑',w-40,23);ctx.fillRect(16,h-17,500*scale,2);ctx.fillText('500 m',16,h-23);
}
function plot(){
 const {ctx,w,h}=canvas('plot'),v=routes[current].windows;
 const hi=Math.max(33.3,...v.map(p=>p.max))*1.12,bw=(w-36)/v.length,y=n=>h-10-n*(h-18)/hi;
 for(const n of [16.7,33.3,50])if(n<hi){
  ctx.fillStyle='#567177';ctx.fillText(n,0,y(n)+4);ctx.fillStyle='#d5dddd';ctx.fillRect(33,y(n),w-33,1);
 }
 cols=[];
 v.forEach((p,i)=>{
  const x=34+bw*i;cols.push(x+bw/2);
  ctx.fillStyle=i===idx?'#d47519':p.night?'#354a71':'#18887b';
  ctx.fillRect(x,y(p.p99),Math.max(1,bw-2),h-10-y(p.p99));
  ctx.fillStyle=i===idx?'#ad4705':'#102c3a';
  if(y(p.p99)-y(p.max)>2)ctx.fillRect(x+bw/2-1,y(p.max),1,y(p.p99)-y(p.max));
  ctx.fillRect(x,y(p.max)-1,Math.max(1,bw-2),2);
 });
}
function draw(){
 const r=routes[current];idx=minmax(idx,0,r.windows.length-1);
 const s=r.windows[idx];
 slider.max=r.windows.length-1;slider.value=idx;slider.setAttribute('aria-valuetext',clock(s.t));
 get('prev').disabled=idx===0;get('next').disabled=idx===r.windows.length-1;
 get('name').textContent=r.name;
 Array.from(nav.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===current)));
 get('totals').innerHTML=[['里程 (km)',(r.distance/1000).toFixed(3)],['連續時間',clock(r.elapsed)],['平均 FPS',r.timing.fps.toFixed(1)],['最大偏移 (m)',r.maxOffset.toFixed(3)],['切換日夜',r.switches+' 次'],['載入過的圖磚',r.distinctTiles+' 塊']].map(([k,v])=>'<div><dt>'+k+'</dt><dd>'+v+'</dd></div>').join('');
 get('readout').innerHTML='<div class="line"><b>'+clock(s.t)+' · '+(s.night?'夜間':'日間')+'</b><b>P99 '+s.p99.toFixed(1)+' ms</b></div>'+
   '<span>行進 '+Math.round(s.metres)+' m　</span><span>'+s.kmh.toFixed(1)+' km/h　</span><span>'+s.fps.toFixed(1)+' FPS</span><br>'+
   '<span>最長單幀 '+s.max.toFixed(1)+' ms　</span><span>超過 34 ms 共 '+s.over34+' 幀</span><br>'+
   '<span>駐留 '+s.tiles+' 磚 / '+s.chunks+' 格　</span><span>JS 堆積 '+s.heapMiB.toFixed(1)+' MiB</span>';
 map();plot();
}
routes.forEach((r,i)=>{const b=document.createElement('button');b.textContent=['文心路東行','崇德路北上','台 74 線東行'][i];b.onclick=()=>{current=i;idx=0;draw()};nav.appendChild(b)});
get('prev').onclick=()=>{idx--;draw()};get('next').onclick=()=>{idx++;draw()};slider.oninput=()=>{idx=Number(slider.value);draw()};
get('plot').onclick=e=>{idx=cols.reduce((k,x,j)=>Math.abs(x-e.offsetX)<Math.abs(cols[k]-e.offsetX)?j:k,0);draw()};
get('map').onclick=e=>{let best=30;for(const p of markers){const d=Math.hypot(e.offsetX-p.x,e.offsetY-p.y);if(d<best){best=d;current=p.i;idx=p.j}}draw()};
window.addEventListener('resize',draw);draw();
</script></html>`;
writeFileSync(out, html + '\n');
