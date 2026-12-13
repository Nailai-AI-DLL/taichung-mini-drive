// node --expose-gc --import tsx tests/e2e/stream-city.mjs [結果.json]
// 本機實際圖磚，沒有瀏覽器、GPU 或 Rapier。以兩趟相反順序檢查滯留、資料及重建相符性。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import { fetchWorld } from '../../src/map/load.ts';
import { chunkTileKey, parseTileKey, TileStreamer } from '../../src/map/tiles.ts';
import { ChunkStreamer } from '../../src/world/streamer.ts';

const out = process.argv[2] ?? 'docs/qa/taichung-9-2026-12-13/final/stream.json';
let inject = null,
  requests = 0;
const world = await fetchWorld('range-a', {
  fetchFn: async (url) => {
    if (url.includes('/tiles/')) {
      requests++;
      if (inject) return inject(url);
    }
    return new Response(readFileSync('public' + url));
  },
});
const cat = world.tiles,
  keys = [...cat.available],
  size = cat.tileSize;
assert(world.elevation && keys.length === 134);
const far = [100000, 100000],
  spawn = world.json.spawn;
const refs = [],
  active = new Map(),
  baseline = new Map(),
  seen = new Set();
const sample = (o) => {
  if (o && global.gc) refs.push(new WeakRef(o));
};
const summary = {
  builtAt: world.json.meta.builtAt,
  tiles: keys.length,
  initialTiles: cat.loaded.size,
  initialChunks: 0,
  passes: [],
  peak: { loaded: 0, inFlight: 0, queued: 0, buildingParts: 0, chunkKeys: 0 },
  changedBatches: 0,
  fetches: 0,
  applied: 0,
  unloaded: 0,
  chunkLoads: 0,
  furnished: 0,
  chunkUnloads: 0,
  revisitedPayloads: 0,
  revisitedMeshes: 0,
};
const hash = () => createHash('sha256');
function digest(m) {
  const h = hash();
  h.update(
    JSON.stringify(m, (_k, v) => {
      if (ArrayBuffer.isView(v)) {
        h.update(v);
        return [v.constructor.name, v.length];
      }
      if (v instanceof Set) return [...v].sort();
      return v;
    }),
  );
  return h.digest('hex');
}
const chunks = new ChunkStreamer(world, {
  onLoad(c, m) {
    assert(!active.has(c.key));
    active.set(c.key, { m });
    summary.chunkLoads++;
    sample(m.buildings.position);
    if (m.land) {
      summary.landLoads = (summary.landLoads ?? 0) + 1;
      sample(m.land.position);
      sample(m.land.pattern);
    }
  },
  onFurniture(c, f) {
    const r = active.get(c.key);
    assert(r && !r.f);
    r.f = f;
    summary.furnished++;
    sample(f.furniture.position);
  },
  onUnload(c) {
    assert(active.delete(c.key));
    summary.chunkUnloads++;
  },
});
const tiles = new TileStreamer(world, {
  onChunksChanged(keys) {
    summary.changedBatches++;
    chunks.invalidateChunks(keys);
  },
});
const terrainKeys = new Map(world.chunks);
summary.terrainAndBaseKeys = terrainKeys.size;
const selector = (key, x, z) => {
  const [i, j] = parseTileKey(key);
  return Math.hypot(
    Math.max(0, Math.abs(x - (i + 0.5) * size) - size / 2),
    Math.max(0, Math.abs(z - (j + 0.5) * size) - size / 2),
  );
};
const center = (key) => parseTileKey(key).map((n) => (n + 0.5) * size);
const subset = (x, z, r) => keys.filter((k) => selector(k, x, z) <= r);
assert.deepEqual(cat.loaded, new Set(subset(spawn.x, spawn.z, chunks.opts.loadRadius)));
chunks.loadAll(spawn.x, spawn.z);
summary.initialChunks = active.size;
assert.equal(active.size, 45);
for (const k of active.keys()) assert(chunks.isReady(k, true));
function clearMeshes() {
  chunks.loadAll(...far);
  assert.equal(active.size, 0);
  assert.equal(chunks.loaded.size, 0);
}
clearMeshes();
function inventory(x, z) {
  const byTile = new Map();
  let count = 0;
  for (const c of world.chunks.values()) {
    const key = chunkTileKey(c.cx, c.cz, world.chunkSize, size);
    if (cat.loaded.has(key)) {
      if (!byTile.has(key)) byTile.set(key, []);
      byTile.get(key).push(c);
      count += c.buildings.length;
    } else {
      assert.equal(c.buildings.length, 0, c.key);
      for (const layer of [c.street, c.furniture])
        for (const k in layer) if (k !== 'viaduct') assert.equal(layer[k].length, 0, c.key + ' ' + k);
    }
  }
  for (const key of cat.loaded) assert(selector(key, x, z) <= tiles.opts.unloadRadius, key);
  summary.peak.buildingParts = Math.max(summary.peak.buildingParts, count);
  summary.peak.chunkKeys = Math.max(summary.peak.chunkKeys, world.chunks.size);
  return byTile;
}
async function settle(x, z) {
  const expected = new Set([...cat.loaded].filter((k) => selector(k, x, z) <= tiles.opts.unloadRadius));
  for (const key of subset(x, z, tiles.opts.loadRadius)) expected.add(key);
  for (let i = 0; i < 100; i++) {
    const before = cat.loaded.size;
    const s = tiles.update(x, z);
    assert.equal(cat.loaded.size, before - s.unloaded + Number(s.applied));
    assert(s.pendingFetches <= tiles.opts.maxConcurrent);
    summary.applied += Number(s.applied);
    summary.unloaded += s.unloaded;
    summary.peak.inFlight = Math.max(summary.peak.inFlight, s.pendingFetches);
    summary.peak.loaded = Math.max(summary.peak.loaded, cat.loaded.size);
    summary.peak.queued = Math.max(summary.peak.queued, s.queued);
    if (!s.pendingFetches && !s.queued) break;
    await tick();
  }
  assert.deepEqual(cat.loaded, expected);
  assert.equal(tiles.inFlight.size + tiles.failures.size + (cat.unavailable?.size ?? 0), 0);
  return inventory(x, z);
}
async function visit(key) {
  const rows = (await settle(...center(key))).get(key);
  assert(rows?.length, key);
  rows.sort((a, b) => a.key.localeCompare(b.key));
  const h = hash();
  let chosen = rows[0],
    max = -1;
  for (const c of rows) {
    h.update(JSON.stringify([c.key, c.buildings, c.street, c.furniture]));
    sample(c.buildings[0]);
    sample(c.street);
    sample(c.furniture);
    const weight = c.buildings.length + Object.values(c.street).reduce((n, a) => n + a.length, 0);
    if (weight > max) {
      max = weight;
      chosen = c;
    }
  }
  const { minX, minZ } = chosen.rect;
  // 僅重建每磚一個高密度代表格，兩階段完成，跨磚開口不在此測試範圍。
  chunks.update(minX + world.chunkSize / 2, minZ + world.chunkSize / 2, Infinity, true, 1);
  assert(chunks.isReady(chosen.key, true));
  const mesh = digest(active.get(chosen.key)),
    data = h.digest('hex');
  if (baseline.has(key)) {
    const before = baseline.get(key);
    assert.equal(data, before.data, key + ' 資料');
    summary.revisitedPayloads++;
    assert.equal(mesh, before.mesh, key + ' 重建');
    summary.revisitedMeshes++;
  } else baseline.set(key, { data, mesh, chosen: chosen.key });
  clearMeshes();
  seen.add(key);
}
async function drain() {
  await settle(...far);
  assert.equal(cat.loaded.size, 0);
  assert.equal(tiles.update(...far).queued, 0);
  for (const [key, original] of terrainKeys) assert.equal(world.chunks.get(key), original, '骨架或地形被移除 ' + key);
  const extra = [...world.chunks.keys()].filter((k) => !terrainKeys.has(k));
  assert.deepEqual(extra, [], '地圖外緣殘留格子');
  await tick();
  global.gc?.();
  await tick();
  global.gc?.();
  const liveAfterGC = global.gc ? refs.filter((r) => r.deref()).length : null;
  if (global.gc) assert.equal(liveAfterGC, 0, '圖磚資料或網格抽樣仍有強引用');
  return {
    tiles: cat.loaded.size,
    chunks: active.size,
    extraEmptyKeys: extra.length,
    retainedBaseKeys: world.chunks.size,
    weakSamples: refs.length,
    liveAfterGC,
  };
}
const route = keys.slice().sort((a, b) => {
  const [x, z] = parseTileKey(a),
    [u, v] = parseTileKey(b);
  return x - u || (x % 2 === 0 ? z - v : v - z);
});
for (const order of [route, route.slice().reverse()]) {
  const start = requests;
  for (const k of order) await visit(k);
  const end = await drain();
  summary.passes.push({ stops: order.length, fetches: requests - start, ...end });
  console.log(summary.passes.at(-1));
  refs.length = 0;
}
summary.fetches = requests;
assert.equal(seen.size, keys.length);
assert.equal(summary.revisitedMeshes, keys.length);
assert.equal(summary.chunkLoads, summary.chunkUnloads);
assert.equal(summary.chunkLoads, summary.furnished);
assert.equal(summary.initialTiles + summary.applied, summary.unloaded);
assert.equal(summary.fetches, summary.unloaded);
assert.equal(summary.changedBatches, summary.applied + summary.unloaded);
summary.sha256 = hash()
  .update(JSON.stringify([...baseline]))
  .digest('hex');
