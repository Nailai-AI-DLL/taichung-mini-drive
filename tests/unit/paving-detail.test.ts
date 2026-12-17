import { it, expect } from 'vitest';
import * as THREE from 'three';
import { pavementGrain, PAVING_DETAIL, GROUND_CLASS, DECK_CLASS } from '../../src/render/paving-detail';
import { StreetGlow } from '../../src/render/street-glow';
import { PALETTE, hexToRgb } from '../../src/config/palette';
import { HOME_PAVERS, SHOP_PAVERS, ALT_PAVERS } from '../../src/world/gen/forecourt';
import { SPACE_COLORS } from '../../src/world/gen/open-space';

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

it('現有色票區分柏油、方板、錯縫磚與廣場，地面標線和綠地不套磚', () => {
  const groups = GROUND_CLASS.split(/\? [1-5]\.0/);
  const swatch = (rgb: [number, number, number]) => new THREE.Color()
    .setRGB(rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, THREE.SRGBColorSpace)
    .toArray().map(x => x.toFixed(7)).join(',');
  const palette = [
    [hexToRgb(PALETTE.road)],
    [hexToRgb(PALETTE.sidewalk), HOME_PAVERS],
    [SHOP_PAVERS, ALT_PAVERS, SPACE_COLORS.path],
    [SPACE_COLORS.plaza, SPACE_COLORS.corner],
    [SPACE_COLORS.parking],
  ];
  for (const [i, colors] of palette.entries()) {
    for (const color of colors) expect(groups.findIndex(g => g.includes(swatch(color)))).toBe(i);
  }
  for (const shade of [PALETTE.markWhite, PALETTE.markYellow, PALETTE.park]) {
    expect(GROUND_CLASS).not.toContain(swatch(hexToRgb(shade)));
  }
  expect(PAVING_DETAIL).toContain('tileUV = vStreetXZ / slab');
  expect(PAVING_DETAIL).toContain('mod(floor(tileUV.y), 2.0)');
  expect(PAVING_DETAIL).toContain('visible.x *= visible.y');
  expect(PAVING_DETAIL.match(/textureGrad\(/g)).toHaveLength(2);
});

it('河道不接收街燈，橋面細節限於素面材質', () => {
  expect(GROUND_CLASS).toContain('? -1.0');
  expect(GROUND_CLASS).toContain('? -2.0');
  expect(DECK_CLASS).toContain('if (aWall.y == 6.0)');
  expect(PAVING_DETAIL).toContain('abs(vPaving)');
});

it('水面、河岸與路緣顏色各自配對，城市柏油只在近景出現修補色差', () => {
  for (const [hex, code] of [[PALETTE.water, -1], ['#8e9a89', -2], [PALETTE.curb, 6]] as const) {
    const rgb = new THREE.Color(hex).toArray().map(v => v.toFixed(7)).join(',');
    expect(GROUND_CLASS).toContain(rgb + ')) < 0.0001) ? ' + code + '.0');
  }
  expect(PAVING_DETAIL).toContain('nearWeight * relief');
});
