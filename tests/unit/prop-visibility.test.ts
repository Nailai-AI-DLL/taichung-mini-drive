import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PropLayer, type Variant } from '../../src/render/props';
import { setNightShadow, setShadowQuality } from '../../src/render/quality';

function fixture(geometry: THREE.BufferGeometry = new THREE.BoxGeometry()) {
  const camera = new THREE.PerspectiveCamera(90, 1, 0.1, 50);
  const sun = new THREE.DirectionalLight();
  sun.position.set(0, 0, 10);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -2, right: 2, bottom: -2, top: 2, near: 0.1, far: 20 });
  const scene = new THREE.Scene();
  const material = new THREE.MeshLambertMaterial();
  const v: Variant = { geometry, material, mesh: null, outline: { geometry, material, mesh: null } };
  const layer = PropLayer.fromVariants(scene, [[v]], ['tree']);
  const draw = () => layer.updateView(camera, sun);
  return { camera, sun, scene, v, layer, draw };
}

describe('樹木逐實例視野與投影', () => {
  it('保留身後投影者，陰影只送入必要實例，描邊與本體共用矩陣', () => {
    const { v, layer, draw, sun } = fixture();
    layer.set({}, new Float32Array([0, 6, -12, 0, 1, 0, 0, 3, 0, 1, 0, 30, -12, 0, 1]));
    draw();
    const mesh = v.mesh!;
    expect(mesh.count).toBe(2);
    expect(v.outline!.mesh!.instanceMatrix).toBe(mesh.instanceMatrix);
    expect(v.outline!.mesh!.count).toBe(2);
    Reflect.apply(mesh.onBeforeShadow, mesh, []);
    expect(mesh.count).toBe(1);
    expect(mesh.instanceMatrix.array[14]).toBe(3);
    Reflect.apply(mesh.onAfterShadow, mesh, []);
    expect(mesh.count).toBe(2);
    setNightShadow(sun, true);
    sun.shadow.needsUpdate = false;
    draw();
    expect(mesh.count).toBe(1);
    expect(mesh.instanceMatrix.array[14]).toBe(-12);
    expect(mesh.castShadow).toBe(false);
    setShadowQuality(sun, 'low');
    draw();
    expect(mesh.count).toBe(2);
    setNightShadow(sun, false);
    draw();
    expect(mesh.castShadow).toBe(true);
  });

  it('相機微移不重送。轉向、換格和卸載在下次繪製前同步', () => {
    const { camera, sun, v, layer, draw } = fixture();
    sun.castShadow = false;
    const key = {};
    layer.set(key, new Float32Array([0, 0, -15, 0, 1, 0, 0, 18, 0, 1]));
    draw();
    const mesh = v.mesh!, version = mesh.instanceMatrix.version;
    expect(mesh.count).toBe(1);
    camera.position.x += 0.001;
    draw();
    expect(mesh.instanceMatrix.version).toBe(version);
    camera.rotation.y = Math.PI;
    draw();
    expect(mesh.instanceMatrix.array[14]).toBe(18);
    layer.delete(key);
    layer.set(key, new Float32Array([0, 0, 21, 0, 1]));
    draw();
    expect(mesh.instanceMatrix.version).toBe(version + 2);
    expect(mesh.instanceMatrix.array[14]).toBe(21);
    layer.delete(key);
    draw();
    expect(mesh.count).toBe(0);
    expect(mesh.visible || v.outline!.mesh!.visible).toBe(false);
  });

  it('偏心樹冠依旋轉和縮放裁切，容量成長時替換舊網格', () => {
    const { sun, v, layer, scene, draw } = fixture(new THREE.BoxGeometry().translate(0, 0, 4));
    sun.castShadow = false;
    const key = {};
    const pose = [0, 17, -12, Math.PI / 2, 2];
    layer.set(key, new Float32Array(pose));
    draw();
    const old = v.mesh!;
    expect(old.count).toBe(1);
    layer.set(key, new Float32Array(Array.from({ length: 300 }, () => pose).flat()));
    draw();
    expect(scene.children).toHaveLength(2);
    expect(scene.children).not.toContain(old);
    expect(layer.counts()).toEqual([300]);
  });
});

it('開場多格只在首次送繪時整批配置，保留最後一次設定', () => {
  const { layer, v, draw } = fixture();
  const first = {};
  layer.deferUpdates().set(first, new Float32Array([0, 0, -5, 0, 1]));
  layer.set({}, new Float32Array([0, 1, -5, 0, 1]));
  layer.set(first, new Float32Array([0, 2, -5, 0, 1]));
  expect(v.mesh).toBeNull();
  draw();
  expect(v.mesh!.count).toBe(2);
  expect(v.mesh!.instanceMatrix.array[12]).toBe(2);
});

it('遠近分級保留中景本體，移動後重選描邊', () => {
  const { camera, layer, draw, v } = fixture();
  camera.far = 900;
  camera.updateProjectionMatrix();
  layer.set({}, new Float32Array([0,0,-700,0,1, 0,0,-200,0,1, 0,0,-40,0,1]));
  draw();
  expect(v.mesh!.count).toBe(2);
  expect(v.outline!.mesh!.count).toBe(1);
  camera.position.z = -600;
  draw();
  expect(v.mesh!.count).toBe(1);
  expect(v.outline!.mesh!.count).toBe(1);
});
