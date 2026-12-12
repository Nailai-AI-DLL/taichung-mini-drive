// 地標由 Blender 依材質拆成多個 primitive。只合併同一棟、同一父節點內僅底色不同的靜態網格。
// 保持 MeshStandardMaterial 的玻璃粗糙度、金屬度和雙面設定，不改 GLB 或地圖碰撞外框。
import * as THREE from 'three';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type Part = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
const identity = new THREE.Matrix4();

function isStaticPart(o: THREE.Object3D): o is Part {
  if (!(o instanceof THREE.Mesh) || o.type !== 'Mesh' || o.children.length || !o.visible ||
      o instanceof THREE.InstancedMesh || o instanceof THREE.SkinnedMesh ||
      o.renderOrder !== 0 || o.layers.mask !== 1 || !o.matrix.equals(identity)) return false;
  const g = o.geometry, m = o.material;
  if (!(m instanceof THREE.MeshStandardMaterial) || m.type !== 'MeshStandardMaterial' ||
      m.vertexColors || m.transparent || m.opacity !== 1 || m.alphaTest || m.emissive.getHex() !== 0 ||
      Object.values(m).some((value) => value instanceof THREE.Texture)) return false;
  return !!g.index && !g.groups.length && !g.drawRange.start && g.drawRange.count === Infinity &&
    !Object.keys(g.morphAttributes).length && !g.hasAttribute('color') &&
    ['position', 'normal'].every((name) => {
      const attr = g.getAttribute(name);
      return attr?.itemSize === 3 && !attr.normalized && attr.array instanceof Float32Array;
    });
}

function joinParts(parts: Part[]) {
  if (parts.length < 2) return;
  const inputs = parts.map(({ geometry, material }) => {
    const segment = new THREE.BufferGeometry();
    const position = geometry.getAttribute('position');
    const colors = new Float32Array(position.count * 3);
    // GLTFLoader 讀入的底色已在線性空間，不再轉 sRGB，也不量化成 8 bit。
    for (let i = 0; i < colors.length; i += 3) material.color.toArray(colors, i);
    segment.setAttribute('position', position);
    segment.setAttribute('normal', geometry.getAttribute('normal'));
    segment.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return segment.setIndex(geometry.index);
  });
  const merged = mergeGeometries(inputs);
  if (!merged) return;
  merged.computeBoundingSphere();
  const [first, ...rest] = parts;
  const mat = first.material.clone();
  mat.color.set(0xffffff);
  mat.vertexColors = true;
  first.geometry = merged;
  first.material = mat;
  for (const part of rest) part.removeFromParent();
}

/** 只在解析 GLB 後、存入共用快取前做一次。載入、卸載單格不會重算。 */
export function batchLandmark({ scene, animations }: Pick<GLTF, 'scene' | 'animations'>) {
  if (animations.length) return;
  scene.updateMatrixWorld(true);
  const batches: Part[][] = [];
  scene.traverse((parent) => {
    if (parent.children.length < 2) return;
    const groups = new Map<string, Part[]>();
    for (const part of parent.children) {
      if (!isStaticPart(part)) continue;
      // 只排除識別欄位和要搬到頂點的底色，其餘材質參數必須完全一致。
      const { uuid, name, color, ...settings } = part.material.toJSON();
      const key = JSON.stringify(settings);
      const group = groups.get(key) ?? [];
      group.push(part);
      groups.set(key, group);
    }
    batches.push(...groups.values());
  });
  // traverse 過程不可增刪子節點。
  for (const parts of batches) joinParts(parts);
}
