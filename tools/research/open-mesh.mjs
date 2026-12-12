// node --import tsx tools/research/open-mesh.mjs <out.json> [public/map]
// 量測實際地面批次 Float32 三角面，與裁切前的含孔多邊形面積及同點地形比較。
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { fetchWorld } from '../../src/map/load.ts';
import { buildChunk } from '../../src/world/chunks.ts';
import { terrainSurface } from '../../src/world/gen/terrain.ts';
import { signedArea } from '../../src/world/gen/geom.ts';
import { spacesFor, SPACE_COLORS, SPACE_LAYER } from '../../src/world/gen/open-space.ts';

const [out, map = 'public/map'] = process.argv.slice(2);
const w = await fetchWorld('range-a', {
  fetchFn: async (url) => {
    assert(url.startsWith('/map/'));
    return new Response(readFileSync(join(map, url.slice(5))));
  },
  initialTileRadius: Infinity,
});
const patches = spacesFor(w.json.meta);
assert(patches.length && w.elevation && w.tiles.loaded.size === w.tiles.available.size);
const stats = {
  builtAt: w.json.meta.builtAt,
  tiles: w.tiles.loaded.size,
  patches: patches.length,
  chunks: 0,
  triangles: 0,
  samples: 0,
  maxErrorM: 0,
  belowGround: 0,
  outside: 0,
  groups: {},
};
const colors = new Map();
for (const [kind, color] of Object.entries(SPACE_COLORS)) {
  const group = (stats.groups[kind] = { patches: 0, planM2: 0, meshM2: 0, triangles: 0 });
  colors.set(color.join(), group);
}
for (const [, kind, rings] of patches) {
  const group = stats.groups[kind];
  group.patches++;
  for (const [i, r] of rings.entries()) group.planM2 += Math.abs(signedArea(r)) * (i === 0 ? 1 : -1);
}
for (const c of w.chunks.values()) {
  if (!c.openSpaces?.length) continue;
  stats.chunks++;
  const surface = terrainSurface(c.rect, w.elevation);
  const {
    ground: { position: p, color, index },
  } = buildChunk(c, false, w.elevation, undefined, w.json.meta.bounds);
  const { minX, maxX, minZ, maxZ } = c.rect;
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i] * 3,
      b = index[i + 1] * 3,
      d = index[i + 2] * 3;
    const g = colors.get(color.subarray(a, a + 3).join());
    if (!g) continue;
    const area = ((p[b + 2] - p[a + 2]) * (p[d] - p[a]) - (p[b] - p[a]) * (p[d + 2] - p[a + 2])) / 2;
    assert(area > 0, '退化或反向三角形 ' + c.key);
    g.meshM2 += area;
    g.triangles++;
    stats.triangles++;
    const sample = (x, y, z) => {
      stats.samples++;
      const h = y - surface.sampleY(x, z);
      stats.maxErrorM = Math.max(stats.maxErrorM, Math.abs(h - SPACE_LAYER));
      if (h <= 0) stats.belowGround++;
      if (x < minX || x > maxX || z < minZ || z > maxZ) stats.outside++;
    };
    for (const v of [a, b, d]) sample(p[v], p[v + 1], p[v + 2]);
    const mid = (k) => (p[a + k] + p[b + k] + p[d + k]) / 3;
    sample(mid(0), mid(1), mid(2));
  }
}
writeFileSync(out, JSON.stringify(stats, null, 2) + '\n');
console.log(stats);
assert.equal(stats.belowGround + stats.outside, 0);
assert(stats.maxErrorM < 0.001);
for (const group of Object.values(stats.groups)) {
  assert(group.patches > 0 && group.triangles > 0);
  assert(Math.abs(group.planM2 - group.meshM2) < Math.max(0.05, group.planM2 * 0.0001));
}
