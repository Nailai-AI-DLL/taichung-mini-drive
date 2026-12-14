// node tools/research/verify-11.mjs
// 以目前鎖定的 11E 地圖重算離線頁面並核對封存數據。瀏覽器駕駛另行重跑。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = 'docs/qa/taichung-11';
const read = file => readFileSync(join(root,file));
const json = file => JSON.parse(read(file+'.json'));
const sha = data => createHash('sha256').update(data).digest('hex');
const index = sha(readFileSync('public/map/range-a/index.json'));
const world = sha(readFileSync('public/map/range-a/world.json'));
const routes = sha(read('final/routes.json'));
const checkZero = (...values) => values.forEach(v=>assert.equal(v,0));
const marks = json('mark-summary').stats;
assert.equal(marks.sha256,world);
assert.equal(marks.version,readFileSync('map-data.lock','utf8').match(/^commit=(\w+)/m)[1]);
assert.equal(marks.loadedTiles,134);
checkZero(marks.terrain.roadAbove2cm, marks.terrain.allRoadsBelow2cm, marks.junctions.issues.length,
  marks.junctions.missing.length, marks.crossingSegments, marks.render.missing.length);
assert(marks.spacing.maxErrorMM < 1);
assert.equal(json('orders').summary.worldHash,world);
assert.equal(json('lanes').indexSha256,index);
const traffic = json('lanes').stat;
checkZero(traffic.miss, traffic.jumps, traffic.uturn);
for(const count of [15,30,45]) {
  const signal=json('signal-'+count);
  assert.equal(signal.summary.cars,count);
  assert.equal(signal.runs.length,6);
  for(const test of signal.runs)checkZero(test.bad.length,test.red,test.overlapSteps,test.lostWaiting);
}
const entry=json('land/frontage/entry-regression');
assert.equal(entry.fixed.stillBlocked,225);
assert.equal(entry.current.blocked,225);
checkZero(entry.comparable.lost, json('seams').failures.length, json('passages').failures.length,
  json('land').unpaired,json('land').maxSeamHeightM);
for(const [file,count] of [['ramps',25],['ground',1]]) {
  const audit=json(file);
  assert.equal(audit.hash,index);
  assert.equal(audit.results.length,count);
  for(const route of audit.results) {
    assert.deepEqual(route.runs.map(r=>r.speed),file==='ramps'?[35,52]:[12,20]);
    assert(route.runs.every(r=>r.passed));
  }
}
const stream=json('stream');
assert.equal(stream.passes.length,2);
for(const run of stream.passes) {
  assert.equal(run.stops,134);
  checkZero(run.tiles,run.chunks,run.extraEmptyKeys);
}
const short=json('short');
assert.deepEqual(short.results.map(r=>r.id),json('sections').map(r=>r.id));
assert.equal(short.results.length,3);
for(const r of short.results) {
  assert(r.passed && r.areaChecked && r.tiles>0);
  checkZero(r.notReady,r.stats.impacts,r.stats.relocations);
}
const visits=json('final/revisit');
assert.equal(visits.routesHash,routes);
assert.equal(visits.visits.length,20);
assert(visits.visits.every(v=>v.ready));
for(const scan of json('final/scan')) for(const s of scan.scans)checkZero(s.blocked,s.missing);
const smoke=json('final/smoke');
assert(smoke.pass && Object.keys(smoke.checks).length===20);
checkZero(smoke.stream.over33ms);
assert.equal(json('final/joins').source,sha(read('final/drive.json')));
const drive=json('final/drive');
assert.equal(drive.indexHash,index);
assert.equal(drive.routesHash,routes);
assert.equal(drive.runs.length,3);
checkZero(short.errors.length,visits.errors.length,drive.errors.length);
for(const r of drive.runs) {
  assert.equal(r.stop,'complete');
  checkZero(r.notReady,r.stats.impacts,r.stats.relocations);
  assert(r.stats.maxAirborne<=12 && r.maxOffset<1.5 && r.maxDrop<=0.3 && r.timing.fps>=58);
}
const tmp=mkdtempSync(join(tmpdir(),'tc11-'));
try {
  const run=(file,...args)=>execFileSync(process.execPath,['tools/research/'+file+'.mjs',...args]);
  run('sections-11',join(root,'sections'),join(tmp,'sections.js'));
  run('remaining-10',tmp,'11E');
  run('drive-view',join(root,'final'),join(tmp,'view.html'),'11E');
  for(const file of ['sections.js','remaining-summary.json','remaining.js','view.html'])
    assert.equal(sha(readFileSync(join(tmp,file))),sha(read(file==='view.html'?'final/drive-view.html':file)),file);
} finally {
  rmSync(tmp,{recursive:true,force:true});
}
console.log('11E 地圖、標線、通行、車流、載入及三份離線頁面資料相符');
