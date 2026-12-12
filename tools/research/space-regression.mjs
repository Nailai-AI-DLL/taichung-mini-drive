// Node 22: node tools/research/space-regression.mjs docs/qa/space-2026-12-12 tests/e2e/out/space
// 只讀兩份 spacing.csv。若有新圖的 profiles.jsonl，再細分退樣。所有輸出寫入第二個目錄。
// 中站同一側：間距差 = 建物邊界差 − 街道外緣差。幾何分解不能證明地籍、拆遷或裁切原因。
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

// 保留 5A 的預設 529 側。對 5B-4 基準必須明示 5B-4，且另行驗證固定樣本數。
const [baseline, output, version = '5A'] = process.argv.slice(2);
assert(['5A','5B-4','6C-2','7C','8A'].includes(version));
const expected = version === '8A' ? 279 : version === '7C' ? 287 : version === '6C-2' ? 472 : version === '5B-4' ? 526 : 529;
assert(baseline && output && resolve(baseline) !== resolve(output), '請指定歷史與新圖兩個不同目錄');
const fields = ['id','road','district','x','z','nominal','direction','category','refId','gameId',
  'refEdge','gameEdge','refFace','gameFace','refGap','gameGap','asphaltGap','edgeDiff','faceDiff','gapDiff','allSame','continuous'];
const text = new Set(['road','district','direction','category','refId','gameId']);
const round = x => +x.toFixed(4);
const key = r => r.id + '/' + r.direction;
const same = r => r?.category === 'same';
const narrow = r => r.nominal < 8;
const masked = r => same(r) && Math.abs(r.faceDiff) > 2 && Math.abs(r.gapDiff) < 1;

