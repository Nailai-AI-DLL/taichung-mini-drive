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

it('玻璃陳列在開店分支內，避開門框與柱子，保留閉店狀態', () => {
  const pane = FRAGMENT.indexOf('float visiblePane');
  expect(pane).toBeGreaterThan(FRAGMENT.indexOf('isShutter < 0.5'));
  expect(FRAGMENT).toContain('(1.0 - door) * (1.0 - trim) * (1.0 - pillar)');
  expect(pane).toBeLessThan(FRAGMENT.indexOf('bayCol = mix(bayCol, mix(pane'));
});
