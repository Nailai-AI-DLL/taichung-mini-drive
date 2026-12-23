import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { KIND } from '../../src/config/buildings';
import { createBuildingMaterial, NIGHT_UNIFORMS } from '../../src/render/building-material';
import { DISTRICT_WINDOWS, MARKET_VALANCE } from '../../src/render/district-facade';
import { NIGHT_STORES, NIGHT_WINDOWS } from '../../src/render/night-facade';
import { pavementGrain } from '../../src/render/paving-detail';
import { DISTRICT } from '../../src/world/gen/district';

function program(look: 'old' | 'fps' = 'fps') {
  const material = createBuildingMaterial(look);
  const shader = { ...THREE.ShaderLib.lambert, uniforms: {} as Record<string, THREE.IUniform> };
  material.onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  material.dispose();
  return shader;
}

describe('街區立面與駕駛視距', () => {
  it('七期大面積反射保留到街廓另一端，細縫與立挺各按像素淡出', () => {
    const text = program().fragmentShader;
    const band = text.match(/float curtainWall = [\s\S]*?smoothstep\(([\d.]+), ([\d.]+), dot\(viewDelta, viewDelta\)/);
    expect(band).toBeTruthy();
    const weight = (m: number) => 1 - THREE.MathUtils.smoothstep(m * m, Number(band![1]), Number(band![2]));
    expect(weight(200)).toBe(1);
    expect(weight(400)).toBeGreaterThan(0);
    expect(weight(400)).toBeLessThan(1);
    expect(weight(550)).toBe(0);
    expect(text).toContain('reflect(-eye, facing) * mat3(viewMatrix)');
    expect(text).toContain('smoothstep(0.039, 0.20, wu)');
    expect(text).toContain('smoothstep(0.14, 0.65, wu)');
    expect(text).toContain('mix(spandrel, 0.19, blurY)');
  });

  it('相機只轉向時，同一視點的反射方向在世界座標中不漂移', () => {
    const view = new THREE.Vector3(2, 1, 3).normalize();
    const n = new THREE.Vector3(1, 0, 0);
    const reference = view.clone().reflect(n);
    for (const angle of [-1.2, 0, 0.63]) {
      const basis = new THREE.Matrix3().setFromMatrix4(
        new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.35, angle, 0.02)),
      );
      const reflected = view.clone().applyMatrix3(basis).reflect(n.clone().applyMatrix3(basis));
      expect(reflected.applyMatrix3(basis.transpose()).distanceTo(reference)).toBeLessThan(1e-8);
    }
  });

  it('陽台與遮陽板只套用一般住宅上層，遮住亮窗但不改首層或招牌', () => {
    const text = program().fragmentShader;
    expect(text).toContain('district == ' + DISTRICT.neutral + ' && plainHome && !caged && residential && fl >= 1.0');
    expect(text.indexOf('inner *= windows')).toBeLessThan(text.indexOf(DISTRICT_WINDOWS));
    expect(text.indexOf(DISTRICT_WINDOWS)).toBeLessThan(text.indexOf(NIGHT_WINDOWS));
    expect(DISTRICT_WINDOWS).toContain('inner *= 1.0 - panel * cover');
    expect(DISTRICT_WINDOWS).toContain('inner *= 1.0 - canopy * panel');
    expect(DISTRICT_WINDOWS).toContain('inner *= 1.0 - upright * curtainWall');
    expect(text.indexOf('float barY =')).toBeLessThan(text.indexOf('float frame = max(glass - inner'));
    expect(text).toContain('district == ' + DISTRICT.fengjia + ' && facadeWeight > 0.0 && shopFloor > 0.0');
    expect(text.indexOf(MARKET_VALANCE)).toBeLessThan(text.indexOf(NIGHT_STORES));
    expect(text).toContain('shopLight *= 1.0 - valance');
    expect(text).toContain('doorW + (bayW - doorW) * 0.50');
  });

  it('洗石子沿用既有雜訊 mip，區域分支不新增時間、貼圖或自發光', () => {
    const { fragmentShader, uniforms } = program();
    expect(uniforms.uNight).toBe(NIGHT_UNIFORMS.uNight);
    expect(uniforms.uGrain.value).toBe(pavementGrain());
    expect(fragmentShader).toContain('det.y > 0.0 && uFrameW > 0.0');
    expect(program('old').uniforms.uDetail.value[KIND.Commercial].y).toBe(0);
    expect(uniforms.uDetail.value[KIND.Commercial].y).toBeGreaterThan(0);
    const details = DISTRICT_WINDOWS + MARKET_VALANCE;
    expect(details.match(/texture\w*\(/g)).toEqual(['textureLod(']);
    expect(details).toContain('textureLod(uGrain');
    expect(details).not.toMatch(/uTime|uniform |totalEmissiveRadiance|dFdx|dFdy/);
  });
});
