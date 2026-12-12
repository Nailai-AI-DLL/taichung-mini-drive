import assert from 'node:assert/strict';
import test from 'node:test';
import { classify, components, corridor, masked, outlineKey, trend } from './setback-audit.mjs';

const right = {
  category: 'same',
  refId: 8011515584,
  gameId: 8011515584,
  refFace: 9.4181,
  refEdge: 9.5,
  refGap: -0.0819,
  faceDiff: 3.1638,
  edgeDiff: 3,
  gapDiff: 0.1638,
  other: { category: 'same', edgeDiff: -3, gameGap: 8.4388, gameFace: 15.9388, refEdge: 10.5 },
};

test('永春東七路右側為同源立面遮蔽，反向中心位移會減少左側間距', () => {
  assert(masked(right));
  assert.deepEqual(components(right), {
    driver: 'centre',
    width: 0,
    centre: 3,
    oppositeCategory: 'same',
    oppositeGap: 8.4388,
    oppositeGapIfRecentered: 5.4388,
    oppositeGapIfRefEdge: 5.4388,
  });
  const other = { category: 'neither', edgeDiff: 3, gameGap: null, gameFace: null };
  const wide = components({ ...right, other });
  assert.equal(wide.driver, 'width');
  assert.equal(wide.oppositeGapIfRecentered, null);
  assert.equal(wide.oppositeGapIfRefEdge, null);
  assert.equal(components({ ...right, other: { ...other, edgeDiff: 0.25 } }).driver, 'combined');
});

test('同源街側維持嚴格 2 m 及 1 m 邊界，換棟或改變參照不能冒充改善', () => {
  assert.equal(classify(right), 'masked');
  assert.equal(classify({ ...right, faceDiff: 2, gapDiff: -1 }), 'edgeOnly');
  assert.equal(classify({ ...right, gapDiff: 1 }), 'faceOnly');
  assert.equal(classify({ ...right, gapDiff: -2.01 }), 'gapAndFace');
  assert.equal(classify({ ...right, category: 'different' }), 'different');
  assert.equal(trend(right, undefined), 'missing');
  assert.equal(trend(right, { ...right, gameId: 1, faceDiff: 0 }), 'unmatched');
  assert.equal(trend(right, { ...right, refFace: 0, faceDiff: 0 }), 'referenceChanged');
  assert.equal(trend(right, { ...right, faceDiff: 3.1538 }), 'stable');
  assert.equal(trend(right, { ...right, faceDiff: 3.1537 }), 'improved');
  assert.equal(trend(right, { ...right, faceDiff: 3.1739 }), 'worse');
});

const box = (a, b, c, d) => [
  [a, c],
  [b, c],
  [b, d],
  [a, d],
];
test('共邊取有效開間內的區間聯集，保留局部偏移與狹縫直線的差異', () => {
  const shared = corridor([box(-2, 0.2, -1, 0), box(0.2, 3, -1, 0)], 1, 1.2);
  assert.equal(shared.reason, 'coincidentWall');
  assert.equal(shared.coincidentM, 2);
  assert.equal(shared.openMouth, 0);
  assert.equal(shared.openDestination, shared.samples);
  const side = corridor([box(-2, 0, -1, 0)], 1, 1.2);
  assert.equal(side.reason, 'checkOtherObstacles');
  assert.equal(side.coincidentM, 1);
  assert(side.clear > 0 && side.clear < side.samples);
  assert.equal(corridor([box(-2, 2, -1, -0.1)], 1, 1.2).reason, 'mouthCovered');
  assert.equal(corridor([box(-2, 2, 0.9, 2)], 1, 1.2).reason, 'rearCovered');
  assert.equal(corridor([box(-2, 2, 0.4, 0.7)], 1, 1.2).reason, 'straightCovered');
});

test('足跡內院不當成實牆，起終點半圓及直立邊都納入', () => {
  const outside = box(-4, 4, -4, 4),
    inside = box(-2, 2, -2, 2);
  const open = corridor([outside, inside], 1, 1.2);
  assert.equal(open.clear, open.samples);
  assert.equal(corridor([outside], 1, 1.2).clear, 0);
  assert.equal(corridor([box(-2, 2, -1.5, -0.99)], 1, 1.2).hitStart, 1);
  assert.equal(corridor([box(-2, 2, 1.49, 1.55)], 1, 1.2).hitEnd, 1);
  assert.equal(corridor([box(0.15, 0.5, -3, 3)], 0.1, 1.2).clear, 0);
});

test('保留分米座標、外環與孔的角色，忽略起點、閉點、繞向與內院排序', () => {
  const a = box(0, 100, 0, 100),
    b = box(5, 20, 5, 15),
    c = box(40, 60, 40, 55);
  const key = outlineKey([a.flat(), b.flat(), c.flat()]);
  assert.equal(outlineKey([[a[2], a[1], a[0], a[3], a[2]].flat(), c.flat(), b.toReversed().flat()]), key);
  assert.notEqual(outlineKey([a.flat(), b.flat()]), key);
  assert.notEqual(outlineKey([b.flat(), a.flat(), c.flat()]), key);
  assert.notEqual(outlineKey([a.flat(), b.flat(), box(40, 61, 40, 55).flat()]), key);
});
