// node tools/research/verify-22.mjs <run directory> <game report> <baseline frontage folder>
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const [run, game, baseline] = process.argv.slice(2);
const out = process.argv[5] ?? 'docs/qa/taichung-22';
const old = process.argv[6] ?? 'docs/qa/taichung-21/streets';
const prior = process.argv[6] ? readFileSync(join(old,'comparison.json'),'utf8') : null;
const previous = prior && JSON.parse(prior);
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const save = (name, data) => writeFileSync(join(out, name + '.json'), JSON.stringify(data, null, 2) + '\n');
execFileSync(process.execPath, ['tools/research/verify-21.mjs', run, game, out]);
const quality = read(join(run, 'quality/capture.json'));
assert.deepEqual(quality.errors, []);
assert.equal(quality.results.length, 16);
for (const scene of ['avenue', 'avenue-drive', 'shop-night', 'west-night']) {
  const rows = quality.results.filter(r => r.name === scene);
  assert.deepEqual(rows.map(r => r.quality), ['balanced', 'low', 'high', 'balanced']);
  assert(rows.every(r => r.vehicles > 0 && r.triangles > 0));
}
save('quality', quality);
const before = read(join(old, 'budget.json'));
const after = read(join(out, 'budget.json'));
assert.deepEqual(after.views.map(v => v.name), before.views.map(v => v.name));
const runs = [after, ...[2, 3].map(n => read(join(run, 'repeat' + n, 'budget.json')))];
for (const [i, result] of runs.entries()) {
  assert.deepEqual(result.errors, []);
  assert.equal(result.chrome, after.chrome);
  assert.deepEqual(result.views.map(v => v.name), after.views.map(v => v.name));
  assert(result.views.every(v => v.samples === 48 && !v.disjoint && v.gpu?.length === 3 && v.gpu.every(Number.isFinite)));
  if (i) save('repeat' + (i + 1), result);
}
const comparison = after.views.map((v, i) => {
  const b = before.views[i];
  const trials = runs.map(r => r.views[i].gpu[2]);
  return { name: v.name, previousP95: previous?.find(row => row.name === b.name)?.medianP95 ?? b.gpu[2], trials, medianP95: [...trials].sort((a,b) => a-b)[1],
    previousTriangles: b.tri, triangles: v.tri, reductionPercent: +(100 * (1 - v.tri / b.tri)).toFixed(2) };
});
for (const name of ['entries', 'fronts', 'obscured', 'parking', 'sections']) {
  const file = name + '.csv';
  assert(readFileSync(join(run, 'frontage', file)).equals(readFileSync(join(baseline, file))), file);
}
const expectedMarks = read(join(old, 'marks.json'));
if (process.argv[7]) expectedMarks.stats.render.markTriangles += Number(process.argv[7]);
assert.deepEqual(read(join(out, 'marks.json')), expectedMarks);
save('comparison', comparison);
console.table(comparison);
