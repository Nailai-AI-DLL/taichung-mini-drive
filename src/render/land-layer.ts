// 每個場景一個地表批次。分格保留獨立視錐剔除及生命週期。驅動程式無 multi_draw 時
// Three.js 可沿用同一份幾何逐格送繪，合批後的呼叫次數仍以實機量測為準。
import { BatchedMesh, BufferAttribute, type Material, type Scene } from 'three';
import type { ChunkMeshes } from '../world/chunks';
import { toGeometry } from './geometry';

const layers = new WeakMap<Scene, LandLayer>();
type Land = NonNullable<ChunkMeshes['land']>;

class LandLayer {
  private vertices = 8192;
  private indices = 40960;
  readonly mesh: BatchedMesh;
  readonly cells = new Map<object, number>();

  constructor(material: Material) {
    this.mesh = new BatchedMesh(64, this.vertices, this.indices, material);
    this.mesh.name = 'land-cover';
    this.mesh.renderOrder = 0.5;
    this.mesh.receiveShadow = true;
    // 聚合包圍球不會隨分格卸載更新。改由 BatchedMesh 依每格實際幾何範圍剔除。
    this.mesh.frustumCulled = false;
    this.mesh.perObjectFrustumCulled = true;
    this.mesh.sortObjects = false;
  }

  add(owner: object, land: Land) {
    const m = this.mesh;
    const n = land.position.length / 3,
      k = land.index.length;
    if (m.instanceCount === m.maxInstanceCount) m.setInstanceCount(m.maxInstanceCount * 2);
    // 先回收已卸載的區段。容量不足時才成倍擴大，不因駛入下一格就重傳全區。
    if (n > m.unusedVertexCount || k > m.unusedIndexCount) {
      m.optimize();
      const wantV = this.vertices - m.unusedVertexCount + n,
        wantI = this.indices - m.unusedIndexCount + k;
      if (wantV > this.vertices || wantI > this.indices) {
        while (this.vertices < wantV) this.vertices *= 2;
        while (this.indices < wantI) this.indices *= 2;
        m.setGeometrySize(this.vertices, this.indices);
      }
    }
    const geo = toGeometry(land);
    geo.setAttribute('aLand', new BufferAttribute(land.pattern, 3));
    const id = m.addGeometry(geo);
    m.addInstance(id);
    this.cells.set(owner, id);
    geo.dispose();
  }
}

export function addLand(scene: Scene, owner: object, land: Land, material: Material) {
  let group = layers.get(scene);
  if (!group) {
    group = new LandLayer(material);
    scene.add(group.mesh);
    layers.set(scene, group);
  }
  group.add(owner, land);
}

export function removeLand(scene: Scene, owner: object) {
  const group = layers.get(scene);
  const id = group?.cells.get(owner);
  if (!group || id === undefined) return;
  group.mesh.deleteGeometry(id);
  group.cells.delete(owner);
  if (group.cells.size) return;
  scene.remove(group.mesh);
  group.mesh.dispose();
  layers.delete(scene);
}
