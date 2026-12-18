import { expect, it } from 'vitest';
import { gradedOutput } from '../../src/render/post';

it('輸出轉色完成才調色，獨立關閉時保留轉色', () => {
  const pass = gradedOutput();
  const source = pass.material.fragmentShader;
  expect(source.match(/void main\(\)/g)).toHaveLength(1);
  expect(source.indexOf('sRGBTransferOETF')).toBeGreaterThan(0);
  expect(source.indexOf('sRGBTransferOETF')).toBeLessThan(source.indexOf('outputColor();'));
  expect(source).toContain('if (!uGrade) return;');
  expect(pass.material.uniforms.uGrade.value).toBe(true);
  pass.dispose();
});
