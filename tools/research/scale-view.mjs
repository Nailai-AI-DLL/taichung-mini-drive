// node tools/research/scale-view.mjs <新版 QA 目錄> <輸出.html> [8A|9A]
// 10A 生成時讀取同版路網，顯示時無須外部圖磚或網路連線。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { districtLayers } from './district-audit.mjs';
import { sections } from './section-candidates.mjs';
import { sectionBaselines } from './section-baselines.mjs';

const [current, output, version = '8A'] = process.argv.slice(2);
assert(['8A', '9A'].includes(version));
const nextVersion = version === '8A' ? '9A' : '10A';
assert(output?.endsWith('.html'), '請提供新版 QA 目錄及輸出 .html 路徑');
const read = (path) => readFileSync(path, 'utf8');
const fields = (line) =>
  [...(line + ',').matchAll(/("(?:[^"]|"")*"|[^,]*),/g)].map((m) => m[1].replace(/^"|"$/g, '').replaceAll('""', '"'));
function csv(path, visit) {
  const [header, ...lines] = read(path).trim().split(/\r?\n/);
  const names = fields(header);
  for (const line of lines) {
    const values = fields(line);
    assert.equal(values.length, names.length);
    visit(Object.fromEntries(names.map((name, i) => [name, values[i]])));
  }
}
const categories = ['same', 'different', 'neither', 'referenceOnly', 'gameOnly', 'axis'];
function metres(v) {
  if (v === '') return null;
  assert(Number.isFinite(+v));
  return Math.round(+v * 1000) / 1000;
}
function load(dir) {
  const data = sections(read(join(dir, 'current.csv')));
  csv(join(dir, 'spacing.csv'), (s) => {
    const r = data.get(+s.id);
    assert(r && r.road === s.road && Math.hypot(r.x - s.x, r.z - s.z) < 0.01, '間距資料位置不符 ' + s.id);
    const cat = categories.indexOf(s.category);
    assert(cat >= 0 && ['left', 'right'].includes(s.direction) && !r[s.direction]);
    const masked = cat === 0 && Math.abs(+s.faceDiff) > 2 && Math.abs(+s.gapDiff) < 1;
    r[s.direction] = [
      cat,
      metres(s.refGap),
      metres(s.gameGap),
      metres(s.faceDiff),
      metres(s.refEdge),
      metres(s.gameEdge),
      +masked,
    ];
  });
  // 寬路向量量測獨立顯示，不能取代固定光柵樣本。
  const vector = join(dir, 'wide-vector.csv'),
    regression = join(dir, 'wide-regression.csv');
  const key = existsSync(vector) ? '' : '_after';
  if (!key || existsSync(regression))
    csv(key ? regression : vector, (v) => {
      const r = data.get(+v.id);
      if (r && v['vector_status' + key] === 'ok') r.vector = metres(v['error' + key]);
    });
  return data;
}
function pack(r) {
  if (!r) return null;
  assert(r.left && r.right, '缺少兩側間距 ' + r.r0002_id);
  return [r.street_span, r.centre_delta, r.left, r.right, r.vector ?? null];
}
const old = load(sectionBaselines[version].path),
  next = load(current);
const data = [];
for (const id of new Set([...old.keys(), ...next.keys()])) {
  const a = old.get(id),
    b = next.get(id),
    r = a ?? b;
  if (a && b) {
    for (const k of ['road', 'district', 'x', 'z', 'heading', 'ref_width', 'gov_span'])
      assert.equal(a[k], b[k], '市府資料不一致 ' + id);
  }
  data.push([id, r.road, r.district, r.x, r.z, r.heading, r.ref_width, r.gov_span, pack(a), pack(b)]);
}
// 10A 只改斷面。以本版骨架、兩份含原始座標的校正清單重建前後街廓。
// 只畫地面街寬帶，不把它拿來代替光柵斷面，也不連接原本分離的 OSM 端點。
function backdrop() {
  if (version !== '9A') return [];
  const index = read(process.argv[5] ?? 'public/map/range-a/index.json');
  const audit = JSON.parse(read(join(current, 'section-candidates.json')));
  assert.equal(createHash('sha256').update(index).digest('hex'), audit.hashes.index);
  const { common, before, after } = districtLayers(current, JSON.parse(index).roads);
  const paths = [];
  const add = (r, mask) => {
    if (r.layer || r.elev) return;
    paths.push([mask, r.name, r.width + 2 * r.sidewalk, r.pts]);
  };
  for (const r of common) add(r, 3);
  for (const r of before) add(r, 1);
  for (const r of after) add(r, 2);
  return paths;
}
const encode = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');
const template = read(new URL('./scale-view.html', import.meta.url));
const html = template
  .replaceAll('/*BASE_VERSION*/', version)
  .replaceAll('/*NEXT_VERSION*/', nextVersion)
  .replace('/*BACKDROP*/', () => encode(backdrop()))
  .replace('/*SUMMARY_DATA*/', () => encode(data));
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, html);
console.log(output, version, old.size, nextVersion, next.size, '配對', old.size + next.size - data.length);
