import assert from 'node:assert/strict';
import test from 'node:test';
import { analyze, sections } from './section-candidates.mjs';

const header = '\uFEFFr0002_id,road,district,x,z,heading,ref_width,gov_span,street_span,delta,centre_delta,gov_fill,street_fill,asphalt_fill,consistent';
const csv = (...rows) => sections([header, ...rows].join('\r\n'));
const record = (id, width = 12, nominal = 8) =>
  [id, '"中,山路"', '中區', 0, 0, 0, nominal, nominal, width, width - nominal, 0, nominal, width, 7, 1].join(',');
const road = {
  osmId: 42, name: '中,山路', highway: 'residential', widthFrom: 'default', width: 7,
  sidewalk: 2.5, pts: [0, -200, 0, 0, 0, 200],
};
const profile = () => ({
  id: 1, road: '中,山路', nominal: 8, dx: 0, dz: -1, status: 'ok',
  samples: [-6, 0, 6].map((ds) => ({ ds, x: 0, z: -ds, ref: [8, 0, 8], street: [12, 0, 12] })),
});

test('退出、補入、回復與新超差分列，正好 2 公尺仍通過', () => {
  const before = csv(record(1), record(2), record(3, 10), record(4));
  const after = csv(record(1), record(2, 10), record(3), record(5, 12, 16));
  const { rows, summary } = analyze(before, after, [road]);
  assert.equal(summary.paired, 3);
  assert.deepEqual(summary.exits, [4]);
  assert.deepEqual(summary.added, [5]);
  assert.deepEqual(summary.recovered, [2]);
  assert.deepEqual(rows.map((r) => r.status), ['remaining', 'regressed', 'added']);
  assert.deepEqual(summary.groups.defaultResidential, { over: 2, under: 1 });
  assert.equal(rows[0].road, '中,山路');
  assert.equal(summary.method, 'midpointEstimate');
  assert.equal(summary.stationsOver2, null);
});

test('三站需命中同一路段，不以共用 osmId 合併，排除高架與橫交道路', () => {
  const d = csv(record(1));
  const profiles = new Map([[1, profile()]]);
  const check = (...roads) => analyze(d, d, roads, profiles).rows[0];
  const r = check(road, { ...road, layer: 1 }, { ...road, elev: [0, 8] }, { ...road, pts: [-300, 0, 300, 0] });
  assert.equal(r.matches, 1);
  assert.equal(r.stationsOver2, 3);
  assert.equal(r.name, 'same');
  assert.equal(check({ ...road, pts: [0, -200, 0, 0] }, { ...road, pts: [0, 0, 0, 200] }).group, 'mixed');
  const two = check(road, { ...road, osmId: 15, name: '側道' });
  assert.equal(two.matches, 2);
  assert.equal(two.osmId, undefined);
  assert.equal(check({ ...road, name: '舊名' }).name, 'different');
  assert.equal(check({ ...road, name: '' }).name, 'unknown');
});

test('缺口、寬路、柏油和步道分開查核，不能將三站之一的缺口藏在中位數中', () => {
  const d = csv(record(1));
  const p = profile();
  p.samples[0].street[2] = 11;
  assert.equal(analyze(d, d, [road], new Map([[1, p]])).rows[0].group, 'gaps');
  const wide = csv(record(2, 48, 40));
  assert.equal(analyze(wide, wide, []).rows[0].group, 'wide');
  const gov = { ...road, widthFrom: 'gov' };
  const narrow = csv(record(1, 12, 6));
  assert.equal(analyze(narrow, narrow, [gov]).rows[0].group, 'asphalt');
  assert.equal(analyze(d, d, [gov]).rows[0].group, 'sidewalk');
  const service = csv(record(1, 4.5).replace(',7,1', ',4.5,1'));
  const alley = { ...road, highway: 'service', width: 4.5, sidewalk: 0 };
  assert.equal(analyze(service, service, [alley]).rows[0].group, 'defaultService');
});

test('拒絕重複編號、參考路面改變與過期法線', () => {
  const d = csv(record(1));
  assert.throws(() => csv(record(1), record(1)), /重複/);
  assert.throws(() => analyze(d, csv(record(1, 12, 7)), []), /參考斷面/);
  assert.throws(() => analyze(d, d, [], new Map()), /缺少三站/);
  assert.throws(() => analyze(d, csv(record(1, 13)), [], new Map([[1, profile()]])), /寬度不同/);
});
