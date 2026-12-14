// 三項離線圖層都由執行端按地圖版本選取。先重生並核對整組，再更新專案。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [action, root = 'public/map'] = process.argv.slice(2);
assert(['refresh', 'verify'].includes(action));
const json = file => JSON.parse(readFileSync(file, 'utf8'));
const { meta } = json(join(root, 'range-a/index.json'));
assert.equal(meta.area, 'range-a');
assert(meta.builtAt && meta.osmTimestamp);
const target = 'src/world/gen';
const layers = ['open-space', 'land-cover', 'approach-marks'];
function verify(dir) {
  for (const key of layers) {
    const data = json(join(dir, key + '.json'));
    const hint = key + ' 與圖資不符，請執行 npm run map:layers';
    assert.equal(data.builtAt, meta.builtAt, hint);
    assert.equal(data.osmTimestamp, meta.osmTimestamp, hint);
    if (key === 'land-cover') {
      assert.deepEqual(data.origin, meta.origin, hint);
      assert.deepEqual(data.bounds, meta.bounds, hint);
    }
    for (const field of key === 'approach-marks' ? ['arrows', 'boxes'] : ['patches']) {
      assert(Array.isArray(data[field]) && data[field].length, hint);
      console.log(key, field, data[field].length);
    }
  }
}

if (action === 'refresh') {
  assert.equal(root, 'public/map');
  const dir = mkdtempSync(join(tmpdir(), 'map-layers-'));
  try {
    for (const key of layers)
      execFileSync(process.execPath, ['--import', 'tsx', 'tools/research/' + key + '.mjs', dir], {stdio:'inherit'});
    verify(dir);
    for (const key of layers) copyFileSync(join(dir, key + '.json'), join(target, key + '.json'));
  } finally {
    rmSync(dir, {recursive:true, force:true});
  }
}
verify(target);
