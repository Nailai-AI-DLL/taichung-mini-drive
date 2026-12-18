// Tripo 街道物件(decisions/0020):行道樹、路燈用 GLB 樣板 + InstancedMesh 畫。
// 每種樣板(例如 3 棵不同的松樹、1 支路燈)一個 InstancedMesh;所有已載入格子共用。
// 每格只帶 [種類, x, z, 朝向, 大小]。每幀合併格子異動，只有可見集合變動時才更新實例緩衝。
// 先用程式生成樣板，GLB 載入後按種類替換，慢載或缺件期間仍看得見碰撞物。
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PROP_KIND, PROP_LIGHT_STYLE, PROP_MODELS } from '../config/props';
import { TREE_REF_HEIGHT } from '../config/furniture';
import { furnitureColors } from '../world/chunks';
import { addStreetLight, treeTemplate } from '../world/gen/furniture';
import { MeshBuilder } from '../world/gen/mesh';
import { toGeometry } from './geometry';
import { CAR_TOON, outlineMaterial, toonMapMaterial, toonVertexColorMaterial } from './car-style';

export type Variant = {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  mesh: THREE.InstancedMesh | null;
  batch?: PropBatch;
  /** 描邊(背面外擴;和本體共用 instanceMatrix) */
  outline?: { geometry: THREE.BufferGeometry; material: THREE.Material; mesh: THREE.InstancedMesh | null };
};

/** 保留每格的原始矩陣。GPU 只接收相機或太陽看得見的實例，投影者排在前面。
 * 太陽渲染時只需暫用較短的 count，無需第二組 draw call 或上傳第二次。 */
class PropBatch {
  readonly matrices: Float32Array;
  private readonly bounds: Float32Array;
  private readonly groups: Uint8Array;
  private readonly sphere = new THREE.Sphere();
  outlined = 0;
  private shadows = 0;
  private total = 0;
  size = 0;

