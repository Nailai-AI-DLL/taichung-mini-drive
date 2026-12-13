// node --import tsx tools/research/land-mesh.mjs <result.json>
// 逐格查輸出至 WebGL 的 Float32 網格，不以原外框或 DTM 節點代替最後輸出。
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { fetchWorld } from '../../src/map/load.ts';
import { buildLand, LAND_COLORS } from '../../src/world/gen/land-cover.ts';
import { terrainSurface } from '../../src/world/gen/terrain.ts';
import { signedArea } from '../../src/world/gen/geom.ts';

const out = process.argv[2];
assert(out);
const w = await fetchWorld('range-a', {
  fetchFn: async (url) => new Response(readFileSync('public' + url)),
  initialTileRadius: Infinity,
});
assert(w.elevation && w.tiles.loaded.size === w.tiles.available.size);
const { bounds, chunkSize } = w.json.meta;
const check = {
  tiles: w.tiles.loaded.size,
  cells: 0,
  filled: 0,
  sources: 0,
  polygons: 0,
  vertices: 0,
  triangles: 0,
  area: 0,
  drawnArea: 0,
  maxGapM: 0,
  maxAreaErrorM2: 0,
  maxTrianglesInCell: 0,
  seams: 0,
  unpaired: 0,
  maxSeamHeightM: 0,
};
const areas = new Map(),
  ids = new Set(),
  segments = new Map();
function edge(p, q, axis, color) {
  if (p[axis] !== q[axis] || p[axis] % chunkSize || p[axis] === bounds[axis / 2] || p[axis] === bounds[axis / 2 + 2])
    return;
  const other = 2 - axis;
  const [a, b] = p[other] < q[other] ? [p, q] : [q, p];
  const k = [color, axis, a[axis], a[other], b[other]].join(',');
  const prev = segments.get(k);
  if (!prev) {
    segments.set(k, [a[1], b[1], p === a]);
    return;
  }
  assert.notEqual(prev[2], p === a, '格界方向重複 ' + k);
  segments.delete(k);
  check.seams++;
  check.maxSeamHeightM = Math.max(check.maxSeamHeightM, Math.abs(a[1] - prev[0]), Math.abs(b[1] - prev[1]));
}
for (const c of w.chunks.values()) {
  if (!c.land?.length) continue;
  check.cells++;
  const ground = terrainSurface(c.rect, w.elevation);
  let count = 0;
  for (const patch of c.land) {
    const [id, kind, rings] = patch;
    const m = buildLand([patch], c.rect, ground);
    if (!m) continue;
    ids.add(id);
    let row = areas.get(patch);
    if (!row) {
      row = {
        source: rings.reduce((s, r, i) => s + (i ? -1 : 1) * Math.abs(signedArea(r)), 0),
        mesh: 0,
        pattern: m.pattern.slice(0, 3),
      };
      areas.set(patch, row);
    }
    count += m.index.length / 3;
    check.vertices += m.position.length / 3;
    const points = [];
    for (let i = 0; i < m.position.length; i += 3) {
      const x = m.position[i],
        y = m.position[i + 1],
        z = m.position[i + 2];
      assert(x >= c.rect.minX && x <= c.rect.maxX && z >= c.rect.minZ && z <= c.rect.maxZ && Number.isFinite(y), id);
      for (let j = 0; j < 3; j++) {
        assert.equal(m.pattern[i + j], row.pattern[j]);
        assert.equal(m.color[i + j], LAND_COLORS[kind][j]);
      }
      check.maxGapM = Math.max(check.maxGapM, Math.abs(y - ground.sampleY(x, z)));
      points.push([x, y, z]);
    }
    for (let k = 0; k < m.index.length; k += 3) {
      const a = points[m.index[k]],
        b = points[m.index[k + 1]],
        d = points[m.index[k + 2]];
      const area = ((b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2])) / 2;
      assert(area > 0, '零面積或反面 ' + id);
      row.mesh += area;
      // 切到 DTM 三角形內部，重心也應貼地。格界端點與兩邊高程分開核對。
      const diff = (a[1] + b[1] + d[1]) / 3 - ground.sampleY((a[0] + b[0] + d[0]) / 3, (a[2] + b[2] + d[2]) / 3);
      check.maxGapM = Math.max(check.maxGapM, Math.abs(diff));
      for (const axis of [0, 2]) {
        edge(a, b, axis, id);
        edge(b, d, axis, id);
        edge(d, a, axis, id);
      }
    }
  }
  if (count) check.filled++;
  check.triangles += count;
  check.maxTrianglesInCell = Math.max(check.maxTrianglesInCell, count);
}
for (const r of areas.values()) {
  check.area += r.source;
  check.drawnArea += r.mesh;
  check.maxAreaErrorM2 = Math.max(check.maxAreaErrorM2, Math.abs(r.source - r.mesh));
}
check.sources = ids.size;
check.polygons = areas.size;
check.unpaired = segments.size;
if (segments.size) console.log([...segments].slice(0, 4));
console.log(check);
writeFileSync(out, JSON.stringify(check, null, 2) + '\n');
assert(check.maxSeamHeightM < 0.001 && check.maxGapM < 0.001 && check.unpaired === 0);
