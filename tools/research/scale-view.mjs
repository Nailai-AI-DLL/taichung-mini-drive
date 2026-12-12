// node tools/research/scale-view.mjs <9A QA 目錄> <輸出.html>
// 只內嵌查核摘要，無須地圖檔、建物編號、外部圖磚或網路連線。
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { sections } from './section-candidates.mjs';

const [current, output] = process.argv.slice(2);
assert(output?.endsWith('.html'), '請提供新版 QA 目錄及輸出 .html 路徑');
const read = (path) => readFileSync(path, 'utf8');
const fields = (line) => [...(line + ',').matchAll(/("(?:[^"]|"")*"|[^,]*),/g)]
  .map((m) => m[1].replace(/^"|"$/g, '').replaceAll('""', '"'));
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
    r[s.direction] = [cat, metres(s.refGap), metres(s.gameGap), metres(s.faceDiff)];
  });
  // 寬路向量量測獨立顯示，不能取代固定光柵樣本。
  const vector = join(dir, 'wide-vector.csv'), regression = join(dir, 'wide-regression.csv');
  const key = existsSync(vector) ? '' : '_after';
  if (!key || existsSync(regression)) csv(key ? regression : vector, (v) => {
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
const old = load('docs/qa/drive-8-2026-12-12/map'), next = load(current);
const data = [];
for (const id of new Set([...old.keys(), ...next.keys()])) {
  const a = old.get(id), b = next.get(id), r = a ?? b;
  if (a && b) {
    for (const k of ['road', 'district', 'x', 'z', 'heading', 'ref_width', 'gov_span'])
      assert.equal(a[k], b[k], '市府資料不一致 ' + id);
  }
  data.push([id, r.road, r.district, r.x, r.z, r.heading, r.ref_width, r.gov_span, pack(a), pack(b)]);
}
const template = read(new URL('./scale-view.html', import.meta.url));
const html = template.replace('/*SUMMARY_DATA*/', () => JSON.stringify(data).replaceAll('<', '\\u003c'));
mkdirSync(dirname(output), { recursive: true });
writeFileSync(output, html);
console.log(output, '8A', old.size, '9A', next.size, '配對', old.size + next.size - data.length);