summary.options = tiles.opts;
summary.failureCases = await failureCases();
summary.method =
  '本機正式圖磚，出生 800 m 完整建模，之後以預設 TileStreamer 蛇形巡訪每磚中心、完全移除、反向重跑。每站核對整個駐留集合、全區非駐留層為空、目標磚全量資料 SHA-256，另為該磚一個建築及街道密集格重建兩階段網格並核對 SHA-256。';
summary.limits =
  '完全卸載後，所有地形及骨架格須保留相同物件、零額外空格。弱參照只抽查圖磚物件及網格陣列，非記憶體上限。無實際網路、瀏覽器、GPU、物理引擎或跨磚騎樓驗證。故障注入計數獨立。';
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify(summary, null, 2) + '\n');
console.log(summary);

async function failureCases() {
  const key = keys[0],
    at = center(key);
  const trial = new TileStreamer(world, {}, { loadRadius: 1 });
  let now = 0,
    n = 0;
  trial.clock = () => now;
  const start = requests;
  inject = () => (++n === 1 ? new Response('', { status: 503 }) : Response.json({ tx: 999, tz: 999, buildings: [] }));
  const warn = console.warn;
  const errors = [];
  console.warn = (message) => errors.push(message);
  try {
    for (const delay of [2000, 4000]) {
      trial.update(...at);
      await tick();
      assert.equal(trial.failures.get(key)?.retryAt, now + delay);
      now += delay - 1;
      assert.equal(trial.update(...at).pendingFetches, 0);
      now++;
    }
    inject = null;
    trial.update(...at);
    await tick();
    assert(trial.update(...at).applied && cat.loaded.has(key) && !trial.failures.size);
    trial.update(...far);
    trial.update(...at);
    await tick();
    const late = trial.update(...far);
    assert(!late.applied && !late.queued && !cat.loaded.size);
    inject = () => new Response('', { status: 404 });
    trial.update(...at);
    await tick();
    assert(cat.unavailable.has(key) && !cat.available.has(key) && !trial.failures.size);
    now += 120000;
    assert.equal(trial.update(...at).pendingFetches, 0);
    assert.equal(errors.length, 3);
    assert.equal(requests - start, 5);
    inventory(...far);
    return {
      tile: key,
      http503RetryMs: 2000,
      wrongCoordinatesRetryMs: 4000,
      recovered: true,
      staleReplyDiscarded: true,
      http404Unavailable: true,
      expectedWarnings: errors.length,
    };
  } finally {
    console.warn = warn;
    inject = null;
  }
}
