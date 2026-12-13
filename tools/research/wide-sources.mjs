// node --import tsx tools/research/wide-sources.mjs <current.csv> <profiles.jsonl> <out-dir> [wide-sources.json|wide-regression.csv]
// 以 R0002 三站法線直接切 R0003 向量與遊戲 XZ 三角形，保留每個連續區間。
// 僅診斷來源，不影響原斷面判準。線上正方向 (dz, -dx)，範圍 ±60 m，單位公尺。
import { identifyStreet } from './road-identity.mjs';
import { hit, interval, merge } from './mesh-cuts.mjs';
import assert from 'node:assert/strict';
import { readFileSync as read, writeFileSync as write, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fetchWorld } from '../../src/map/load.ts';
import { buildChunk } from '../../src/world/chunks.ts';
import { calibrateCorridors } from '../map-build/lib/corridors.ts';

const [csv, profiles, out, baseline] = process.argv.slice(2);
assert(out, '需要 current.csv、profiles.jsonl 與輸出目錄');
const { GOV = 'data/gov/roads', GAME = 'public/map', AUDIT = 'data/osm/derived/corridors-range-a.json' } = process.env;
const [headline, ...lines] = read(csv, 'utf8').trim().split(/\r?\n/);
const keys = headline.split(',');
assert.equal(keys[0], 'r0002_id');
const selected = new Map();
for (const line of lines) {
  // road_sections.py 輸出，路名、地區取自不含分隔符號的市府路名表。
  const cells = line.split(',');
  assert.equal(cells.length, keys.length, 'CSV 欄位數異常');
  const r = Object.fromEntries(keys.map((k, i) => [k, cells[i]]));
  if (+r.consistent && +r.ref_width >= 40) selected.set(+r.r0002_id, r);
}
if (!selected.has(64709)) selected.set(64709, null); // 舊版曾納入的雙十路一段，另列退出原因
// Optional previous wide-sources.json keeps exits visible. Include a canal control in its own class.
if (baseline) {
  // 正式報告只保留寬路比較表。僅從第一欄取固定編號，所有法線與寬度均須再量。
  const raw = read(baseline, 'utf8');
  let ids;
  if (baseline.endsWith('.csv')) {
    const [header, ...rows] = raw.trim().split(/\r?\n/);
    assert(header.startsWith('id,road,group,'));
    ids = rows.map(row => Number(row.split(',')[0].replaceAll('"','')));
  } else ids = JSON.parse(raw).map(t => t.id);
  assert(ids.length && ids.every(id => Number.isSafeInteger(id) && id > 0) && new Set(ids).size === ids.length);
  for (const id of ids) if (!selected.has(id)) selected.set(id,null);
  selected.set(15791,null);
}
const targets = [];
for (const line of read(profiles, 'utf8').trim().split(/\r?\n/)) {
  const p = JSON.parse(line);
  if (!selected.has(+p.id)) continue;
  const row = selected.get(+p.id);
  assert.deepEqual(p.samples.map(s => +s.ds), [-6, 0, 6]);
  assert(Math.abs(Math.hypot(p.dx, p.dz) - 1) < 1e-4);
  if (row) {
    assert.equal(+row.ref_width, +p.nominal);
    assert.equal(row.road, p.road);
    assert(Math.hypot(row.x - p.samples[1].x, row.z - p.samples[1].z) < 0.02, 'CSV 與法線中點不符');
  }
  targets.push({
    id: +p.id, road: p.road, district: p.district, nominal: +p.nominal, status: p.status, current: row,
    sections: p.samples.map(s => ({
      d: +s.ds, x: +s.x, z: +s.z, u: +p.dz, v: -p.dx, cuts: [], inside: false,
      ap: [], sw: [], med: [], junc: [], full: [], ways: {},
    })),
  });
}
assert.deepEqual(targets.map(t => t.id).sort(), [...selected.keys()].sort(), '法線清單有重複或缺少目標');
const samples = targets.flatMap(t => t.sections);
const {origin} = JSON.parse(read(join(GAME, 'range-a/index.json'))).meta;
const d = read(join(GOV, 'shp/surface/114期末_R0003_1106.shp'));
assert.equal(d.readInt32LE(108), 15);
assert.equal(d.length, 108 + d.readInt32BE(104) * 2);
const parts = d.readInt32LE(144), count = d.readInt32LE(148), start = 152 + parts * 4;

