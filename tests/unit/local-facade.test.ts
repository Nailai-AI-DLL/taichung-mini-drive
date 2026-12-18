import { expect, it } from 'vitest';
import { FRAGMENT } from '../../src/render/building-material';
import { HOME_DETAIL } from '../../src/render/local-facade';
import { NIGHT_WINDOWS } from '../../src/render/night-facade';

it('住宅鐵窗只作用於樓上，先遮蔽再發光', () => {
  expect(FRAGMENT).toContain(HOME_DETAIL);
  expect(HOME_DETAIL).toContain('windows > 0.0 && fl >= 1.0');
  expect(HOME_DETAIL).toContain('inner *= 1.0 - cover');
  expect(FRAGMENT.indexOf(HOME_DETAIL)).toBeLessThan(FRAGMENT.indexOf(NIGHT_WINDOWS));
});
