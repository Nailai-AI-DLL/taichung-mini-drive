// Node 22: node tools/research/setback-followup.mjs docs/qa/space-fixes-2026-12-12 <新版 spacing.csv 所在目錄>
// 固定追蹤舊版 526 個中站側。舊版與新版皆用 R0002 的方向，不能按 OSM 行車方向重新配對。
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { sectionBaselines } from './section-baselines.mjs';

const [base, out, version = '5B-4'] = process.argv.slice(2);
assert(version === '5B-4' || sectionBaselines[version]?.history);
const followup = version !== '5B-4';
assert(base && out && resolve(base) !== resolve(out), '請指定歷史目錄與不同的新版目錄');
const key = r => r.id + '/' + r.direction;
const round = x => +x.toFixed(4);
const tolerance = 0.01;
const paired = r => r?.category === 'same';
const masked = r => paired(r) && Math.abs(r.faceDiff) > 2 && Math.abs(r.gapDiff) < 1;
const numeric = new Set(['x','z','nominal','refEdge','refFace','refGap','gameEdge','gameFace','gameGap',
  'edgeDiff','faceDiff','gapDiff','asphaltGap']);

function table(dir, filename) {
  const [header, ...lines] = readFileSync(join(dir,filename),'utf8').trim().split(/\r?\n/);
  const columns = header.split(',').map(k => k.replace(/^"|"$/g,''));
  const required = filename === 'spacing.csv'
    ? ['id','direction','category','refId','gameId',...numeric].filter(k => k !== 'asphaltGap')
    : filename === 'setback-followup.csv'
    ? ['id','direction','newGameId','osmIds','newFaceDiff','newEdgeDiff','newGapDiff','newMasked']
    : ['id','direction','building','osmIds','faceDiff','gapDiff','edgeDiff'];
  assert(required.every(k => columns.includes(k)),filename + ' 缺必要欄位');
  const map = new Map();
  for (const line of lines) {
    const cells = [...(line + ',').matchAll(/("(?:[^"]|"")*"|[^,]*),/g)]
      .map(m => m[1].startsWith('"') ? m[1].slice(1,-1).replaceAll('""','"') : m[1]);
    assert.equal(cells.length,columns.length,filename + ' CSV 欄數錯誤');
    const r = {};
    columns.forEach((k,i) => {
      const v = cells[i];
      r[k] = v === '' ? null : numeric.has(k) ? Number(v) : v;
      assert(!Number.isNaN(r[k]),filename + ' 無效數字 ' + k);
    });
    assert(r.id && ['left','right'].includes(r.direction) && !map.has(key(r)),filename + ' 重複或無效鍵 ' + key(r));
    if (paired(r)) {
      assert(r.refId && r.refId === r.gameId,filename + ' 同源 ID 不符 ' + key(r));
      assert(['edgeDiff','gapDiff','faceDiff','gameGap','gameFace','gameEdge'].every(k => Number.isFinite(r[k])));
      assert(Math.abs(r.gapDiff - r.faceDiff + r.edgeDiff) < 0.00021,filename + ' 幾何分解不符 ' + key(r));
    }
    map.set(key(r),r);
  }
  return map;
}

const baseline = table(base,followup ? 'setback-followup.csv' : 'setback-review.csv');
if (followup) {
  assert.equal(baseline.size,sectionBaselines[version].history);
  for (const [k,r] of baseline) {
    if (r.newMasked !== '1') baseline.delete(k);
    else Object.assign(r,{building:r.newGameId,faceDiff:+r.newFaceDiff,edgeDiff:+r.newEdgeDiff,gapDiff:+r.newGapDiff});
  }
}
const before = table(base,'spacing.csv'), after = table(out,'spacing.csv');
if (version === '8A') {
  const restored = before.get('17236/right');
  assert(masked(restored) && restored.gameId === '8011515584');
  baseline.set(key(restored), {...restored, building: restored.gameId, osmIds:'639588265', cohort:'restored'});
}
assert.equal(baseline.size,sectionBaselines[version].masked,'歷史基準筆數不符');
assert.equal([...before.values()].filter(masked).length,baseline.size);
const rows = [];
for (const [k,r] of baseline) {
  const a = before.get(k), b = after.get(k);
  assert(masked(a) && r.building === a.gameId && ['x','z','faceDiff','edgeDiff','gapDiff'].every(f => r[f] === a[f]),
    '基準清單和 spacing.csv 不符 ' + k);
  const other = before.get(r.id + (r.direction === 'left' ? '/right' : '/left'));
  assert(Number.isFinite(other?.edgeDiff),'基準缺另一側 ' + k);
  const half = round((a.edgeDiff + other.edgeDiff) / 2), offset = round(a.edgeDiff - half);
  const driver = Math.abs(half) > Math.abs(offset) + 0.25 ? 'width'
    : Math.abs(offset) > Math.abs(half) + 0.25 ? 'centre' : 'combined';
  const changedId = !!b?.gameId && a.gameId !== b.gameId;
  const status = !b ? 'dropped'
    : ['x','z','nominal','refId','refFace','refGap','refEdge'].some(f => a[f] !== b[f]) ? 'referenceChanged'
    : b.category === 'axis' ? 'axis' : changedId ? 'buildingChanged'
    : !paired(b) ? 'unmatched' : 'matched';
  const matched = status === 'matched';
  const result = {id:r.id,direction:r.direction,road:r.road,district:a.district,x:a.x,z:a.z,nominal:a.nominal,
    cohort:r.cohort,osmIds:r.osmIds,sourceCount:r.osmIds?.split(/\s+/).length ?? 0,driver,
    widthPart:half,centrePart:offset,status,oldGameId:a.gameId,newGameId:b?.gameId,newRefId:b?.refId,
    changedId:+changedId,newCategory:b?.category,newMasked:+masked(b),
    oldGameGap:a.gameGap,newGameGap:b?.gameGap,oldGameFace:a.gameFace,newGameFace:b?.gameFace,
    oldGameEdge:a.gameEdge,newGameEdge:b?.gameEdge};
  for (const name of ['Face','Edge','Gap']) {
    const metric = name.toLowerCase(), field = metric + 'Diff';
    result['old'+name+'Diff'] = a[field];
    result['new'+name+'Diff'] = b?.[field];
    result[metric+'Delta'] = matched ? round(b[field] - a[field]) : null;
    result[metric+'AbsDelta'] = matched ? round(Math.abs(b[field]) - Math.abs(a[field])) : null;
  }
  const delta = result.faceAbsDelta;
  result.trend = !matched ? 'unmatched' : delta < -tolerance ? 'improved' : delta > tolerance ? 'worse' : 'stable';
  result.threshold = !matched ? 'unmatched' : Math.abs(b.faceDiff) <= 2 ? 'corrected'
    : masked(b) ? 'stillMasked' : 'over2GapAtLeast1';
  rows.push(result);
}

const count = (list,fn) => list.filter(fn).length;
const tally = (list,k) => {
  const result = {};
  for (const r of list) result[r[k]] = (result[r[k]] ?? 0) + 1;
  return result;
};
function summary(list) {
  const m = list.filter(r => r.status === 'matched');
  const result = {
    total:list.length, matched:m.length, unmatched:list.length-m.length, byStatus:tally(list,'status'),
    buildingIdChanges:count(list,r => r.changedId), improved:count(m,r => r.trend === 'improved'),
    stable:count(m,r => r.trend === 'stable'), worse:count(m,r => r.trend === 'worse'),
    corrected:count(m,r => r.threshold === 'corrected'), over2:count(m,r => Math.abs(r.newFaceDiff)>2),
    stillMasked:count(m,r => r.threshold === 'stillMasked'), over2GapAtLeast1:count(m,r => r.threshold === 'over2GapAtLeast1'),
    gapOver2:count(m,r => Math.abs(r.newGapDiff)>2), edgeOver2:count(m,r => Math.abs(r.newEdgeDiff)>2),
    newOverlapHalf:count(m,r => r.oldGameGap>=-0.5 && r.newGameGap< -0.5)
  };
  assert.equal(result.matched,result.improved+result.stable+result.worse);
  assert.equal(result.matched,result.corrected+result.over2);
  assert.equal(result.over2,result.stillMasked+result.over2GapAtLeast1);
  return result;
}
const current = [...after.values()].filter(masked);
const report = {
  method:{
    sample:'固定 '+baseline.size+' 個 R0002 編號與中站側。參照位置、外緣、建物 ID 及立面不變且新版仍為同源才比較。',
    driver:'舊圖中站，兩側街緣差平均為寬度分量，該側餘量為中心分量。絕對值差 ≤0.25 m 為 combined。此為幾何分解。',
    trend:'建物外緣絕對誤差新減舊，負為改善，正為惡化。±0.01 m 內列穩定。換棟、缺站及參照改變列 unmatched。',
    threshold:'corrected 為配對後 |faceDiff| ≤2 m，與 improved 可重疊。over2 中 |gapDiff| <1 m 為 stillMasked。',
    id:'buildingIdChanges 包括所有有新命中且 ID 不同的原始側，缺站或無新命中不計為換棟。'
  },
  ...summary(rows), segments:new Set(rows.map(r=>r.id)).size,
  byDriver:Object.fromEntries(['centre','width','combined'].map(k=>[k,summary(rows.filter(r=>r.driver===k))])),
  singleRoad:summary(rows.filter(r=>r.sourceCount===1)), multipleRoads:summary(rows.filter(r=>r.sourceCount>1)),
  currentMasked:current.length, newlyMasked:current.map(key).filter(k=>!baseline.has(k)),
  worseKeys:rows.filter(r=>r.trend==='worse').map(key), unmatchedKeys:rows.filter(r=>r.status!=='matched').map(key)
};
const columns = Object.keys(rows[0]);
const quote = x => x == null ? '' : typeof x === 'number' ? x : '"' + x.replaceAll('"','""') + '"';
writeFileSync(join(out,'setback-followup.csv'),'\ufeff'+[columns.join(','),...rows.map(r=>columns.map(k=>quote(r[k])).join(','))].join('\n')+'\n');
writeFileSync(join(out,'setback-followup.json'),JSON.stringify(report,null,2)+'\n');
console.log('固定中站側',summary(rows));