// 負向 60 m 外的交點仍影響第一個區間的內外關係。
for (let p = 0; p < parts; p++) {
  const first = d.readInt32LE(152 + 4 * p), end = p === parts - 1 ? count : d.readInt32LE(156 + 4 * p);
  let x, z;
  for (let i = first; i < end; i++) {
    const X = d.readDoubleLE(start + 16 * i) - origin.e, Z = origin.n - d.readDoubleLE(start + 16 * i + 8);
    if (i > first) for (const q of samples) {
      const h = hit(q, x, z, X, Z);
      if (h < -60) q.inside = !q.inside;
      else if (h <= 60) q.cuts.push(h);
    }
    x = X; z = Z;
  }
}
for (const q of samples) {
  q.cuts.sort((a,b) => a - b);
  if (q.inside) q.cuts.unshift(-60);
  if (q.cuts.length % 2) q.cuts.push(60);
  q.ref = [];
  for (let i = 0; i < q.cuts.length; i += 2) q.ref.push(q.cuts.slice(i, i + 2));
  delete q.cuts;
  delete q.inside;
}

const w = await fetchWorld('range-a', {
  fetchFn: async url => new Response(read(join(GAME, url.slice(5)))),
  initialTileRadius: Infinity,
});
assert.equal(w.tiles.loaded.size, w.tiles.available.size);
const audit = new Map(), observations = new Map(), transitions = new Map();
if (existsSync(AUDIT)) {
  const items = JSON.parse(read(AUDIT));
  assert.equal(items.length, w.json.meta.stats.corridorsCalibrated, '建圖稽核檔與圖資數量不符');
  for (const a of items) audit.set(a.osmId, a);
  // 只在記憶體中的骨架副本回復寬度，驗證連當初未通過篩選的路段也可追溯。
  const { roads, meta } = JSON.parse(read(join(GAME, 'range-a/index.json')));
  // 局部分幅在多站校正之後處理。重播只還原記憶體中的副本，斷面量測仍使用最終圖資。
  if (meta.stats.sectionProfiles) {
    const split = JSON.parse(read(join(dirname(AUDIT), 'section-profiles-range-a.json')));
    assert.equal(split.length, meta.stats.sectionProfiles);
    for (const t of split) {
      const i = roads.findIndex(r => r.osmId === t.osmId);
      assert(i >= 0);
      assert.deepEqual(roads.slice(i, i+t.after.length), t.after);
      roads.splice(i,t.after.length,t.before);
      transitions.set(t.osmId, t);
    }
  }
  if (meta.stats.laneProportionsCalibrated) {
    const lanes = JSON.parse(read(join(dirname(AUDIT), 'lane-proportions-range-a.json')));
    assert.equal(lanes.length, meta.stats.laneProportionsCalibrated);
    for (const t of lanes) {
      const road = roads.find(r => r.osmId === t.osmId);
      assert.deepEqual({ width:road.width, sidewalk:road.sidewalk }, t.after);
      Object.assign(road, t.before);
      transitions.set(t.osmId, t);
    }
  }
  if (meta.stats.corridorTransitions) {
    const changed = JSON.parse(read(join(dirname(AUDIT), 'corridor-transitions-range-a.json')));
    assert.equal(changed.length, meta.stats.corridorTransitions);
    for (const t of changed) {
      const road = roads.find(r => r.osmId === t.osmId);
      assert.deepEqual({ width:road.width, sidewalk:road.sidewalk, pts:road.pts }, t.after);
      Object.assign(road, t.before);
      transitions.set(t.osmId, t);
    }
  }
  for (const road of roads) {
    const a = audit.get(road.osmId);
    if (a && road.width === a.after.width && road.sidewalk === a.after.sidewalk)
      Object.assign(road, a.before, { lanes: a.lanesBefore });
  }
  const [minX,minZ,maxX,maxZ] = meta.bounds;
  const replay = calibrateCorridors(roads, GOV, origin, {minX,minZ,maxX,maxZ},
    (id, count, iqr) => observations.set(id, {count, iqr}));
  assert.deepEqual(JSON.parse(JSON.stringify(replay)), items, '道路校正重播不一致');
}

