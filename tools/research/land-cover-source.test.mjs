import test from 'node:test';
import assert from 'node:assert/strict';
import { boundaries, groundUse } from './land-cover-source.mjs';
test('只有明示地面用途才鋪底，無停車種類、建物與待開發地維持原狀', () => {
  const t = { amenity: 'parking', parking: 'surface' };
  assert.equal(groundUse(t), 'parking');
  for (const item of [
    { parking: undefined },
    { parking: 'underground' },
    { parking: 'multi-storey' },
    { parking: 'street_side' },
    { location: 'indoor' },
    { indoor: 'yes' },
    { layer: '-1' },
    { level: '2' },
    { covered: 'yes' },
    { building: 'parking' },
    { 'building:part': 'yes' },
    { tunnel: 'yes' },
    { area: 'no' },
    { bridge: 'yes' },
  ])
    assert.equal(groundUse({ ...t, ...item }), undefined);
  assert.equal(groundUse({ landuse: 'brownfield' }), undefined);
  assert.equal(groundUse({ landuse: 'greenfield' }), undefined);
  assert.equal(groundUse({ landuse: 'greenhouse_horticulture' }), undefined);
  assert.equal(groundUse({ landuse: 'farmland', crop: 'rice' }), 'rice');
  assert.equal(groundUse({ landuse: 'farmland' }), 'field');
  assert.equal(groundUse({ amenity: 'school', building: 'yes' }), undefined);
  assert.equal(groundUse({ amenity: 'university' }), 'campus');
});
test('外環接反向分段，保留內環，拒絕斷點、角色不明或殘缺座標', () => {
  const path = (...nodes) => nodes.map(([lon, lat]) => ({ lon, lat }));
  const a = path([0, 0], [4, 0], [4, 5]),
    b = path([0, 0], [0, 5], [4, 5]),
    h = path([1, 1], [2, 1], [2, 3], [1, 1]);
  const member = (geometry, role = 'outer') => ({ type: 'way', geometry, role });
  const relation = (...members) => ({ type: 'relation', tags: { type: 'multipolygon' }, members });
  const polygon = boundaries(relation(member(a), member(b), member(h, 'inner')));
  assert.deepEqual(polygon.inner, [h.slice(0, -1)]);
  assert.equal(polygon.outer[0].length, 4);
  assert.equal(boundaries(member(a)), undefined);
  assert.equal(boundaries(relation(member(a))), undefined);
  assert.equal(boundaries(relation(member(h), member(a, 'inner'))), undefined);
  assert.equal(boundaries(relation(member(h), member(b, 'missing'))), undefined);
  assert.equal(boundaries(relation(member([null, ...h]))), undefined);
});
