// node tools/research/entry-refresh.mjs <輸出目錄> [地圖根目錄] [--8a] [--install]
// 重新規劃後另啟程序重建整區，覆核真正載入的路徑。預設不寫回遊戲或覆蓋 7C 參考列。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const [out, map = 'public/map'] = args.filter((v) => v !== '--install' && v !== '--8a');
const eight = args.includes('--8a');
const base = eight ? 'docs/qa/drive-8-2026-12-12/map/frontage' : 'docs/qa/city-scale-2026-12-12/frontage';
assert(out && resolve(out) !== resolve(base), '請指定新的輸出目錄');
const plan = join(out, 'plan');
const routes = join(plan, 'routes.json');
const sweep = ['--import', 'tsx', 'tools/research/frontage-space.mjs'];
const run = (...argv) => execFileSync(process.execPath, argv, { stdio: 'inherit' });
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
run(...sweep, plan, map, join(base, 'fronts.csv'), '--plan');
run(...sweep, out, map, join(base, 'fronts.csv'), '--routes=' + routes);
run('tools/research/entry-regression.mjs', base, out, out, eight ? '--8a' : '--7c');
const rows = read(routes);
const stats = read(join(out, 'summary.json'));
const report = read(join(out, 'entry-regression.json'));
assert.equal(rows.length, new Set(rows.map((r) => r.target + '#' + r.bay)).size, '重複開間');
for (const key of ['pathCandidates', 'pathPass', 'pathRecovered']) assert.equal(stats[key], rows.length, key);
assert.equal(report.paths.n, rows.length, '重放與規劃不同');
copyFileSync(routes, join(out, 'routes.json'));
if (args.includes('--install')) {
  assert.equal(report.comparable.lost, 0, '既有通路退化，未覆寫遊戲路徑');
  copyFileSync(routes, 'src/world/gen/arcade-routes.json');
}