// 與 road-sections.mjs 相同的合成，另以原始標線重建 full，檢查雙黃補面。
// 分別建立每條路的柏油以歸屬來源。人行道必須整格生成，否則鄰幅偵測會失效。
const orig = new Map(w.json.roads.map(r => [r.osmId, r]));
for (const c of w.chunks.values()) {
  const near = samples.filter(q => c.rect.maxX > q.x-100 && c.rect.minX < q.x+100 &&
    c.rect.maxZ > q.z-100 && c.rect.minZ < q.z+100);
  if (!near.length) continue;
  const run = (roads, street) => buildChunk({
    // 只保留道路兩側鋪面與路緣，不把街廓內的開放空間併入向量區間。
    ...c, roads, openSpaces: [], areas: [], waterways: [], buildings: [], landmarks: [], street,
    furniture: { trees: [], treeKinds: [], signals: [], busStops: [], signs: [], scooters: [], lights: [] },
  }, false, w.elevation, [], w.json.meta.bounds);
  const base = { junctions: [], strips: [], crosswalks: [], medians: [] };
  const m = run(c.roads, { ...base, junctions: c.street.junctions, medians: c.street.medians });
  const j = run([], { ...base, junctions: c.street.junctions });
  const full = run(c.roads, c.street);
  for (const q of near) {
    interval(q, m.roadSurface, q.ap);
    interval(q, m.ground, q.sw);
    interval(q, m.roadMarks, q.med);
    interval(q, j.roadSurface, q.junc);
    interval(q, full.roadSurface, q.full);
  }
  for (const r of c.roads) {
    if (!r.pts.length || r.elev?.some(e => e > 0.05)) continue;
    const a = run([r], base), o = orig.get(r.osmId);
    for (const q of near) {
      const h = [];
      interval(q, a.roadSurface, h);
      if (!h.length) continue;
      const key = r.osmId;
      const rec = q.ways[key] ??= {
        name: r.name ?? o?.name, kind: r.highway, oneway: r.oneway, width: r.width, sw: r.sidewalk,
        lanes: o?.lanes, from: o?.widthFrom, ap: [], axis: [],
      };
      rec.ap.push(...h);
      for (let i = 1; i < r.pts.length; i++) {
        const t = hit(q, ...r.pts[i-1], ...r.pts[i]);
        if (Math.abs(t) < 65) rec.axis.push(t);
      }
    }
  }
}

const rows = [['id','road','ds','x','z','nominal','raster_ref','raster_game','raster_error',
  'ref_intervals','game_intervals','asphalt','sidewalk_and_curb_base','median_layer','junctions','osm_asphalt','audit_stations']];
