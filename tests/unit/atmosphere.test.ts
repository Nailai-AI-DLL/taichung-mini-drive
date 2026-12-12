import { expect, it } from 'vitest';
import * as THREE from 'three';
import { LOOK_LIGHT, LOOK_NIGHT } from '../../src/config/look';
import { atmosphere, stabilizeShadow } from '../../src/render/atmosphere';

it('切換日夜只變更天空參數，保留同一個三角形與材質', () => {
  const sky = atmosphere(LOOK_LIGHT);
  const { geometry, material } = sky.mesh;
  expect(geometry.getAttribute('position').count).toBe(3);
  expect(material.depthWrite).toBe(false);
  expect(sky.mesh.frustumCulled).toBe(false);
  expect(material.uniforms.uNightSky.value).toBe(false);
  sky.update(LOOK_NIGHT, true);
  expect(material.uniforms.uNightSky.value).toBe(true);
  expect(material.uniforms.uHorizon.value).toEqual(new THREE.Color(LOOK_NIGHT.skyHorizon));
  sky.update(LOOK_LIGHT, false);
  expect(sky.mesh.material).toBe(material);
  expect(sky.mesh.geometry).toBe(geometry);
  expect(material.uniforms.uSun.value).toEqual(new THREE.Vector3(...LOOK_LIGHT.sunOffset).normalize());
});

it('陰影中心落在光源投影像素上，位移小於半格且維持光照方向', () => {
  const sun = new THREE.DirectionalLight();
  const direction = new THREE.Vector3(...LOOK_LIGHT.sunOffset);
  const right = new THREE.Vector3().crossVectors(sun.up, direction).normalize();
  const vertical = new THREE.Vector3().crossVectors(direction,right).normalize();
  for (const size of [1024, 2048]) {
    sun.shadow.mapSize.set(size,size);
    Object.assign(sun.shadow.camera, {left:-90,right:90,top:90,bottom:-90});
    const at = new THREE.Vector3(8302,243.55,-3893.4);
    stabilizeShadow(sun, LOOK_LIGHT.sunOffset, at.x, at.y, at.z);
    for (const axis of [right,vertical]) {
      const n = sun.target.position.dot(axis) * size / 180;
      expect(n).toBeCloseTo(Math.round(n), 6);
      expect(Math.abs(sun.target.position.dot(axis) - at.dot(axis))).toBeLessThanOrEqual(90 / size);
    }
    expect(sun.position.clone().sub(sun.target.position).distanceTo(direction)).toBeLessThan(1e-8);
  }
});
