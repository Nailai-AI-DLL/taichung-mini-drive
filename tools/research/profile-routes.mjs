// node tools/research/profile-routes.mjs <輸出路線.json>
// 47 個分段加上敦化路雙向三條線與環中東路北向分流。每段一條 12 m 直行軌跡。
// 從量化路軸中點前後 6 m 的弦取方向，靠右行車。路線由本版產生，不作舊圖校正依據。
import { readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import assert from 'node:assert/strict';
const read = (path) => JSON.parse(readFileSync(path, 'utf8'));
const rules = read('data/osm/derived/section-profiles-range-a.json');
// 可用第三個參數選取從 6C-2 開始新增的斷面，舊版 51 條仍可獨立重播。
const blocks = process.argv[3] === '8A';
const scale = process.argv[3] === '9A';
const district = process.argv[3] === '10A';
// node --import tsx tools/research/profile-routes.mjs routes.json 18D
const selectedProfiles = process.argv[3] === '20D' ? (await import('../map-build/lib/street-scale-20.ts')).streetScale20
  : process.argv[3] === '19B' ? (await import('../map-build/lib/street-scale-19.ts')).streetScale19
  : process.argv[3] === '18D' ? (await import('../map-build/lib/street-scale-18.ts')).streetScale18 : undefined;
const city = !!selectedProfiles || district || scale || blocks || process.argv[3] === '7A';
const key = (r) => [r.osmId, ...r.start].join('/');
const previous = new Set(read('docs/qa/street-refinement-2026-12-12/sections.json').flatMap((t) => t.rules.map(key)));
assert.equal(previous.size, 47);
const through7 = new Set(read('docs/qa/city-scale-2026-12-12/sections.json').flatMap(t => t.rules.map(key)));
assert.equal(through7.size, 230);
const through8 = new Map(read('docs/qa/drive-8-2026-12-12/map/sections.json').flatMap(t => t.rules.map(r => [key(r), r])));
assert.equal(through8.size, 270);
const through9 = new Map(read('docs/qa/taichung-9-2026-12-13/scale/sections.json').flatMap(t => t.rules.map(r => [key(r), r])));
assert.equal(through9.size, 349);
if (district) {
  const current = new Map(rules.flatMap(t => t.rules.map(r => [key(r), r])));
  for (const [id, row] of through9) assert.deepEqual(current.get(id), row, '既有校正段異動 ' + id);
}
const { roads } = read('public/map/range-a/index.json');
const result = [];
function route(r, refs, at) {
  const p = r.pts;
  const stations = [0];
  for (let i = 2; i < p.length; i += 2)
    stations.push(stations.at(-1) + Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]) / 10);
  // 負里程自尾端量起，敦化路西段的 OSM 原始起點在綠帶範圍外。
  const s = at < 0 ? stations.at(-1) + at : (at ?? stations.at(-1) / 2);
  assert(s >= 6 && s + 6 <= stations.at(-1), r.name);
  const point = (t) => {
    const i = stations.findIndex((x) => x >= t);
    const f = (t - stations[i - 1]) / (stations[i] - stations[i - 1]);
    return [0, 1].map((k) => (p[2 * i - 2 + k] * (1 - f) + p[2 * i + k] * f) / 10);
  };
  const [a, b] = point(s - 6),
    [c, d] = point(s + 6);
  const l = Math.hypot(c - a, d - b),
    dx = (c - a) / l,
    dz = (d - b) / l;
  const right = r.width < 5 ? 0 : r.oneway ? (r.lanes === 2 ? r.width / 4 : 0) : r.width / 4;
  assert(l > 11.5, r.name);
  result.push({
    id: r.osmId + '-' + p[0] + '-' + p[1],
    name: r.name,
    refs,
    x: (a + c) / 2 - right * dz,
    z: (b + d) / 2 + right * dx,
    dx,
    dz,
  });
}
for (const { osmId, rules: list } of rules)
  for (const row of list) {
    const id = key(row);
    // 9A 重新校正永春東七路，仍保留原本的節點與 R0002 編號。
    const selected = selectedProfiles ? selectedProfiles.some(p=>key(p)===id) : district ? !through9.has(id) : scale ? through9.has(id) && !isDeepStrictEqual(through8.get(id), row)
      : blocks ? through8.has(id) && !through7.has(id)
      : city ? through7.has(id) && !previous.has(id) : previous.has(id);
    if (!selected) continue;
    const r = roads.filter((t) => t.osmId === osmId && t.pts[0] === row.start[0] && t.pts[1] === row.start[1]);
    assert.equal(r.length, 1);
    assert.deepEqual(r[0].pts.slice(-2), row.end);
    route(r[0], row.refs);
  }
if (!city) {
  assert.equal(result.length, 47);
  for (const id of [584334879, 584334881, 584334882, 205604288])
    route(
      roads.find((r) => r.osmId === id),
      id === 205604288 ? [11463] : id === 584334879 ? [12446, 12471] : [id === 584334881 ? 12446 : 12471],
      id === 205604288 ? 18 : id === 584334881 ? -33 : undefined,
    );
  assert.equal(new Set(result.map((r) => r.id)).size, 51);
} else {
  assert.equal(result.length, selectedProfiles ? selectedProfiles.length : district ? rules.flatMap(t => t.rules).length - through9.size : scale ? through9.size - through8.size + 1 : blocks ? 40 : 183);
  assert.equal(new Set(result.map((r) => r.id)).size, result.length);
}
writeFileSync(process.argv[2], JSON.stringify(result, null, 2) + '\n');