const fmt = a => a.map(([l,h]) => l.toFixed(2)+'..'+h.toFixed(2)).join(' | ');
for (const t of targets) for (const q of t.sections) {
  q.all = merge([...q.ap, ...q.sw, ...q.med]);
  q.live = merge([...q.full, ...q.sw, ...q.med]);
  for (const key of ['ap','sw','med','junc','full']) q[key] = merge(q[key]);
  const ways = [], stations = [];
  for (const [id,r] of Object.entries(q.ways)) {
    r.ap = merge(r.ap);
    if (audit.size) r.observations = observations.get(+id) ?? {count: 0, iqr: null};
    ways.push(id+' '+(r.name || r.kind)+' '+r.width+'+'+r.sw+' @ '+fmt(r.ap));
    const a = audit.get(+id);
    if (!a) continue;
    const corrected = transitions.get(+id)?.before ?? { width:r.width, sidewalk:r.sw };
    assert(a.after.width === corrected.width && a.after.sidewalk === corrected.sidewalk, '校正資料不同步 '+id);
    r.audit = {
      before: a.before, inner: a.inner, outer: a.outer, total: a.stations.length,
      local: a.stations.filter(s => s.id === t.id).length,
      sources: [...new Set(a.stations.map(s => s.id))],
    };
    stations.push(id+' '+r.audit.local+'/'+r.audit.total);
  }
  rows.push([t.id,t.road,q.d,q.x.toFixed(2),q.z.toFixed(2),t.nominal,t.current?.gov_span,
    t.current?.street_span,t.current?.delta,fmt(q.ref),fmt(q.all),fmt(q.ap),fmt(q.sw),fmt(q.med),
    fmt(q.junc),ways.join(' ; '),stations.join(' ; ')]);
}
const cell = v => v == null ? '' : '"' + String(v).replaceAll('"', '""') + '"';
// Replay the original gap rule continuously, keeping side hits and unstable samples separate.
function nearest(intervals, gap) {
  const runs = [];
  for (const [a,b] of intervals) {
    if (!runs.length || runs.at(-1)[1]+gap < a) runs.push([a,b]);
    else runs.at(-1)[1] = b;
  }
  const dist = ([a,b]) => Math.max(a,-b);
  const best = runs.sort((a,b) => dist(a)-dist(b))[0];
  if (best && best[0]>-60 && best[1]<60 && dist(best)<=Math.max(2,gap/2)) return best;
  return null;
}
const mid = a => a.sort((x,y) => x-y)[1];
const span = ([a,b]) => b-a;
const range = a => Math.max(...a)-Math.min(...a);
const comparison = [['id','road','raster_status','raster_error','vector_status','gov','game','error','left','right','over_2_stations']];
for (const t of targets) {
  const gap = Math.min(10,t.nominal*.2);
  for (const q of t.sections) {
    q.reference = nearest(q.ref, gap);
    q.envelope = nearest(q.live, gap);
    q.street = identifyStreet(q,t.road,t.nominal,q.envelope);
  }
  const result = [t.id,t.road,t.status,t.current?.delta];
  if (t.sections.some(q => !q.reference || !q.street)) {
    comparison.push([...result,'incomplete',null,null,null,null,null,null]);
    continue;
  }
  const ref = t.sections.map(q => span(q.reference)), game = t.sections.map(q => span(q.street));
  const drift = mid(t.sections.map(q => (q.reference[0]+q.reference[1])/2));
  const state = Math.max(range(ref),range(game))>1.5 ? 'unstable'
    : Math.max(Math.abs(mid(ref)-t.nominal),Math.abs(drift))>t.nominal*.1 ? 'inconsistent' : 'ok';
  const metrics = [mid(ref),mid(game),mid(game)-mid(ref),
    mid(t.sections.map(q => q.street[1]-q.reference[1])),
    mid(t.sections.map(q => q.reference[0]-q.street[0]))];
  comparison.push([...result,state,...metrics.map(v => v.toFixed(4)),
    t.sections.filter(q => Math.abs(span(q.street)-span(q.reference))>2).length]);
}
mkdirSync(out, { recursive: true });
const changes = [['id','road','ds','envelope','identified','reference']];
for (const t of targets) for (const q of t.sections) {
  if (q.street && q.envelope && (q.street[0]!==q.envelope[0] || q.street[1]!==q.envelope[1]))
    changes.push([t.id,t.road,q.d,fmt([q.envelope]),fmt([q.street]),fmt([q.reference])]);
}
write(join(out,'identity.csv'),'\ufeff'+changes.map(r=>r.map(cell).join(',')).join('\n')+'\n');
write(join(out, 'wide-vector.csv'), '\ufeff'+comparison.map(r => r.map(cell).join(',')).join('\n')+'\n');
write(join(out, 'wide-sources.csv'), '\ufeff'+rows.map(r => r.map(cell).join(',')).join('\n')+'\n');
write(join(out, 'wide-sources.json'), JSON.stringify(targets, (k,v) => typeof v === 'number' ? +v.toFixed(6) : v)+'\n');
console.log(targets.length, '處', samples.length, '站，含市府與遊戲區間，建圖校正記錄', audit.size);
