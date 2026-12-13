import assert from 'node:assert/strict';
import test from 'node:test';
import { tsImport } from 'tsx/esm/api';
const { inventory } = await tsImport('./ramp-inventory.mjs', import.meta.url);
const { rampChains } = await tsImport('../../src/map/elevated.ts', import.meta.url);

const terrain = { sampleY: () => 0 };
const index = (roads) => ({ meta: { bounds: [-100, -100, 100, 100] }, roads });
function road(osmId, coords, metres = 6, highway = 'motorway_link', name = '測試交流道') {
  const heights = typeof metres === 'number' ? coords.map(() => metres) : metres;
  return {
    osmId,
    name,
    nameEn: '',
    pts: coords.flat().map((n) => n * 10),
    width: 6,
    sidewalk: 0,
    highway,
    oneway: true,
    ...(heights.some(Boolean) ? { elev: heights.map((n) => n * 10), layer: 1 } : {}),
  };
}
const from = road(
  1,
  [
    [-40, 0],
    [-20, 0],
    [-10, -10],
  ],
  6,
  'motorway',
  '主線',
);
const a = road(2, [
    [-20, 0],
    [0, 0],
  ]),
  b = road(3, [
    [0, 0],
    [20, 0],
  ]);
const to = road(
  4,
  [
    [20, 0],
    [40, 0],
  ],
  6,
  'motorway',
  '主線',
);

test('預設拒絕只有真實 ID 但幾何不同的仿冒鏈路，指定舊清單時才按名稱重播', () => {
  const c = rampChains.find((r) => r.ids.length === 2);
  const links = [a, b].map((r, i) => ({
    ...r, name: c.name, highway: 'trunk_link', lanes: 1, width: 5.5, osmId: c.ids[i],
  }));
  const roads = [{ ...from, osmId: c.from }, ...links, { ...to, osmId: c.to }];
  assert.equal(inventory(index(roads), terrain).summary.n, 2);
  assert.equal(inventory(index(roads), terrain, [c.name]).summary.n, 0);
  assert.equal(inventory(index(roads), terrain, ['太原交流道']).summary.n, 2);
  assert.equal(inventory(index(roads.slice(0, -1)), terrain).summary.n, 2);
});

test('依單行方向追蹤到主線的段中接點，接回同一組的兩端才列成組試車', () => {
  const d = index([from, a, b, to]);
  const { rows, summary } = inventory(d, terrain, []);
  assert.equal(summary.n, 2);
  assert.equal(summary.raised, 2);
  assert.deepEqual(summary.candidates, ['測試交流道']);
  assert.deepEqual(
    rows.map((r) => r.category),
    ['linked', 'linked'],
  );
  assert.equal(rows[0].startLink, 'active');
  assert.equal(rows[0].endLink, 'disabled');
  assert.equal(rows[0].endViaActive, '3>4');
  assert.equal(rows[1].startViaActive, '2>1');
  assert.deepEqual(inventory(d, terrain, ['測試交流道']).rows, []);
  assert.deepEqual(inventory(d, null, []).summary.candidates, []);
  const other = inventory(index([from, a, { ...b, name: '其他交流道' }, to]), terrain, []);
  assert.equal(other.rows[0].endReachable, true);
  assert.equal(other.rows[0].endSameGroup, false);
  assert.deepEqual(other.summary.candidates, []);
});

test('區分圖界、缺接、同點逆向和端點階差，平面接續也列入清查', () => {
  const outlet = road(
    8,
    [
      [-100, 0],
      [-50, 0],
    ],
    0,
  );
  const { rows } = inventory(
    index([
      outlet,
      a,
      road(5, [
        [30, 0],
        [0, 0],
      ]),
      road(
        6,
        [
          [-35, 0],
          [-20, 0],
        ],
        8,
      ),
    ]),
    terrain,
    [],
  );
  assert.equal(rows[0].startLink, 'step');
  assert.equal(rows[0].startStepM, 2);
  assert.equal(rows[0].endLink, 'direction');
  const ground = rows.at(-1);
  assert.equal(ground.startAtBoundary, true);
  assert.equal(ground.startLink, 'boundary');
  assert.equal(ground.endLink, 'missing');
  assert.equal(ground.raised, false);
  assert.equal(ground.risks, 'boundary|missing|ground');
});

test('未連回主線的循環不得誤判為可開放', () => {
  const c = road(5, [
    [20, 0],
    [0, 10],
    [-20, 0],
  ]);
  const { rows, summary } = inventory(index([a, b, c]), terrain, []);
  assert.deepEqual(summary.candidates, []);
  assert(rows.every((r) => r.category === 'unanchored'));
});

test('以實際高程篩查坡度與跨線高度，沒有共點的路口不能當成接回平面', () => {
  const steep = road(
    5,
    [
      [-20, 0],
      [20, 0],
    ],
    [0, 6],
  );
  const lower = road(
    6,
    [
      [0, -10],
      [0, 10],
    ],
    0,
    'residential',
    '平面道路',
  );
  const { rows, summary } = inventory(index([steep, lower]), terrain, []);
  assert.equal(rows[0].startLink, 'missing');
  assert.equal(rows[0].endLink, 'missing');
  assert.deepEqual(summary.steep, [5]);
  assert.deepEqual(summary.clearance, [5]);
  assert.equal(rows[0].crossCount, 1);
  assert.equal(rows[0].otherOsmId, 6);
  assert(Math.abs(rows[0].minDeckDifferenceM - 3) < 0.03);
});
