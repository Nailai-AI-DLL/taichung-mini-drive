// 夜景(decisions/0042):建築材質的夜景參數與「發光傢俱」代碼。
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { createBuildingMaterial, FRAGMENT, NIGHT_UNIFORMS, setBuildingNight } from '../../src/render/building-material';
import { pavementGrain } from '../../src/render/paving-detail';
import { GLOW_CODE, unpackBuildingCode } from '../../src/world/gen/mesh';
import { KIND, KIND_COUNT, SHOP_KINDS } from '../../src/config/buildings';
import { NIGHT } from '../../src/config/look';
import { decodeTreeKind } from '../../src/config/furniture';

it('近窗與捲門沿用同一材質，框線遮住透光，白天窗簾不取代夜間室內光', () => {
  for (const look of ['old', 'fps'] as const) {
    const mat = createBuildingMaterial(look);
    const shader = { ...THREE.ShaderLib.lambert, uniforms: {} as Record<string, THREE.IUniform> };
    mat.onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    expect(shader.uniforms.uGrain.value).toBe(pavementGrain());
    expect(shader.uniforms.uNight).toBe(NIGHT_UNIFORMS.uNight);
    const detail = shader.uniforms.uDetail.value as THREE.Vector2[];
    expect(detail[KIND.House].x).toBe(look === 'fps' ? 1 : 0);
    const text = shader.fragmentShader;
    expect(text.indexOf('float nearWeight =')).toBeLessThan(text.indexOf('float nearFacade = nearWeight'));
    expect(text).toContain('uNight < 0.5 && nearFacade > 0.0 && inner > 0.0');
    expect(text).toContain('isShutter > 0.5 && arcadeBand > 0.0');
    expect(text).toContain('inner *= 1.0 - sash');
    expect(text.indexOf('inner *= 1.0 - sash')).toBeLessThan(text.indexOf('float frame = max(glass - inner'));
    expect(text.indexOf('inner *= 1.0 - sash')).toBeLessThan(text.indexOf('wc * uWinGlow * litW * inner'));
    mat.dispose();
  }
});

describe('夜景', () => {
  it('發光代碼 = 低矮建築 + 店面:任何建築都不會是這個組合(低矮建築不開店)', () => {
    expect(unpackBuildingCode(GLOW_CODE)).toMatchObject({ kind: KIND.Low, shop: true });
    expect(SHOP_KINDS).not.toContain(KIND.Low);
  });

  it('著色器有夜景區塊;發光判斷和 GLOW_CODE 的細分類一致', () => {
    expect(FRAGMENT).toContain('uNight');
    expect(FRAGMENT).toContain(`kind == ${KIND.Low} && shop > 0.5`);
  });

  it('廟宇的柱廊夜裡不當店面發光(0042 驗收)', () => {
    expect(FRAGMENT).toContain(`kind == ${KIND.Temple} ? 0.0 : 1.0`);
  });

  it('每個細分類都有亮燈比例(0–1);廟宇、低矮建築不亮;窗燈顏色是混合', () => {
    expect(NIGHT.lit).toHaveLength(KIND_COUNT);
    for (const v of NIGHT.lit) expect(v >= 0 && v <= 1).toBe(true);
    expect(NIGHT.lit[KIND.Temple]).toBe(0);
    expect(NIGHT.lit[KIND.Low]).toBe(0);
    expect(NIGHT.warmShare > 0 && NIGHT.warmShare < 1).toBe(true);
  });

  it('setBuildingNight 切換共用參數(所有建築材質一起變)', () => {
    setBuildingNight(true);
    expect(NIGHT_UNIFORMS.uNight.value).toBe(1);
    setBuildingNight(false);
    expect(NIGHT_UNIFORMS.uNight.value).toBe(0);
  });

  it('(順帶)樹的編碼不會撞到 0–4 的舊樹形', () => {
    expect(decodeTreeKind(4).kind).toBe(4);
  });
});

it('設備與水平面略過窗格，店面分支保留夜間柱面溢光', () => {
  const facade = FRAGMENT.indexOf('if (u < 0.0 || (isPlain < 0.5 && vertical > 0.0))');
  expect(facade).toBeGreaterThan(FRAGMENT.indexOf('fwidth(y)'));
  expect(facade).toBeLessThan(FRAGMENT.indexOf('float styleHash'));
  expect(FRAGMENT).toContain('y < uShopH + wy');
  expect(FRAGMENT).toContain('uNight > 0.0 && u < -3.0 && isPlain > 0.5');
  expect(FRAGMENT.lastIndexOf('uSignGlow')).toBeGreaterThan(FRAGMENT.indexOf('float shopFloor'));
});
