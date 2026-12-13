import assert from 'node:assert/strict';
import test from 'node:test';
import { entryArguments } from './section-baselines.mjs';

test('不同年代的入口查核保留舊預設，指定基準只影響當次分析', () => {
  assert.equal(entryArguments([], '6C-2').record.entries[2], 307);
  assert.equal(entryArguments([], '7C', true).record.entries[2], 279);
  const plan = entryArguments(['out', '--9a', 'public/map', '--install'], '7C', true);
  assert.deepEqual(plan.values, ['out', 'public/map']);
  assert.deepEqual(plan.record.entries, [16629, 26440, 271]);
  assert(plan.install && plan.record.path.endsWith('/scale'));
  assert.equal(entryArguments(['--8a'], '7C', true).record.entries[2], 273);
  assert.deepEqual(entryArguments(['--10a'], '7C', true).record.entries, [16655, 26452, 271]);
});

test('互斥版本、未知版本及沒有歷史開間表的早期版本必須明確報錯', () => {
  for (const flags of [['--9a', '--8a'], ['--5a'], ['--9c'], ['--install']])
    assert.throws(() => entryArguments(flags, '6C-2'));
});
