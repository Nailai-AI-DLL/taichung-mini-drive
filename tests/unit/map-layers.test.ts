import { expect, it } from 'vitest';
import { readMapJson } from '../helpers/load-map';
import { isJunctionSymbolMap } from '../../src/world/gen/junction-symbols';
import { coverFor } from '../../src/world/gen/land-cover';
import { spacesFor } from '../../src/world/gen/open-space';

it('範圍 A 發布圖資必須啟用路口圖案、地塊與街角，版本不符時全部退回', () => {
  const {meta} = readMapJson('range-a', 'index.json');
  expect(isJunctionSymbolMap(meta)).toBe(true);
  expect(coverFor(meta).length).toBeGreaterThan(0);
  expect(spacesFor(meta).length).toBeGreaterThan(0);
  for (const changed of [{...meta, builtAt: ''}, {...meta, osmTimestamp: ''}]) {
    expect(isJunctionSymbolMap(changed)).toBe(false);
    expect(coverFor(changed)).toHaveLength(0);
    expect(spacesFor(changed)).toHaveLength(0);
  }
});
