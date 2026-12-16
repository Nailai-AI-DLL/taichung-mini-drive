// node tools/research/section-candidates.mjs <current.csv> <out-dir> [profiles.jsonl] [8A|9A|18A]
// 只列查核方向。道路索引沒有路口面、分隔帶和建物，不能據此直接覆寫道路。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import Flatbush from 'flatbush';
import { sectionBaselines } from './section-baselines.mjs';

const index = 'public/map/range-a/index.json';
const over = (delta) => Math.abs(delta) > 2;
const median = (values) => values.sort((a, b) => a - b)[1];

// road_sections.py 的輸出。只比較穩定且 R0002 / R0003 一致的列。
export function sections(text) {
  const [header, ...lines] = text.trim().split(/\r?\n/);
  const fields = header.split(',');
  assert.equal(fields[0], 'r0002_id');
  const data = new Map();
  for (const line of lines) {
    const cells = [...(line + ',').matchAll(/("(?:[^"]|"")*"|[^,]*),/g)]
      .map((m) => m[1].replace(/^"|"$/g, '').replaceAll('""', '"'));
    assert.equal(cells.length, fields.length);
    const r = Object.fromEntries(fields.map((key, j) => [key,
      ['road', 'district'].includes(key) ? cells[j] : cells[j] === '' ? NaN : Number(cells[j]),
    ]));
    const id = r.r0002_id;
    assert(Number.isSafeInteger(id) && [0, 1].includes(r.consistent));
    if (!r.consistent) continue;
    assert(!data.has(id), 'R0002 編號重複 ' + id);
    for (const key of ['x', 'z', 'heading', 'ref_width', 'gov_span', 'street_span', 'centre_delta',
      'gov_fill', 'street_fill', 'asphalt_fill']) assert(Number.isFinite(r[key]), key + ' 缺少數值 ' + id);
    assert.equal(r.delta, r.street_span - r.gov_span, 'delta 不符 ' + id);
    data.set(id, r);
  }
  assert(data.size > 0, '沒有可用斷面');
  return data;
}

function probe(r, profile) {
  // CSV 只有三站中位數。heading 已四捨五入且 centre_delta 已扣除 R0003 偏移，
  // 因此這條中點法線只用來篩選，不推算兩端，也不推斷每站是否超差。
  if (!profile) {
    const rad = r.heading * Math.PI / 180;
    return { dx: Math.sin(rad), dz: -Math.cos(rad),
      samples: [{ x: r.x, z: r.z, street: [r.street_span, r.centre_delta] }] };
  }
  const { samples, dx, dz } = profile;
  const id = r.r0002_id;
  assert(profile.status === 'ok' && profile.road === r.road && profile.nominal === r.ref_width, '法線資料不同 ' + id);
  assert.deepEqual(samples.map((s) => s.ds), [-6, 0, 6]);
  assert(Math.abs(Math.hypot(dx, dz) - 1) < 1e-6 && Math.hypot(samples[1].x - r.x, samples[1].z - r.z) < 0.01);
  const direction = r.heading * Math.PI / 180;
  assert(dx * Math.sin(direction) - dz * Math.cos(direction) > 0.999999, '方向不同 ' + id);
  for (const [field, kind] of [['gov', 'ref'], ['street', 'street']]) {
    assert.equal(median(samples.map((s) => s[kind][0])), r[field + '_span'], '寬度不同 ' + id);
    assert.equal(median(samples.map((s) => s[kind][2])), r[field + '_fill'], '填充寬度不同 ' + id);
  }
  assert.equal(median(samples.map((s) => s.street[1])) - median(samples.map((s) => s.ref[1])), r.centre_delta);
  return profile;
}

// 同一筆 WorldRoad 必須逐站吻合。相同 osmId 也可能分成數個寬度不同的路段。
function matcher(roads) {
  const parts = [];
  for (const road of roads) {
    if (road.layer || road.elev) continue;
    const p = road.pts;
    for (let j = 2; j < p.length; j += 2) {
      parts.push({ road, x: p[j - 2] / 10, z: p[j - 1] / 10, endX: p[j] / 10, endZ: p[j + 1] / 10 });
    }
  }
  if (!parts.length) return () => [];
  const tree = new Flatbush(parts.length);
  for (const { x, z, endX, endZ } of parts)
    tree.add(Math.min(x, endX), Math.min(z, endZ), Math.max(x, endX), Math.max(z, endZ));
  tree.finish();
  return ({ dx, dz, samples }, asphalt) => {
    let candidates;
    for (const s of samples) {
      const [span, centre] = s.street;
      const cx = s.x + dz * centre, cz = s.z - dx * centre;
      const local = new Set();
      for (const j of tree.search(cx - 1, cz - 1, cx + 1, cz + 1)) {
        const { road, x, z, endX, endZ } = parts[j];
        if (candidates && !candidates.has(road)) continue;
        const u = endX - x, v = endZ - z, dot = u * dx + v * dz;
        const cos = Math.abs(dot) / Math.hypot(u, v);
        // 方向相差最多 15°。光柵為 0.5 m，外緣和中心各留不到 1 m 的誤差。
        if (!dot || cos < Math.cos(Math.PI / 12) || Math.abs(road.width - asphalt) > 0.75) continue;
        const t = ((s.x - x) * dx + (s.z - z) * dz) / dot;
        if (t < 0 || t > 1 || Math.abs((road.width + 2 * road.sidewalk) / cos - span) >= 1) continue;
        if (Math.abs((x + t * u - cx) * dz - (z + t * v - cz) * dx) < 1) local.add(road);
      }
      candidates = local;
    }
    return [...candidates];
  };
}

const actions = {
  wide: '先以 wide-sources 向量法分開主線、側道和明渠，保留已通過的分幅',
  gaps: '查核參考與遊戲斷面的缺口、中央分隔和鄰路，勿填平空隙',
  mixed: '比對實際路口面、平行路和跨段寬度，確認道路身分',
  defaultResidential: '查核住宅街道的預設路幅、車道數和步道，按原節點分段',
  defaultService: '先核實通行巷道或私有出入口，再查建物淨空和車道需求',
  sidewalk: '柏油未明顯超寬，先查兩側步道、騎樓和門面',
  asphalt: '柏油已超寬，核對車道與通行下限，再評估局部收窄',
  narrow: '核實有無漏量另一幅及沿線建物退縮，保留必要淨空',
};

function classify(r, road, gaps) {
  if (r.ref_width >= 40) return 'wide';
  if (gaps) return 'gaps';
  if (!road) return 'mixed';
  if (road.widthFrom === 'default' && road.highway === 'residential') return 'defaultResidential';
  if (road.widthFrom === 'default' && road.highway === 'service') return 'defaultService';
  if (r.delta < 0) return 'narrow';
  return r.asphalt_fill > r.gov_span + 0.5 ? 'asphalt' : 'sidewalk';
}

export function analyze(before, after, roads, profiles, version = '8A') {
  const match = matcher(roads);
  const rows = [];
  const exits = [...before.keys()].filter((id) => !after.has(id));
  const added = [...after.keys()].filter((id) => !before.has(id));
  const recovered = [];
  for (const [id, r] of after) {
    const old = before.get(id);
    if (old) {
      for (const k of ['road', 'district', 'x', 'z', 'heading', 'ref_width', 'gov_span', 'gov_fill'])
        assert.equal(old[k], r[k], '參考斷面不同 ' + id + ' ' + k);
      if (over(old.delta) && !over(r.delta)) recovered.push(id);
    }
    if (!over(r.delta)) continue;
    if (profiles) assert(profiles.has(id), '缺少三站法線 ' + id);
    const p = probe(r, profiles?.get(id));
    const hits = match(p, r.asphalt_fill);
    const road = hits.length === 1 ? hits[0] : null;
    const gaps = r.street_fill < r.street_span || r.gov_fill < r.gov_span ||
      (profiles && p.samples.some((s) => s.street[2] < s.street[0] || s.ref[2] < s.ref[0]));
    const group = classify(r, road, gaps);
    const name = !road ? '' : !road.name || !r.road || r.road === '無名路' ? 'unknown'
      : road.name === r.road ? 'same' : 'different';
    rows.push({
      id, road: r.road, district: r.district, x: r.x, z: r.z, nominal: r.ref_width,
      gov: r.gov_span, game: r.street_span, asphalt: r.asphalt_fill, centre: r.centre_delta,
      ['delta' + version]: old?.delta, delta: r.delta, status: !old ? 'added' : over(old.delta) ? 'remaining' : 'regressed',
      direction: r.delta > 0 ? 'over' : 'under',
      stationsOver2: profiles ? p.samples.filter((s) => over(s.street[0] - s.ref[0])).length : '',
      gaps: +!!gaps, matches: hits.length, osmId: road?.osmId, osmName: road?.name, name,
      highway: road?.highway, source: road?.widthFrom, width: road?.width, sidewalk: road?.sidewalk,
      lanes: road?.lanes, oneway: road?.oneway, group, action: actions[group],
    });
  }
  rows.sort((a, b) => a.id - b.id);
  const counts = (field) => {
    const out = {};
    for (const r of rows) {
      const bucket = (out[r[field] || 'unresolved'] ??= { over: 0, under: 0 });
      bucket[r.direction]++;
    }
    return out;
  };
  const summary = {
    method: profiles ? 'threeStations' : 'midpointEstimate',
    baseline: before.size, current: after.size, paired: before.size - exits.length,
    above2Before: [...before.values()].filter((r) => over(r.delta)).length, above2After: rows.length,
    exits, added, recovered, status: counts('status'), groups: counts('group'), highway: counts('highway'),
    name: counts('name'), stationsOver2: profiles ? counts('stationsOver2') : null,
    centreOver2: rows.filter((r) => over(r.centre)).length, actions,
  };
  return { rows, summary };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [csv, out, jsonl, version = '8A'] = process.argv.slice(2);
  assert(['8A','9A','18A'].includes(version));
  if (version === '18A') assert(jsonl, '18A requires three stations');
  const baseline = version === '18A' ? 'docs/qa/taichung-18/baseline/current.csv' : join(sectionBaselines[version].path,'current.csv');
  assert(out, '需要 current.csv、輸出目錄，可另附 profiles.jsonl');
  const hashes = {};
  const read = (name, file) => {
    const data = readFileSync(file);
    hashes[name] = createHash('sha256').update(data).digest('hex');
    return data.toString();
  };
  const before = sections(read('baseline', baseline)), after = sections(read('current', csv));
  const profiles = jsonl ? new Map() : null;
  if (profiles) {
    for (const line of read('profiles', jsonl).trim().split(/\r?\n/)) {
      const p = JSON.parse(line);
      assert(!profiles.has(p.id), '重複法線 ' + p.id);
      profiles.set(p.id, p);
    }
  }
  const { rows, summary } = analyze(before, after, JSON.parse(read('index', index)).roads, profiles, version);
  mkdirSync(out, { recursive: true });
  const quote = (v) => typeof v === 'string' ? '"' + v.replaceAll('"', '""') + '"' : v ?? '';
  const lines = rows.map((r) => Object.values(r).map(quote).join(','));
  lines.unshift(Object.keys(rows[0] ?? { id: 0 }).join(','));
  writeFileSync(join(out, 'section-candidates.csv'), '\uFEFF' + lines.join('\n') + '\n');
  writeFileSync(join(out, 'section-candidates.json'), JSON.stringify({ ...summary, hashes }, null, 2) + '\n');
  console.log(summary.method, summary.paired, '配對', rows.length, '超差', summary.groups);
}
