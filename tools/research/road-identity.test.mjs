import assert from 'node:assert/strict';
import test from 'node:test';
import { identifyStreet } from './road-identity.mjs';
import { readFileSync } from 'node:fs';

const cases = JSON.parse(readFileSync(new URL('../../docs/qa/space-2026-12-12/wide-sources.json', import.meta.url)));
const sizes = (id) => {
  const t = cases.find((t) => t.id === id);
  return t.sections.map((q) => {
    const [l, h] = identifyStreet(q, t.road, t.nominal, q.street);
    return h - l;
  });
};
test('separate the parking access on Wenxin and the detached residential street on Shuangshi', () => {
  assert.ok(sizes(100158).every((w) => w > 39 && w < 40));
  assert.ok(sizes(64709).every((w) => w > 44 && w < 45));
});
test('keep both named sides of Rongde and Taiwan Boulevard', () => {
  for (const id of [12465, 12478, 97803]) {
    const t = cases.find((t) => t.id === id);
    assert.deepEqual(
      sizes(id),
      t.sections.map((q) => q.street[1] - q.street[0]),
    );
  }
});
test('combine both banks only if name and reference agree', () => {
  const q = {
    reference: [-15, 15],
    live: [
      [-15, -5],
      [4, 14],
    ],
    ways: {
      1: { name: '大福街', ap: [[-13, -7]] },
      2: { name: '大福街', ap: [[5, 12]] },
    },
  };
  assert.deepEqual(identifyStreet(q, '大福街', 29, [4, 14]), [-15, 14]);
  q.ways[1].name = '另一條街';
  assert.deepEqual(identifyStreet(q, '大福街', 29, [4, 14]), [4, 14]);
});
test('exclude a detached branch only with evidence of a separate main street', () => {
  const q = {
    reference: [-15, 15],
    live: [
      [-20, -18],
      [-14, 14],
    ],
    ways: {
      1: { name: '停車場', kind: 'service', ap: [[-20, -18]] },
      2: { name: '主街', ap: [[-11, 12]] },
    },
  };
  assert.deepEqual(identifyStreet(q, '主街', 30, [-20, 14]), [-14, 14]);
  assert.deepEqual(identifyStreet(q, '別的路', 30, [-20, 14]), [-20, 14]);
  q.ways[1].name = '主街';
  assert.deepEqual(identifyStreet(q, '主街', 30, [-20, 14]), [-20, 14]);
});
