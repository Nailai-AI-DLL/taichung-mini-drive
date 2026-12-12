import assert from 'node:assert/strict';
import test from 'node:test';
import { tsImport } from 'tsx/esm/api';

const { rearPassage } = await tsImport('./entry-paths.mjs', import.meta.url);
const shop = { id: 10, roadId: 42, a: [0, 0], b: [8, 0], normal: [0, -1], bays: 2, depth: 1.05 };
const road = { way: { osmId: 42, width: 7 }, distance: 4 };
const find = (near, inside = () => false, clear = () => true) =>
  rearPassage(shop, 0, 4, { near: () => near }, inside, clear);

test('後牆橫移優先使用相鄰開間正中，驗證整條折線後才採用', () => {
  const checks = [];
  const plan = find(
    [road],
    () => false,
    (path) => {
      checks.push(path);
      return true;
    },
  );
  assert.equal(plan.sourceBay, 1);
  assert.equal(plan.offset, 0);
  assert.equal(plan.rearOffset, 0);
  assert.deepEqual(checks.at(-1), [
    [6, -1.5],
    [6, shop.depth - 0.35],
    [2, shop.depth - 0.35],
  ]);
  assert.equal(
    find(
      [road],
      () => false,
      (path) => path.length < 3,
    ),
    undefined,
  );
  assert.equal(
    find([road], ([x]) => x < 4),
    undefined,
  );
});

test('起點不進入車道、鄰路淨寬不足或找不到同條道路時放棄', () => {
  assert.equal(find([{ ...road, distance: 3.8 }]), undefined);
  assert.equal(find([road, { way: { osmId: 43, width: 5 }, distance: 2.7 }]), undefined);
  assert.equal(find([]), undefined);
});
