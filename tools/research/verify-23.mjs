// node tools/research/verify-23.mjs <run directory> <game report> <22E frontage directory>
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
const [run, game, baseline] = process.argv.slice(2);
const out = 'docs/qa/taichung-23';
const load = name => JSON.parse(readFileSync(join(run, name), 'utf8'));
const save = (name, obj) => writeFileSync(join(out, name+'.json'), JSON.stringify(obj,null,2)+'\n');
const evidence = {};
for (const label of ['before','after']) {
  const {results, errors} = load(label + '/capture.json');
  assert.deepEqual(errors, []);
  assert.equal(new Set(results.map(r => r.name)).size, 9);
  assert(results.every(r => r.calls > 0 && r.triangles > 0));
  evidence[label] = results;
}
const cameras = rows => rows.map(({name,view,night}) => ({name,view,night}));
assert.deepEqual(cameras(evidence.before), cameras(evidence.after));
save('views', evidence);
for (const tier of ['low','high']) {
  const report = load(tier+'/budget.json');
  assert.equal(report.quality, tier);
  assert.deepEqual(report.errors, []);
  assert.deepEqual(report.views.map(v => v.name), ['city','taiyuan']);
  assert(report.views.every(v => !v.disjoint && v.samples === 48 && v.gpu?.length === 3 && v.gpu.every(Number.isFinite)));
  save(tier, report);
}
// mark-space 以清空建物的分區複算尾端幾何。量測候選格柵，
// 每個 2 道邊框與 5 根橫條。固定預期增量，仍逐欄核對所有標線統計。
const drains = load('marks/mark-drains.json');
assert(drains.frames > 0 && drains.frames * 5 === drains.bars * 2);
save('drains', drains);
const extraTriangles = (drains.frames + drains.bars) * 2;
execFileSync(process.execPath, ['tools/research/verify-22.mjs', run, game, baseline, out, 'docs/qa/taichung-22', String(extraTriangles)], {stdio:'inherit'});
