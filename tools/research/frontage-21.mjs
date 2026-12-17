// Compare two runs of frontage-space.mjs, independent of tile traversal order.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

const [before,after]=process.argv.slice(2);
assert(before && after && before!==after);
const read=(folder,file)=>readFileSync(join(folder,file),'utf8');
const summary=JSON.parse(read(before,'summary.json'));
assert.deepEqual(JSON.parse(read(after,'summary.json')),summary);
const checks={};
for(const file of ['entries.csv','fronts.csv','parking.csv','obscured.csv','sections.csv']){
  const records=folder=>read(folder,file).trim().split(/\r?\n/).sort();
  const a=records(before),b=records(after);
  assert.equal(a.length,b.length,file);
  for(let i=0;i<a.length;i++)assert.equal(a[i],b[i],file+' sorted row '+i);
  checks[file]={records:a.length-1,sha256:createHash('sha256').update(a.join('\n')).digest('hex')};
}
writeFileSync('docs/qa/taichung-21/frontage.json',JSON.stringify({checks,summary},null,2)+'\n');
