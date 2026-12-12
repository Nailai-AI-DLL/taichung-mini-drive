import { it, expect } from 'vitest';
import * as THREE from 'three';
import { pavementGrain, PAVING_DETAIL, GROUND_CLASS, DECK_CLASS } from '../../src/render/paving-detail';
import { StreetGlow } from '../../src/render/street-glow';

it('平面與高架共用可重複取樣的單通道 mip 紋理', () => {
  const tex = pavementGrain();
  expect(tex).toBe(pavementGrain());
  expect(tex.format).toBe(THREE.RedFormat);
  expect(tex.image.data!.byteLength).toBe(16384);
  expect(tex.generateMipmaps).toBe(true);
  expect(tex.wrapS).toBe(THREE.RepeatWrapping);
  expect(tex.wrapT).toBe(tex.wrapS);
  expect(tex.minFilter).toBe(THREE.LinearMipmapLinearFilter);
  const data = tex.image.data as Uint8Array;
  const mean = data.reduce((a, b) => a + b, 0) / data.length;
  expect(Math.abs(mean - 127.5)).toBeLessThan(1);
  expect(DECK_CLASS).toContain('normal.y > 0.9');
});

it('道路與步道共用場景座標，在近景套用紋理，保持夜間照度和繪製批次', () => {
  const light = new StreetGlow();
  for (const material of [light.material, light.pavement]) {
    const s = { ...THREE.ShaderLib.lambert, uniforms: {} as Record<string, THREE.IUniform> };
    material.onBeforeCompile(s as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    expect(s.uniforms.uGrain.value).toBe(pavementGrain());
    expect(s.vertexShader).toContain(GROUND_CLASS);
    expect(s.fragmentShader).toContain(PAVING_DETAIL);
    expect(s.fragmentShader).toContain('texture2D(uStreetMask, uv)');
    expect(material.depthWrite).toBe(false);
    expect(PAVING_DETAIL.indexOf('dFdx')).toBeLessThan(PAVING_DETAIL.indexOf('if (vPaving'));
  }
  light.material.dispose();
});
