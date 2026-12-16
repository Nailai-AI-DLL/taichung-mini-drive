"""Generate an offline street comparison from compare-streets-18 and the paired station files."""
import csv
import json
from pathlib import Path
import sys

out = Path('docs/qa/taichung-18')
changes = json.loads((out/'comparison.json').read_text())['changed']
def sides(folder):
    with (Path(folder)/'spacing.csv').open(encoding='utf-8-sig') as f:
        return {(int(r['id']),r['direction']):r for r in csv.DictReader(f)}
a,b = map(sides,sys.argv[1:3])
for row in changes:
    row['cross'] = []
    for table,prefix in [(a,'ref'),(a,'game'),(b,'game')]:
        pair = [table[row['id'],s] for s in ('left','right')]
        row['cross'].append([float(r[prefix+k]) if r[prefix+k] else None for k in ('Edge','Face') for r in pair])
    del row['sides']
with (out/'section-candidates.csv').open(encoding='utf-8-sig') as f:
    rest = [[r[k] for k in ('id','district','road','gov','game','delta','action')] for r in csv.DictReader(f)]
assert len(changes)==10 and len(rest)==518
data = json.dumps([changes,rest],ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c')
html = """<!doctype html><html lang="zh-Hant"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>台中 MINI 兜風｜街道斷面比較</title>
<style>
body{margin:auto;max-width:920px;padding:5vw;background:#f5f5ee;color:#192e33;font:16px/1.65 system-ui}
small{letter-spacing:.06em;color:#34665f}h1,h2{line-height:1.25}article{background:white;padding:4%;border-radius:16px}
select,input{font:inherit;border:1px solid #a5bdb9;background:white;color:inherit;border-radius:8px;padding:9px;max-width:95%}
.chart{position:relative;margin:14px 0;background:#f0f3f1;height:42px}
.chart:after{content:'';position:absolute;left:50%;height:100%;border-left:1px dashed #182f32}
i{position:absolute;height:100%}b{position:absolute;height:100%;border-left:3px solid #242a31}
section{overflow:auto}table{border-collapse:collapse;min-width:680px;width:100%;font-variant-numeric:tabular-nums}
td,th{padding:9px;border-bottom:1px solid #d1dcda;text-align:left}th{background:#214a49;color:white}td:last-child{width:40%}
</style>
<small>TAICHUNG MINI DRIVE　/　18E</small><h1>街道與建築之間</h1>
<p>11,911 個可比斷面，路幅誤差超過 2 公尺的斷面由 528 降至 518。選擇街道查看本輪改善的 10 處。</p>
<article><select aria-label="選擇斷面"></select><h2 id="summary"></h2>
<div id="plot"></div>
<p>色帶為中站街道外緣之間的範圍，含人行道。虛線為市府參考軸，黑線為建物外牆。各列比例相同，左側對應 R0002 行進方向左邊。找不到對應牆面時留白。</p>
<small>標題採三站路幅差。圖中僅顯示中站，牆距由街道外緣起算，負值表示投影重疊。單位均為公尺。</small></article>
<h2>仍需核對的斷面</h2><input type="search" placeholder="輸入路名、行政區或編號" aria-label="搜尋斷面"> <output></output>
<section><table><thead><tr><th>編號<th>行政區<th>道路<th>市府<th>遊戲<th>差值<th>核對方向</tr></thead><tbody></tbody></table></section>
<script>
const [changes,rest]=DATA;
const el=s=>document.querySelector(s), select=el('select'), input=el('input');
changes.forEach((r,i)=>select.add(new Option(r.road+'　#'+r.id,i)));
function show(){
 const r=changes[+select.value], limit=Math.max(...r.cross.flat().map(Math.abs))+1;
 el('#summary').textContent='路幅誤差　'+r.widthError.map(x=>x.toFixed(2)).join(' → ')+' m';
 const plot=el('#plot');plot.replaceChildren();
 r.cross.forEach(([l,t,a,b],i)=>{
  const gap=(v,s)=>v===null?'—':(v-s).toFixed(2);
  const text=document.createElement('div');
  text.textContent=['市府參考','17E','18E'][i]+'　路幅 '+(l+t).toFixed(2)+'　左右牆距 '+gap(a,l)+' / '+gap(b,t);
  const line=document.createElement('div');line.className='chart';
  const bar=document.createElement('i');bar.style.cssText='left:'+(50-50*l/limit)+'%;width:'+50*(l+t)/limit+'%;background:'+['#7697bb','#cf8452','#268473'][i];line.append(bar);
  [a,b].forEach((v,j)=>{if(v!==null){const wall=document.createElement('b');wall.style.left=(50+(j?50:-50)*v/limit)+'%';line.append(wall)}});
  plot.append(text,line);
 });
}
function filter(){
 const body=el('tbody');body.replaceChildren();
 for(const row of rest)if(row.slice(0,3).join(' ').includes(input.value.trim())){
  const tr=body.insertRow();row.forEach(value=>tr.insertCell().textContent=value);
 }
 el('output').textContent=body.rows.length+' 筆';
}
select.onchange=show;input.oninput=filter;show();filter();
</script></html>"""
(out/'streets.html').write_text(html.replace('=DATA;', '='+data+';')+'\n',encoding='utf8')
