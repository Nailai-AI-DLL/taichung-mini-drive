import * as THREE from 'three';
import type { MeshArrays } from '../map/types';

export function toGeometry(m: MeshArrays): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(m.position, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(m.normal, 3));
  // 頂點色存的是 sRGB 0–255,轉成線性空間給 three.js
  const lin = new Float32Array(m.color.length);
  const c = new THREE.Color();
  for (let i = 0; i < m.color.length; i += 3) {
    c.setRGB(m.color[i] / 255, m.color[i + 1] / 255, m.color[i + 2] / 255, THREE.SRGBColorSpace);
    lin[i] = c.r;
    lin[i + 1] = c.g;
    lin[i + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(lin, 3));
  if (m.wall) geo.setAttribute('aWall', new THREE.BufferAttribute(m.wall, 3));
  if (m.layer) geo.setAttribute('aLayer', new THREE.BufferAttribute(m.layer, 1));
  geo.setIndex(new THREE.BufferAttribute(m.index, 1));
  geo.computeBoundingSphere();
  return geo;
}
