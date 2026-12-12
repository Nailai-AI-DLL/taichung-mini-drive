import assert from 'node:assert/strict';
import test from 'node:test';
import { cuts, first } from './space-rays.mjs';
import { interval, merge } from './mesh-cuts.mjs';

const outer = [[-5,-2],[6,-2],[6,2],[-5,2]];
const hole = [[-2,-1],[-2,1],[3,1],[3,-1]];

test('北行的左側為西，反向要對調，內院不得當成建物', () => {
  assert.deepEqual(cuts([outer,hole],0,0,0,-1),[[-6,-3],[2,5]]);
  assert.deepEqual(cuts([outer,hole],0,0,0,1),[[-5,-2],[3,6]]);
  assert.deepEqual(cuts([outer],0,3,0,-1),[]);
});
test('頂點半開求交，切線不增加建物長度', () => {
  const shape = [[[0,2],[2,0],[0,-2],[-2,0]]];
  assert.deepEqual(cuts(shape,0,0,1,0),[[-2,2]]);
  assert.deepEqual(cuts(shape,2,0,1,0),[]);
  assert.deepEqual(cuts(shape,-2,0,1,0),[]);
});
test('同一查詢半徑，近側優先，跨過中心的情形不取絕對值', () => {
  const spans = [[-22,-16,1],[-12,-4,2],[6,9,3],[11,12,4]];
  assert.deepEqual(first(spans,-1,4),{id:2,start:4});
  assert.deepEqual(first(spans,1,30),{id:3,start:6});
  assert.equal(first(spans,1,5),null);
  assert.deepEqual(first([[-1,2,5]],-1,5),{id:5,start:-2});
  assert.equal(first([],1,30),null);
});
test('三角形交點與多邊形方向一致，僅接合 3 mm 內的浮點接縫', () => {
  const hits = [];
  interval({x:0,z:0,u:-1,v:0},{position:outer.flatMap(([x,z])=>[x,0,z]),index:[0,1,2,0,2,3]},hits);
  assert.deepEqual(merge(hits),[[-6,5]]);
  assert.deepEqual(merge([[3,4],[1.002,2],[0,1]]),[[0,2],[3,4]]);
});