function rows(dir) {
  const [head, ...lines] = readFileSync(join(dir,'spacing.csv'),'utf8').trim().split(/\r?\n/);
  const names = head.split(',');
  assert(fields.every(k => names.includes(k)), 'spacing.csv 缺必要欄位');
  const data = new Map();
  for (const line of lines) {
    // street-space.mjs 的文字欄使用雙引號與重複引號跳脫；空數值應保持 null。
    const cells = [...(line + ',').matchAll(/("(?:[^"]|"")*"|[^,]*),/g)]
      .map(m => m[1].startsWith('"') ? m[1].slice(1,-1).replaceAll('""','"') : m[1]);
    assert.equal(cells.length, names.length, 'spacing.csv 欄數異常');
    const r = {};
    for (const [i,k] of names.entries()) {
      const v = cells[i];
      r[k] = v === '' ? null : text.has(k) ? v : Number(v);
      assert(text.has(k) || r[k] === null || Number.isFinite(r[k]), '無效數值 ' + k);
    }
    assert(Number.isInteger(r.id) && ['left','right'].includes(r.direction) && r.nominal > 0);
    assert(!data.has(key(r)), '重複路段和方向 ' + key(r));
    if (same(r)) {
      assert(r.refId && r.refId === r.gameId, '同源 ID 矛盾 ' + key(r));
      assert(['gameFace','refFace','gameGap','refGap','edgeDiff','gapDiff','faceDiff'].every(k => Number.isFinite(r[k])));
      assert(Math.abs(r.gapDiff - (r.faceDiff - r.edgeDiff)) < 0.00021, '斷面差值不一致 ' + key(r));
    }
    data.set(key(r),r);
  }
  return data;
}

const old = rows(baseline), now = rows(output);
const original = [...old.values()].filter(masked);
assert.equal(original.length, expected, '歷史基準應有 ' + expected + ' 筆同源、|建物差| > 2 m 且 |間距差| < 1 m 的中站側');
const profile = new Map(), file = join(output,'profiles.jsonl');
if (existsSync(file)) {
  for (const line of readFileSync(file,'utf8').trim().split(/\r?\n/)) {
    if (!line) continue;
    const {id,status} = JSON.parse(line);
    profile.set(+id,status);
  }
}

const tally = (list, fn) => {
  const counts = {};
  for (const item of list) {
    const name = fn(item);
    counts[name] = (counts[name] ?? 0) + 1;
  }
  return counts;
};
function stats(values) {
  const a = values.filter(Number.isFinite).sort((x,y) => x-y);
  const last = a.length - 1;
  return !a.length ? { n:0 } : { n:a.length,
    p50:round((a[Math.floor(last/2)] + a[Math.ceil(last/2)]) / 2), p90:round(a[Math.floor(last * .9)]) };
}
const outcome = error => error < -0.01 ? 'improved' : error > 0.01 ? 'worse' : 'stable';
function driver(face, edge) {
  const d = round(Math.abs(face) - Math.abs(edge));
  return d > 0.01 ? 'face' : d < -0.01 ? 'edge' : 'tie';
}
function motion(face, edge) {
  if (Math.abs(face) <= 0.01) return Math.abs(edge) <= 0.01 ? 'stable' : 'edgeOnly';
  if (Math.abs(edge) <= 0.01) return 'faceOnly';
  return Math.sign(face) === Math.sign(edge) ? 'jointOffset' : 'oppositeOffset';
}

function compare(a,b) {
  const r = a ?? b;
  const referenceChanged = a && b && ['x','z','nominal','refId','refEdge','refFace','refGap'].some(k => a[k] !== b[k]);
  const status = !a ? 'entered' : !b ? 'dropped' : referenceChanged ? 'referenceChanged'
    : !same(a) ? (same(b) ? 'newMatch' : 'unmatched')
    : b.category === 'axis' ? 'axis' : !b.gameId ? 'lostHit'
    : b.gameId !== a.gameId ? 'switchedBuilding' : same(b) ? 'retained' : 'unmatched';
  const paired = status === 'retained';
  const threshold = !paired ? 'unpaired' : masked(b) ? 'stillMasked'
    : Math.abs(b.faceDiff) <= 2 ? 'faceWithin2' : 'largeFaceGapAtLeast1';
  const record = { id:r.id, direction:r.direction, road:r.road, district:r.district, x:r.x, z:r.z,
    nominal:r.nominal, status, exitReason:!b ? (profile.get(r.id) ?? 'unreported') : null, threshold,
    oldCategory:a?.category, newCategory:b?.category, oldRefId:a?.refId, newRefId:b?.refId,
    oldGameId:a?.gameId, newGameId:b?.gameId, oldMasked:+masked(a), newMasked:+masked(b) };
  for (const name of ['GameFace','GameEdge','GameGap','AsphaltGap','FaceDiff','EdgeDiff','GapDiff','AllSame','Continuous']) {
    const k = name[0].toLowerCase() + name.slice(1);
    record['old'+name] = a?.[k];
    record['new'+name] = b?.[k];
  }
  for (const k of ['face','edge','gap']) {
    const field = k + 'Diff';
    record[k+'Delta'] = paired ? round(b[field] - a[field]) : null;
    const d = paired ? round(Math.abs(b[field]) - Math.abs(a[field])) : null;
    record[k+'AbsDelta'] = d;
    record[k+'Trend'] = paired ? outcome(d) : null;
  }
  record.motion = paired ? motion(record.faceDelta,record.edgeDelta) : null;
  record.changeDriver = paired ? driver(record.faceDelta,record.edgeDelta) : null;
  record.residualDriver = paired ? driver(b.faceDiff,b.edgeDiff) : null;
  return record;
}

const all = [...new Set([...old.keys(), ...now.keys()])].map(k => compare(old.get(k),now.get(k)));
const fixed = all.filter(r => r.oldMasked);
const lanes = all.filter(r => narrow(r) || (now.has(key(r)) && narrow(now.get(key(r)))));
assert.equal(fixed.length,original.length);
const active = list => list.filter(r => r.status === 'retained');
const overlap = r => r.gameGap < -0.5;
function sideStats(list) {
  const matched = list.filter(same);
  return { n:list.length, categories:tally(list,r => r.category), matched:matched.length,
    masked:matched.filter(masked).length, gapOver2:matched.filter(r => Math.abs(r.gapDiff)>2).length,
    overlapHalf:matched.filter(overlap).length, continuous:matched.filter(r => r.continuous).length,
    absFace:stats(matched.map(r => Math.abs(r.faceDiff))), absEdge:stats(matched.map(r => Math.abs(r.edgeDiff))),
    absGap:stats(matched.map(r => Math.abs(r.gapDiff))) };
}
function regression(list) {
  const pairs = active(list), before = pairs.map(r => old.get(key(r))), after = pairs.map(r => now.get(key(r)));
  return { n:list.length, status:tally(list,r => r.status), exitReason:tally(list.filter(r => r.exitReason),r => r.exitReason),
    transitions:tally(list,r => (r.oldCategory ?? 'missing') + '->' + (r.newCategory ?? 'missing')),
    threshold:tally(list,r => r.threshold), motion:tally(pairs,r => r.motion),
    changeDriver:tally(pairs,r => r.changeDriver), residualDriver:tally(pairs,r => r.residualDriver),
    face:tally(pairs,r => r.faceTrend), edge:tally(pairs,r => r.edgeTrend), gap:tally(pairs,r => r.gapTrend),
    pairedBefore:sideStats(before), pairedAfter:sideStats(after),
    newOverlaps:pairs.filter(r => r.oldGameGap >= -0.5 && r.newGameGap < -0.5).length,
    resolvedOverlaps:pairs.filter(r => r.oldGameGap < -0.5 && r.newGameGap >= -0.5).length,
    newGapOver2:pairs.filter(r => Math.abs(r.oldGapDiff) <= 2 && Math.abs(r.newGapDiff) > 2).length,
    resolvedGapOver2:pairs.filter(r => Math.abs(r.oldGapDiff) > 2 && Math.abs(r.newGapDiff) <= 2).length };
}

// 由同路段兩側中站重建樓距與街寬占比。直接使用 spacing.csv，避免混入不同版本的 wall-width.csv。
function streetStats(data, ids) {
  const a = [];
  for (const id of ids) {
    const l = data.get(id+'/left'), r = data.get(id+'/right');
    if (!same(l) || !same(r) || !narrow(l)) continue;
    const ref = l.refFace+r.refFace, game = l.gameFace+r.gameFace;
    assert(ref>0 && game>0);
    const pct = 100*((l.gameEdge+r.gameEdge)/game - (l.refEdge+r.refEdge)/ref);
    a.push({ref,game,pct});
  }
  return { n:a.length, refWidth:stats(a.map(r => r.ref)), gameWidth:stats(a.map(r => r.game)),
    widthDiff:stats(a.map(r => r.game-r.ref)), absWidthDiff:stats(a.map(r => Math.abs(r.game-r.ref))),
    pctPointDiff:stats(a.map(r => r.pct)), absPctPointDiff:stats(a.map(r => Math.abs(r.pct))) };
}
const both = new Set(active(lanes).map(key));
const laneIds = new Set(lanes.map(r => r.id));
const pairedIds = [...laneIds].filter(id => both.has(id+'/left') && both.has(id+'/right'));
const newMasked = all.filter(r => r.newMasked && !r.oldMasked);
const laneChanges = lanes.filter(r => {
  const a = old.get(key(r)), b = now.get(key(r));
  return !a || !b || fields.some(k => a[k] !== b[k]);
});
const summary = {
  method: {
    key:'R0002 id + direction，固定原始 ' + expected + ' 側。未入選、換棟、參照改變均不計入配對改善。',
    masked:'同源，|faceDiff| > 2 m 且 |gapDiff| < 1 m。faceWithin2 僅指建物差回到 2 m 內。',
    delta:'新減舊，AbsDelta 為絕對誤差新減舊，正值變差。±0.01 m 內列 stable，僅為報表容差。',
    motion:'gapDelta = faceDelta - edgeDelta。jointOffset 同向部分抵銷，oppositeOffset 反向疊加。只描述幾何。',
    drivers:'changeDriver 比較前後建物與街緣位移絕對值，residualDriver 比較新圖兩者的殘餘誤差絕對值。差距 ≤0.01 m 為 tie。',
    narrow:'名義 < 8 m。原始、現況母體各列，同源配對另列。雙側同源才計樓距，街寬占比變化為百分點。',
    precision:'spacing.csv 四位小數重算。P90 取 floor((n-1)×0.9)。退樣無 profiles.jsonl 狀態時為 unreported。'
  },
  fixed:{ segments:new Set(fixed.map(r => r.id)).size, ...regression(fixed), narrow:regression(fixed.filter(narrow)) },
  currentMasked:all.filter(r => r.newMasked).length, newlyMasked:newMasked.map(key),
  narrow:{ ...regression(lanes), changedRows:laneChanges.length,
    before:sideStats([...old.values()].filter(narrow)), after:sideStats([...now.values()].filter(narrow)),
    streets:{ before:streetStats(old,laneIds), after:streetStats(now,laneIds),
      pairedBefore:streetStats(old,pairedIds), pairedAfter:streetStats(now,pairedIds) } },
};
function csv(name,list) {
  const columns = Object.keys(fixed[0]);
  const quote = v => v == null ? '' : typeof v === 'number' ? v : '"' + v.replaceAll('"','""') + '"';
  const lines = list.map(r => columns.map(k => quote(r[k])).join(','));
  writeFileSync(join(output,name+'.csv'), '\ufeff'+[columns.join(','),...lines].join('\n')+'\n');
}
csv('space-regression',fixed);
csv('space-narrow-changes',laneChanges);
writeFileSync(join(output,'space-regression.json'), JSON.stringify(summary,null,2)+'\n');
console.log('固定 ' + expected + ' 側', summary.fixed.status, summary.fixed.threshold, '窄巷變動',laneChanges.length);