  constructor(private readonly mesh: THREE.InstancedMesh) {
    const capacity = mesh.instanceMatrix.count;
    this.matrices = new Float32Array(capacity * 16);
    this.bounds = new Float32Array(capacity * 4);
    this.groups = new Uint8Array(capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    mesh.onBeforeShadow = () => { mesh.count = this.shadows; };
    mesh.onAfterShadow = () => { mesh.count = this.total; };
  }

  add(x: number, y: number, z: number, c: number, sn: number, s: number) {
    const i = this.size++, m = this.matrices, o = i * 16;
    m[o] = c; m[o + 2] = sn; m[o + 5] = s;
    m[o + 8] = -sn; m[o + 10] = c;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1;
    const { center, radius } = this.mesh.geometry.boundingSphere!;
    const b = this.bounds, k = i * 4;
    b[k] = x + c * center.x - sn * center.z;
    b[k + 1] = y + s * center.y;
    b[k + 2] = z + sn * center.x + c * center.z;
    b[k + 3] = radius * Math.abs(s) + 0.25; // 包住描邊和浮點誤差
  }

  select(view: THREE.Frustum | null, shadow: THREE.Frustum | null, dirty: boolean, eye?: THREE.Vector3) {
    const { mesh, sphere, bounds, groups, matrices } = this;
    let shadows = 0, near = 0;
    for (let i = 0; i < this.size; i++) {
      sphere.center.fromArray(bounds, i * 4);
      sphere.radius = bounds[i * 4 + 3] + (groups[i] ? 1 : 0); // 邊界預留，減少來回進出
      // 陰影、近景、遠景依序共用矩陣，遠景不畫細描邊。保留切換緩衝。
      const d2 = eye ? eye.distanceToSquared(sphere.center) : 0;
      const close = d2 < (groups[i] === 2 ? 165 : 145) ** 2;
      const inRange = d2 < ((groups[i] ? 620 : 590) + sphere.radius) ** 2;
      const group = !view || shadow?.intersectsSphere(sphere) ? 1
        : inRange && view.intersectsSphere(sphere) ? (close ? 2 : 3) : 0;
      if (group === 2) near++;
      if (group === 1) shadows++;
      if (groups[i] !== group) dirty = true;
      groups[i] = group;
    }
    if (!dirty) return;
    const out = mesh.instanceMatrix.array;
    this.outlined = shadows + near;
    let head = 0, mid = shadows, tail = this.outlined;
    for (let i = 0; i < this.size; i++) {
      if (!groups[i]) continue;
      const dst = (groups[i] === 1 ? head++ : groups[i] === 2 ? mid++ : tail++) * 16;
      for (let k = 0; k < 16; k++) out[dst + k] = matrices[i * 16 + k];
    }
    this.shadows = shadows;
    this.total = mesh.count = tail;
    mesh.castShadow = shadows > 0;
    mesh.visible = tail > 0;
    mesh.instanceMatrix.clearUpdateRanges();
    if (tail) {
      mesh.instanceMatrix.addUpdateRange(0, tail * 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

/**
 * 路燈分色(方案 A):拆成不共用頂點的三角形,依每個面的位置與法向量塗燈桿色或燈罩色(頂點色)。
 * 燈罩 = 高度 ≥ lensMinH × 最高點、離燈桿 x > lensMinX、面朝下。回傳新幾何與燈罩面數。
 */
export function paintLight(src: THREE.BufferGeometry, style = PROP_LIGHT_STYLE) {
  const g = src.index ? src.toNonIndexed() : src.clone();
  g.deleteAttribute('uv');
  const pos = g.getAttribute('position');
  let top = -Infinity;
  for (let i = 0; i < pos.count; i++) top = Math.max(top, pos.getY(i));
  const pole = new THREE.Color(style.pole), lens = new THREE.Color(style.lens);
  const col = new Float32Array(pos.count * 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  let lensFaces = 0;
  for (let f = 0; f < pos.count; f += 3) {
    a.fromBufferAttribute(pos, f); b.fromBufferAttribute(pos, f + 1); c.fromBufferAttribute(pos, f + 2);
    n.subVectors(c, b).cross(b.clone().sub(a)).normalize();
    const cy = (a.y + b.y + c.y) / 3, cx = (a.x + b.x + c.x) / 3;
    const isLens = cy >= top * style.lensMinH && cx > style.lensMinX && n.y < style.lensNormalY;
    if (isLens) lensFaces++;
    const k = isLens ? lens : pole;
    for (let v = 0; v < 3; v++) col.set([k.r, k.g, k.b], (f + v) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return { geometry: g, lensFaces };
}

/** 描邊用幾何:只留位置、合併重疊頂點後算平滑法向量(否則硬邊處外擴會裂開) */
function outlineGeometry(src: THREE.BufferGeometry) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', src.getAttribute('position').clone());
  if (src.index) g.setIndex(src.index.clone());
  const m = mergeVertices(g, 1e-3);
  m.computeVertexNormals();
  return m;
}

/** 依位置挑樣板(同一點每次都一樣) */
export function pickVariant(x: number, z: number, n: number) {
  const h = Math.imul(Math.round(x * 10), 73856093) ^ Math.imul(Math.round(z * 10), 19349663);
  return (h >>> 0) % n;
}

/** 每一種替身各自擁有幾何與材質，可在對應模型就緒時單獨釋放。 */
function fallbackVariant(treeKind: number | null): Variant {
  const colors = furnitureColors();
  let geometry: THREE.BufferGeometry;
  if (treeKind === null) {
    const mb = new MeshBuilder();
    addStreetLight(mb, [0, 0], 0, colors);
    geometry = toGeometry(mb.toArrays());
  } else {
    geometry = toGeometry(treeTemplate(treeKind, colors));
    geometry.computeBoundingBox();
    // 與 GLB 同樣以樹幹底為原點，依同一基準樹高套用每棵的縮放。
    geometry.scale(1, TREE_REF_HEIGHT / geometry.boundingBox!.max.y, 1);
  }
  return { geometry, material: new THREE.MeshLambertMaterial({ vertexColors: true }), mesh: null };
}

export class PropLayer {
  private readonly chunks = new Map<object, Float32Array>();
  private readonly view = new THREE.Frustum();
  private readonly projection = new THREE.Matrix4();
  private dirty = false;
  private streaming = false;
  /** 依種類(PROP_KIND)的樣板清單 */
  private variants: Variant[][] = [];

  /** 程式生成樹(0044):直接給樣板(依種類 = 樹形 0–4,每種一個),不載 GLB */
  static fromVariants(scene: THREE.Scene, variants: Variant[][], names: string[]) {
    const l = new PropLayer(scene, null);
    l.variants = variants;
    l.names = names;
    return l;
  }

  /** 低多邊形樹(0045):GLB 裡依名稱取節點,每個樹形一個樣板;頂點色、平面陰影 */
  static fromGlbNodes(scene: THREE.Scene, url: string, nodes: readonly string[], yAt?: (x: number, z: number) => number) {
    const l = new PropLayer(scene, null, yAt);
    l.variants = nodes.map((_, k) => [fallbackVariant(k)]);
    l.names = nodes.map((n, k) => `tree${k}-${n}`);
    new GLTFLoader()
      .loadAsync(url)
      .then((gltf) => {
        gltf.scene.updateMatrixWorld(true);
        const material = new THREE.MeshLambertMaterial({ vertexColors: true });
        const geo = new Map<string, THREE.BufferGeometry>();
        gltf.scene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) geo.set(o.name || o.parent?.name || '', m.geometry.clone().applyMatrix4(m.matrixWorld));
        });
        nodes.forEach((n, k) => {
          const g = geo.get(n);
          if (!g?.getAttribute('position')?.count || !g.getAttribute('color')) {
            console.warn(`低多邊形樹缺節點或頂點色 ${n}，保留程式生成樹`);
            return;
          }
          l.replaceFallback(k, [{ geometry: g, material, mesh: null }]);
        });
        l.invalidate();
      })
      .catch((e) => console.warn('低多邊形樹載入失敗', e));
    return l;
  }

  private names = ['tree', 'light'];

  constructor(private readonly scene: THREE.Scene, base: string | null, private readonly yAt?: (x: number, z: number) => number) {
    if (base === null) return;
    const kinds = [PROP_MODELS.tree, PROP_MODELS.light];
    this.variants = [[fallbackVariant(0)], [fallbackVariant(null)]];
    kinds.forEach((url, kind) => {
      loadVariants(base + url, kind === PROP_KIND.Light)
        .then((variants) => {
          if (!variants.length) throw new Error('樣板沒有網格');
          this.replaceFallback(kind, variants);
          this.invalidate();
        })
        .catch((e) => console.warn(`街道物件樣板載入失敗 ${url}，保留程式生成模型`, e));
    });
  }

  private replaceFallback(kind: number, variants: Variant[]) {
    const [fallback] = this.variants[kind];
    if (fallback.mesh) {
      this.scene.remove(fallback.mesh);
      fallback.mesh.dispose();
    }
    fallback.geometry.dispose();
    fallback.material.dispose();
    this.variants[kind] = variants;
  }

  /** 目前畫出的數量(依種類) */
  counts() {
    return this.variants.map((vs) => vs.reduce((t, v) => t + (v.mesh?.count ?? 0), 0));
  }

  set(key: object, poses: Float32Array) {
    if (!poses.length) return this.delete(key);
    this.chunks.set(key, poses);
    this.invalidate();
  }

  delete(key: object) {
    if (this.chunks.delete(key)) this.invalidate();
  }

  /** 大批載入時等本幀所有格子到齊，再統一產生一次實例緩衝。 */
  deferUpdates() {
    this.streaming = true;
    return this;
  }

  private invalidate() {
    this.dirty = true;
    if (!this.streaming) {
      this.rebuild();
      this.select(null, null);
    }
  }

  /** 在相機和光源定位後、每次畫場景之前呼叫。夜間陰影停止更新時只保留相機視野。 */
  updateView(camera: THREE.Camera, sun: THREE.DirectionalLight) {
    this.streaming = true;
    if (this.dirty) this.rebuild();
    camera.updateWorldMatrix(true, false);
    this.projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.view.setFromProjectionMatrix(this.projection, camera.coordinateSystem, camera.reversedDepth);
    const shadow = sun.shadow;
    const active = sun.castShadow && (shadow.autoUpdate || shadow.needsUpdate);
    if (active) {
      sun.updateWorldMatrix(true, false);
      sun.target.updateWorldMatrix(true, false);
      if (!shadow.map) shadow.camera.updateProjectionMatrix();
      shadow.updateMatrices(sun);
    }
    this.select(this.view, active ? shadow.getFrustum() : null, camera.position);
  }

  private select(view: THREE.Frustum | null, shadow: THREE.Frustum | null, eye?: THREE.Vector3) {
    for (const vs of this.variants)
      for (const v of vs) {
        if (!v.mesh || !v.batch) continue;
        v.batch.select(view, shadow, this.dirty, eye);
        if (v.outline?.mesh) {
          v.outline.mesh.count = v.batch.outlined;
          v.outline.mesh.visible = v.batch.outlined > 0;
        }
      }
    this.dirty = false;
  }

  private rebuild() {
    // 先數每個樣板要畫幾個
    const need = this.variants.map((vs) => vs.map(() => 0));
    for (const p of this.chunks.values())
      for (let k = 0; k < p.length; k += 5) {
        const vs = this.variants[p[k]];
        if (vs?.length) need[p[k]][pickVariant(p[k + 1], p[k + 2], vs.length)]++;
      }
    this.variants.forEach((vs, kind) =>
      vs.forEach((v, j) => {
        const n = need[kind][j];
        if (!v.mesh && n === 0) return;
        if (!v.mesh || v.mesh.instanceMatrix.count < n) {
          if (v.mesh) {
            this.scene.remove(v.mesh);
            v.mesh.dispose();
          }
          if (v.outline?.mesh) {
            this.scene.remove(v.outline.mesh);
            v.outline.mesh.dispose();
          }
          let cap = 256;
          while (cap < n) cap *= 2;
          v.mesh = new THREE.InstancedMesh(v.geometry, v.material, cap);
          v.batch = new PropBatch(v.mesh);
          // 分散在整個載入範圍,用樣板的包圍球剔除會錯
          v.mesh.frustumCulled = false;
          v.mesh.castShadow = true;
          v.mesh.receiveShadow = true;
          v.mesh.name = `props-${this.names[kind] ?? kind}-${j}`;
          this.scene.add(v.mesh);
          if (v.outline) {
            const o = new THREE.InstancedMesh(v.outline.geometry, v.outline.material, cap);
            o.instanceMatrix = v.mesh.instanceMatrix;
            o.frustumCulled = false;
            o.name = v.mesh.name + '-outline';
            v.outline.mesh = o;
            this.scene.add(o);
          }
        }
        v.batch!.size = 0;
      }),
    );
    for (const p of this.chunks.values())
      for (let k = 0; k < p.length; k += 5) {
        const vs: Variant[] | undefined = this.variants[p[k]];
        if (!vs?.length) continue;
        const batch = vs[pickVariant(p[k + 1], p[k + 2], vs.length)].batch!;
        // 繞 y 旋轉 a(局部 +x → (cos a, 0, sin a)),再等比縮放 s;直接寫元素,不建暫時物件
        const a = p[k + 3], s = p[k + 4];
        const c = Math.cos(a) * s, sn = Math.sin(a) * s;
        const y = this.yAt ? this.yAt(p[k + 1], p[k + 2]) : 0;
        batch.add(p[k + 1], y, p[k + 2], c, sn, s);
      }
  }
}

/** 一個 GLB 裡的每個網格節點 = 一個樣板(幾何套用節點變換;材質換成卡通材質;light = 路燈方案 A:分色 + 描邊、不用貼圖) */
async function loadVariants(url: string, light = false): Promise<Variant[]> {
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  const out: Variant[] = [];
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.geometry.getAttribute('position')?.count) return;
    const geometry = m.geometry.clone().applyMatrix4(m.matrixWorld);
    const src = m.material as THREE.MeshStandardMaterial;
    if (light) {
      out.push({
        geometry: paintLight(geometry).geometry,
        material: toonVertexColorMaterial(),
        mesh: null,
        outline: { geometry: outlineGeometry(geometry), material: outlineMaterial(PROP_LIGHT_STYLE.outline, CAR_TOON.outlineColor), mesh: null },
      });
    } else out.push({ geometry, material: toonMapMaterial(src.map ?? null, src.color), mesh: null });
  });
  return out;
}
