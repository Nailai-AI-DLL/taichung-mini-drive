import * as THREE from 'three';
import { expect, it } from 'vitest';
import { updateDetail } from '../../src/render/scene';

it('屋頂只移除索引尾段，邊界保留遲滯，近景完整恢復', () => {
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry());
  mesh.userData.detail = 6;
  scene.add(mesh);
  for (const [x, count] of [[300, Infinity], [330, 30], [300, 30], [270, Infinity]]) {
    updateDetail(scene, new THREE.Vector3(x, 0, 0));
    expect(mesh.geometry.drawRange.count).toBe(count);
  }
});
