// node --import tsx tools/research/stream-joins.mjs <10E 報告目錄> <輸出 JSON>
// 圖磚先全部就緒，在固定路線上以實際 ChunkStreamer 找出需要同時換網格的位置。
// 將瀏覽器慢幀並列供定位。這個實驗不重現瀏覽器計時，也不把相近位置視為因果。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchWorld } from '../../src/map/load.ts';
import { ChunkStreamer, DEFAULT_STREAMER } from '../../src/world/streamer.ts';
const [dir, out] = process.argv.slice(2);
assert(dir && out);
const hash = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const read = (f) => JSON.parse(readFileSync(join(dir, f + '.json')));
const routes = read('routes');
const source = process.argv[4] === '11E' ? 'drive' : 'drive-repeat';
const drive = read(source);
assert.equal(hash(join(dir, 'routes.json')), drive.routesHash);
assert.equal(hash('public/map/range-a/index.json'), drive.indexHash);
assert.deepEqual(
  routes.map((q) => q.id),
  drive.runs.map((q) => q.id),
);
const world = await fetchWorld('range-a', {
  fetchFn: async (p) => new Response(readFileSync('public' + p)),
  initialTileRadius: Infinity,
});
assert.equal(world.tiles.loaded.size, world.tiles.available.size);
const rounded = (n) => +n.toFixed(3);
const records = [];
for (const [i, route] of routes.entries()) {
  const run = drive.runs[i];
  let batch = [];
  const live = new Set();
  const s = new ChunkStreamer(world, {
    onLoad(c, m) {
      assert(!live.has(c.key));
      live.add(c.key);
      batch.push({ cell: c.key, buildings: c.buildings.length, peers: [...(m.arcadePeers ?? [])].sort() });
    },
    onUnload(c) {
      assert(live.delete(c.key));
    },
    onFurniture() {},
  });
  const { points } = route;
  s.update(points[0][0], points[0][1], Infinity);
  const initial = live.size;
  const joins = [];
  let samples = 0,
    loaded = 0,
    swaps = 0,
    updates = 0;
  let metres = 0;
  for (let j = 1; j < points.length; j++) {
    const [x, z] = points[j - 1];
    const dx = points[j][0] - x,
      dz = points[j][1] - z;
    const len = Math.hypot(dx, dz);
    const steps = Math.ceil(len);
    for (let k = 1; k <= steps; k++) {
      const along = metres + (len * k) / steps;
      const px = x + (dx * k) / steps,
        pz = z + (dz * k) / steps;
      samples++;
      // 0 ms 預算將獨立生成工作分開。已有接縫的兩側仍由原始邏輯同步替換。
      let pending;
      do {
        const prior = new Set(live);
        batch = [];
        const result = s.update(px, pz, 0);
        assert.equal(result.generated, batch.length);
        assert(!result.pending || result.generated > 0);
        pending = result.pending;
        if (!batch.length) continue;
        updates++;
        loaded += batch.length;
        const rebuilt = batch.filter((q) => prior.has(q.cell)).map((q) => q.cell);
        swaps += rebuilt.length;
        if (batch.length > 1 || rebuilt.length) {
          joins.push({ metres: rounded(along), x: rounded(px), z: rounded(pz), rebuilt, parts: batch });
        }
      } while (pending);
    }
    metres += len;
  }
  assert.equal(rounded(metres), run.length);
  const slow = run.slowFrames.map((f) => {
    const near = joins.filter((g) => Math.abs(g.metres - f.metres) <= 2);
    return {
      time: f.t,
      metres: f.metres,
      ms: f.ms,
      chunks: f.previousWork?.chunks ?? null,
      stream: f.previousWork?.stream ?? null,
      build: f.previousWork?.build ?? null,
      nearby: near.map((g) => ({
        metres: g.metres,
        distance: rounded(Math.hypot(f.x - g.x, f.z - g.z)),
        cells: g.parts.map((q) => q.cell),
      })),
    };
  });
  const record = { id: route.id, samples, initial, updates, loaded, swaps, joins, slow };
  records.push(record);
  console.log(route.id, samples, updates, loaded, swaps, joins.length, slow.length);
}
const result = {
  index: drive.indexHash,
  routes: drive.routesHash,
  source: hash(join(dir, source + '.json')),
  tiles: world.tiles.loaded.size,
  cellSize: world.chunkSize,
  loadRadius: DEFAULT_STREAMER.loadRadius,
  unloadRadius: DEFAULT_STREAMER.unloadRadius,
  method:
    '各路線獨立起跑，已載入所有圖磚。沿預定線每步至多 1 m。排除起點，列出同一次更新多格或替換已存在格子的里程。慢幀列出里程差在 2 m 以內的候選位置。',
  limits:
    '用 0 ms 預算分離可獨立排程的項目。實機預算、車身位置、載入進度不同。只做空間比對，不能證明這些格子就是慢幀的來源。',
  records,
};
writeFileSync(out, JSON.stringify(result, null, 2) + '\n');
