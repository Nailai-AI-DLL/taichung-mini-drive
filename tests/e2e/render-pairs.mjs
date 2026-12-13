// node tests/e2e/render-pairs.mjs <before-dist> <after-dist> <out-dir> [--median]
// 串行 AB、BA 各兩輪。每次啟動新的 Chrome，保留原始採樣，避免把幀間隔和 GPU 時間混用。
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const [before, after, out] = process.argv.slice(2);
const median = process.argv.includes('--median');
assert(before && after && out);
mkdirSync(out, { recursive: true });
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const versions = { before, after };
const index = (dir) => sha(join(dir, 'map/range-a/index.json'));
assert.equal(index(before), index(after), '兩版必須使用相同地圖');
const log = {
  index: index(before),
  builds: { before: sha(join(before, 'index.html')), after: sha(join(after, 'index.html')) },
  runs: [],
};
assert.notEqual(log.builds.before, log.builds.after);
for (let pair = 1; pair <= 4; pair++) {
  for (const key of pair % 2 ? ['before', 'after'] : ['after', 'before']) {
    const dest = join(out, pair + '-' + key),
      folder = versions[key];
    assert.equal(sha(join(folder, 'index.html')), log.builds[key]);
    const args = ['tests/e2e/render-budget.mjs', dest, folder, '--land'];
    if (median) args.push('--median');
    execFileSync(process.execPath, args, { stdio: 'inherit' });
    const result = JSON.parse(readFileSync(join(dest, 'budget.json')));
    assert.deepEqual(result.errors, []);
    assert.equal(result.views.length, median ? 16 : 12);
    log.runs.push({ pair, key, ...result });
    writeFileSync(join(out, 'render-pairs.json'), JSON.stringify(log, null, 2) + '\n');
  }
}
