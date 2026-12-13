// node tools/research/drive-replay.mjs <完整長跑目錄> <輸出的 routes.json>
// RAF 統計只提供時間窗。保留該窗全部里程及前後緩衝，以原本的轉向測試重跑，不能推定是哪一個座標慢。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, file] = process.argv.slice(2);
assert(dir && file);
const input = readFileSync(join(dir, 'routes.json'));
const routes = JSON.parse(input);
const drive = JSON.parse(readFileSync(join(dir, 'drive.json')));
assert.equal(createHash('sha256').update(input).digest('hex'), drive.routesHash);
assert.deepEqual(
  drive.runs.map((r) => r.id),
  routes.map((r) => r.id),
);
const replay = [];
for (const [i, run] of drive.runs.entries()) {
  const { points, speed } = routes[i];
  const dist = [0];
  for (let j = 1; j < points.length; j++) {
    dist.push(dist.at(-1) + Math.hypot(points[j][0] - points[j - 1][0], points[j][1] - points[j - 1][1]));
  }
  assert.equal(+dist.at(-1).toFixed(3), run.length);
  for (const [j, w] of run.windows.entries()) {
    if (!w.over34) continue;
    const start = run.windows[j - 1]?.metres ?? 0;
    const end = w.metres;
    const a = Math.max(
      0,
      dist.findLastIndex((d) => d <= start - 180),
    );
    const b = dist.findIndex((d) => d >= end + 90);
    const last = b < 0 ? dist.length - 1 : b;
    const source = { id: run.id, window: j, start, end, from: +dist[a].toFixed(3), to: +dist[last].toFixed(3) };
    // cross-city.mjs 依序交替日夜。每個區間同一頁各重跑兩次。
    for (let pass = 1; pass <= 4; pass++) {
      replay.push({ id: [run.id, j, pass].join('-'), speed, source, points: points.slice(a, last + 1) });
    }
    console.log(source);
  }
}
writeFileSync(file, JSON.stringify(replay, null, 2) + '\n');
