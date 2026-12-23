// 場景:天空、光影、地面、地圖網格、M0 灰色方塊車。
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { PALETTE } from '../config/palette';
import type { MeshArrays } from '../map/types';
import type { ChunkMeshes, FurnitureMeshes } from '../world/chunks';
import type { ElevationSampler } from '../world/surface';
import type { VehicleParams } from '../vehicle/params';
import { createBuildingMaterial, setBuildingNight } from './building-material';
import { buildingLookFromSearch } from '../config/buildings';
import { createClouds } from './clouds';
import type { MiniCar } from './mini-car';
import { HEADLIGHT, LOOK_LIGHT, LOOK_LIGHT_OLD, LOOK_NIGHT } from '../config/look';
import { atmosphere, stabilizeShadow } from './atmosphere';
import { streetGlow } from './street-glow';
import { ScooterLayer } from './scooters';
import { PropLayer } from './props';
import { addLand, removeLand } from './land-layer';
import { toGeometry } from './geometry';
import { batchLandmark } from './landmark-batch';
import { DEFAULT_QUALITY, renderDpr, setNightShadow, setShadowQuality, type GraphicsQuality } from './quality';
import { LOWPOLY_TREE_NODES, PROP_MODELS, propsMode } from '../config/props';
import { scooterTemplate } from '../world/gen/furniture';
import { hexToRgb } from '../config/palette';

export function createRenderer(canvas: HTMLCanvasElement, quality: GraphicsQuality = DEFAULT_QUALITY) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(renderDpr(quality, window.devicePixelRatio, window.innerWidth, window.innerHeight));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // 色調映射(decisions/0015 第二批):受光面不再直接爆成白色,保留牆面原本的淡色;
  // Neutral 對 0.8 以下的顏色幾乎不改,方案丙色票維持原樣
  renderer.toneMapping = THREE.NeutralToneMapping;
  return renderer;
}

export interface World3D {
  scene: THREE.Scene;
  sky: ReturnType<typeof atmosphere>;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  clouds: THREE.Object3D;
  onLightChange?: (L: typeof LOOK_LIGHT) => void;
}

/** 太陽相對車子的位置(followSun 用;setLook 切換新舊光照時一起換) */
let sunOffset: [number, number, number] = LOOK_LIGHT.sunOffset;

let lookOn = true;
let nightOn = false;
/** 綠美圖夜裡從玻璃與金屬網透出的內光（0064）。以 GLB 材質名稱對應強度。 */
const LANTERN_GLOW: Record<string, number | undefined> = { gm_glass: 0.85, gm_mesh: 0.32 };
const glowMaterials = new Map<THREE.MeshStandardMaterial, number>();
/** 只在夜間顯示的攤位網格 */
const nightMeshes = new Set<THREE.Object3D>();

/** 切換新舊光照(decisions/0016;on = false 是改版前,前後對照用);夜景開著時只記下來,關夜景時再套用 */
export function setLook(w: World3D, on: boolean) {
  lookOn = on;
  if (!nightOn) applyLight(w, on ? LOOK_LIGHT : LOOK_LIGHT_OLD);
}

/** 夜景開關(decisions/0042,N 鍵):天空、霧、月光;建築窗燈 / 店面 / 招牌發光;夜裡關太陽陰影 */
export function setNight(w: World3D, on: boolean) {
  nightOn = on;
  applyLight(w, on ? LOOK_NIGHT : lookOn ? LOOK_LIGHT : LOOK_LIGHT_OLD);
  setNightShadow(w.sun, on);
  setBuildingNight(on);
  streetGlow(w.scene).setNight(on);
  for (const mesh of nightMeshes) mesh.visible = on;
  for (const [m, glow] of glowMaterials) m.emissiveIntensity = on ? glow : 0;
}

export function isNight() {
  return nightOn;
}

function applyLight(w: World3D, L: typeof LOOK_LIGHT) {
  w.sun.color.set(L.sunColor);
  w.sun.intensity = L.sunIntensity;
  w.hemi.color.set(L.hemiSky);
  w.hemi.groundColor.set(L.hemiGround);
  w.hemi.intensity = L.hemiIntensity;
  sunOffset = L.sunOffset;
  // 日月方位不同，切換當下就對齊天空，毋須等下一次跟車更新。
  w.sun.position.set(...sunOffset).add(w.sun.target.position);
  w.sky.update(L, nightOn);
  const fog = w.scene.fog;
  if (fog instanceof THREE.Fog) {
    fog.color.set(L.skyHorizon);
    fog.near = L.fogNear;
    fog.far = L.fogFar;
  } else w.scene.fog = new THREE.Fog(L.skyHorizon, L.fogNear, L.fogFar);
  w.onLightChange?.(L);
}

/** 地圖邊界外延地形裙邊：無縫延展邊界 DTM 高程至 GROUND_MARGIN，避免靠近北側／東側邊界（如台 74 北段）時地面驟降露白或見底 */
function outerTerrainSkirtGeometry(bounds: [number, number, number, number], elevation: ElevationSampler): THREE.BufferGeometry {
  const [minX, minZ, maxX, maxZ] = bounds;
  const ringSteps = [80, 200, 400, 700, GROUND_MARGIN];
  const axisCoords = (lo: number, hi: number): number[] => {
    const out: number[] = [];
    for (let i = ringSteps.length - 1; i >= 0; i--) out.push(lo - ringSteps[i]);
    const innerSteps = Math.max(2, Math.ceil((hi - lo) / 80));
    for (let k = 0; k <= innerSteps; k++) out.push(lo + ((hi - lo) * k) / innerSteps);
    for (const d of ringSteps) out.push(hi + d);
    return out;
  };
  const xs = axisCoords(minX, maxX);
  const zs = axisCoords(minZ, maxZ);
  const nx = xs.length;
  const nz = zs.length;
  const pos = new Float32Array(nx * nz * 3);
  for (let r = 0; r < nz; r++) {
    const z = zs[r];
    for (let c = 0; c < nx; c++) {
      const x = xs[c];
      const off = (r * nx + c) * 3;
      pos[off] = x;
      pos[off + 1] = elevation.sampleY(x, z) - 0.15;
      pos[off + 2] = z;
    }
  }
  const idx: number[] = [];
  for (let r = 0; r + 1 < nz; r++) {
    const z0 = zs[r], z1 = zs[r + 1];
    const zInside = z0 >= minZ - 1e-4 && z1 <= maxZ + 1e-4;
    for (let c = 0; c + 1 < nx; c++) {
      const x0 = xs[c], x1 = xs[c + 1];
      if (zInside && x0 >= minX - 1e-4 && x1 <= maxX + 1e-4) continue;
      const a = r * nx + c;
      const b = a + 1;
      const d = (r + 1) * nx + c;
      const e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** 地面平面要蓋住整個區域,再往外多 GROUND_MARGIN(鏡頭遠裁切 1500 m,霧在 720 m 已全白) */
export const GROUND_MARGIN = 1000;

/** 地面平面的中心與大小:區域邊界 [minX, minZ, maxX, maxZ] 往外擴 GROUND_MARGIN */
export function groundPlane(bounds: [number, number, number, number]) {
  const [minX, minZ, maxX, maxZ] = bounds;
  return { cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2, w: maxX - minX + 2 * GROUND_MARGIN, h: maxZ - minZ + 2 * GROUND_MARGIN };
}

/**
 * 地面平面;holes = 下沉地標的外框(世界座標 [x, z],decisions/0035),在地面挖洞讓模型往下凹。
 * ShapeGeometry 在 XY 平面,轉 -90° 後 (x, y) → (x, 0, -y),所以形狀座標用 (x, -z)。
 */
export function groundGeometry(bounds: [number, number, number, number], holes: [number, number][][] = []): THREE.BufferGeometry {
  const gp = groundPlane(bounds);
  if (!holes.length) return new THREE.PlaneGeometry(gp.w, gp.h).rotateX(-Math.PI / 2).translate(gp.cx, 0, gp.cz);
  const [x0, x1, z0, z1] = [gp.cx - gp.w / 2, gp.cx + gp.w / 2, gp.cz - gp.h / 2, gp.cz + gp.h / 2];
  const shape = new THREE.Shape([new THREE.Vector2(x0, -z1), new THREE.Vector2(x1, -z1), new THREE.Vector2(x1, -z0), new THREE.Vector2(x0, -z0)]);
  for (const h of holes) shape.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z))));
  return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);
}

export function createScene(
  bounds: [number, number, number, number],
  holes: [number, number][][] = [],
  hasTerrain = false,
  elevation?: ElevationSampler,
): World3D {
  const scene = new THREE.Scene();
  const sky = atmosphere(LOOK_LIGHT);
  scene.add(sky.mesh);
  scene.fog = new THREE.Fog(LOOK_LIGHT.skyHorizon, LOOK_LIGHT.fogNear, LOOK_LIGHT.fogFar);

  // 光照數值在 src/config/look.ts(decisions/0016:午後斜陽、天空偏藍、地面偏暖);改版前的值是 LOOK_LIGHT_OLD
  const hemi = new THREE.HemisphereLight(LOOK_LIGHT.hemiSky, LOOK_LIGHT.hemiGround, LOOK_LIGHT.hemiIntensity);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(LOOK_LIGHT.sunColor, LOOK_LIGHT.sunIntensity);
  sun.position.set(...LOOK_LIGHT.sunOffset);
  sun.castShadow = true;
  setShadowQuality(sun, DEFAULT_QUALITY);
  const sc = sun.shadow.camera;
  sc.left = -90;
  sc.right = 90;
  sc.top = 90;
  sc.bottom = -90;
  sc.near = 10;
  sc.far = 400;
  sun.shadow.bias = -0.0005;
  sun.shadow.normalBias = 0.17;
  scene.add(sun, sun.target);

  // 平面模式用單一大平面地面;3D 地形模式除了低底板外，同步沿地圖邊界外延真實高度的地形裙邊與霧銜接
  const ground = new THREE.Mesh(
    hasTerrain ? groundGeometry(bounds) : groundGeometry(bounds, holes),
    new THREE.MeshLambertMaterial({ color: PALETTE.ground }),
  );
  if (hasTerrain) ground.position.y = -45;
  ground.receiveShadow = true;
  scene.add(ground);
  if (hasTerrain && elevation) {
    const skirt = new THREE.Mesh(
      outerTerrainSkirtGeometry(bounds, elevation),
      new THREE.MeshLambertMaterial({ color: PALETTE.ground }),
    );
    skirt.name = 'outer-terrain-skirt';
    scene.add(skirt);
  }
  const clouds = createClouds(bounds);
  scene.add(clouds);
  return { scene, sun, hemi, clouds, sky };
}

/** 陰影只在車子附近計算:光源跟著車移動(地形模式下同步跟隨車子高度 y) */
export function followSun(sun: THREE.DirectionalLight, x: number, z: number, y = 0) {
  stabilizeShadow(sun, sunOffset, x, y, z);
}

/** 地面類每高 1 m 往鏡頭方向的深度偏移(NDC)。各層只差幾毫米,靠這個決定前後,遠處才不會閃爍 */
export const GROUND_DEPTH_BIAS = 1e-3;

let buildingMat: THREE.Material | null = null;
let scooters: ScooterLayer | null = null;
let props: PropLayer | null = null;

/** 依整格包圍球最近距離切換屋頂與店招，不裁切主體、街具或橋面。 */
export function updateDetail(scene: THREE.Scene, eye: THREE.Vector3) {
  scooters?.updateView(eye.x, eye.z);
  for (const obj of scene.children) {
    if (!obj.userData.detail) continue;
    const geo = (obj as THREE.Mesh).geometry;
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    const distance = geo.boundingSphere!.distanceToPoint(eye);
    const far = distance > (geo.drawRange.count === Infinity ? 320 : 280);
    geo.setDrawRange(0, far ? geo.index!.count - obj.userData.detail : Infinity);
  }
}

export function propLayer() {
  return props;
}

/** 兩組網格接成一組(建築 + 屋頂附加物 + 街道傢俱:同材質畫成一個 draw call,碰撞體只用建築) */
function concatArrays(a: MeshArrays, b: MeshArrays): MeshArrays {
  if (!b.index.length) return a;
  if (!a.index.length) return b;
  const n = a.position.length / 3;
  const cat = <T extends Float32Array | Uint8Array | Uint32Array>(x: T, y: T): T => {
    const out = new (x.constructor as new (len: number) => T)(x.length + y.length);
    out.set(x);
    out.set(y, x.length);
    return out;
  };
  const index = cat(a.index, b.index);
  for (let i = a.index.length; i < index.length; i++) index[i] += n;
  return {
    position: cat(a.position, b.position),
    normal: cat(a.normal, b.normal),
    color: cat(a.color, b.color),
    index,
    ...(a.wall && b.wall && { wall: cat(a.wall, b.wall) }),
  };
}

/**
 * 地面圖層材質(綠地/人行道 → 路面/路口 → 標線/分隔島):
 * 關閉 depthWrite、保留 depthTest,並搭配嚴格的 renderOrder(1 → 2 → 3):
 * - 大樓、車輛、樹、高架橋與底層地形(renderOrder = 0, depthWrite = true)先寫入深度緩衝,遮擋關係 100% 正確;
 * - 各地面圖層之間不再互相爭搶深度緩衝,徹底消除任何坡度與距離下的破面、草地/人行道穿出路面與標線閃爍。
 */
export function addChunkMeshes(scene: THREE.Scene, m: ChunkMeshes, elevation?: ElevationSampler): THREE.Object3D[] {
  const lighting = streetGlow(scene);
  buildingMat ??= createBuildingMaterial(buildingLookFromSearch(globalThis.location?.search ?? ''));
  const out: THREE.Object3D[] = [];
  if (m.terrain?.index.length) {
    const terrain = new THREE.Mesh(toGeometry(m.terrain), lighting.ground);
    terrain.position.y = -0.2;
    terrain.renderOrder = 0;
    terrain.receiveShadow = true;
    out.push(terrain);
  }
  const addGroundLayer = (arr: MeshArrays | undefined, order: number) => {
    if (!arr?.index.length) return;
    const mesh = new THREE.Mesh(toGeometry(arr), order === 1 ? lighting.pavement : lighting.material);
    mesh.renderOrder = order;
    mesh.userData.roadLayer = order >= 2;
    mesh.receiveShadow = true;
    out.push(mesh);
  };
  if (m.land) addLand(scene, out, m.land, lighting.land);
  addGroundLayer(m.ground, 1);
  addGroundLayer(m.roadSurface, 2);
  addGroundLayer(m.roadMarks, 3);
  const buildings = m.buildingDrawIndex ? { ...m.buildings, index: m.buildingDrawIndex } : m.buildings;
  let solid = concatArrays(buildings, m.furniture);
  if (m.roadDeck?.index.length) solid = concatArrays(solid, m.roadDeck);
  if (m.roadBarrier?.index.length) solid = concatArrays(solid, m.roadBarrier);
  solid = concatArrays(solid, m.roofProps);
  if (solid.index.length) {
    const mesh = solidMesh(toGeometry(solid));
    mesh.userData.detail = m.roofProps.index.length;
    out.push(mesh);
  }
  if (out.length) scene.add(...out);
  if (m.streetLights) lighting.setLights(out, m.streetLights);
  if (m.shopfronts) lighting.setShops(out, m.visibleShops ?? m.shopfronts);
  addScooters(scene, out, m.scooters, elevation);
  addProps(scene, out, m.props, elevation);
  return out;
}

/** 建築(含屋頂附加物、街道傢俱)網格;userData.solid 讓第二段生成的傢俱找得到它 */
function solidMesh(geo: THREE.BufferGeometry) {
  const mesh = new THREE.Mesh(geo, buildingMat!);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.solid = true;
  return mesh;
}

function addScooters(scene: THREE.Scene, out: THREE.Object3D[], poses: Float32Array, elevation?: ElevationSampler) {
  if (!poses.length) return;
  const yAt = elevation ? (x: number, z: number) => elevation.sampleY(x, z) : undefined;
  scooters ??= new ScooterLayer(
    scene,
    toGeometry(scooterTemplate(hexToRgb(PALETTE.scooterDark), hexToRgb(PALETTE.signalLamps[0]))),
    buildingMat!,
    PALETTE.scooterBody.map((h) => new THREE.Color(h)),
    yAt,
  );
  // 空物件當這一格機車的代號:removeChunkMeshes 看到它就從共用的 InstancedMesh 拿掉
  const tag = new THREE.Object3D();
  tag.userData.scooters = true;
  scooters.set(tag, poses);
  scene.add(tag);
  out.push(tag);
}

/** Tripo 樣板物件(樹、路燈):和機車一樣用空物件當這一格的代號 */
function addProps(scene: THREE.Scene, out: THREE.Object3D[], poses: Float32Array, elevation?: ElevationSampler) {
  if (!poses.length) return;
  const yAt = elevation ? (x: number, z: number) => elevation.sampleY(x, z) : undefined;
  props ??= propsMode() === 'gen' ? PropLayer.fromGlbNodes(scene, import.meta.env.BASE_URL + PROP_MODELS.lowpolyTrees, LOWPOLY_TREE_NODES, yAt) : new PropLayer(scene, import.meta.env.BASE_URL, yAt);
  const tag = new THREE.Object3D();
  tag.userData.props = true;
  props.deferUpdates().set(tag, poses);
  scene.add(tag);
  out.push(tag);
}

/**
 * 兩段生成的第二段(src/world/streamer.ts 的 onFurniture):街道傢俱接到這一格建築網格的後面,
 * 換一個 geometry(draw call 不增加;只轉換新加的頂點);機車加進共用的 InstancedMesh。
 * objects = 第一段 addChunkMeshes 回傳的陣列(會被加入新物件,卸載時一起移除)。
 */
export function addChunkFurniture(scene: THREE.Scene, objects: THREE.Object3D[], f: FurnitureMeshes, elevation?: ElevationSampler) {
  buildingMat ??= createBuildingMaterial(buildingLookFromSearch(globalThis.location?.search ?? ''));
  if (f.furniture.index.length) {
    const add = toGeometry(f.furniture);
    const mesh = objects.find((o) => o.userData.solid) as THREE.Mesh | undefined;
    if (mesh) {
      const old = mesh.geometry;
      mesh.geometry = appendGeometry(old, add, mesh.userData.detail ?? 0);
      old.dispose();
      add.dispose();
    } else {
      const m = solidMesh(add);
      scene.add(m);
      objects.push(m);
    }
  }
  if (f.mrtOverhead?.index.length) {
    const m = solidMesh(toGeometry(f.mrtOverhead));
    m.userData.mrtOverhead = true;
    scene.add(m);
    objects.push(m);
  }
  if (f.nightOnly?.index.length) {
    const m = solidMesh(toGeometry(f.nightOnly));
    m.castShadow = false;
    m.userData.solid = false;
    m.visible = nightOn;
    nightMeshes.add(m);
    scene.add(m);
    objects.push(m);
  }
  streetGlow(scene).setLights(objects, f.streetLights);
  addScooters(scene, objects, f.scooters, elevation);
  addProps(scene, objects, f.props, elevation);
}

/** 兩個 geometry(屬性相同)接成一個;頂點色已在 toGeometry 轉成線性,不用再轉 */
function appendGeometry(a: THREE.BufferGeometry, b: THREE.BufferGeometry, detail: number): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(a.attributes)) {
    const x = a.getAttribute(name) as THREE.BufferAttribute, y = b.getAttribute(name) as THREE.BufferAttribute;
    const arr = new Float32Array(x.array.length + y.array.length);
    arr.set(x.array as Float32Array);
    arr.set(y.array as Float32Array, x.array.length);
    out.setAttribute(name, new THREE.BufferAttribute(arr, x.itemSize));
  }
  const ia = a.getIndex()!.array as Uint32Array, ib = b.getIndex()!.array as Uint32Array;
  const n = (a.getAttribute('position') as THREE.BufferAttribute).count;
  const idx = new Uint32Array(ia.length + ib.length);
  // 只移動索引，讓燈號頂點仍在最後，屋頂與店招可用 drawRange 省略。
  const split = ia.length - detail;
  idx.set(ia.subarray(0, split));
  idx.set(ia.subarray(split), split + ib.length);
  for (let i = 0; i < ib.length; i++) idx[split + i] = ib[i] + n;
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  return out;
}

export function removeChunkMeshes(scene: THREE.Scene, meshes: THREE.Object3D[]) {
  removeLand(scene, meshes);
  streetGlow(scene).setLights(meshes);
  streetGlow(scene).setShops(meshes);
  for (const m of meshes) {
    scene.remove(m);
    nightMeshes.delete(m);
    if (m.userData.scooters) scooters?.delete(m);
    if (m.userData.props) props?.delete(m);
    // 地標模型的 geometry 由快取共用,不在這裡釋放
    if ((m as THREE.Mesh).isMesh && !m.userData.shared) (m as THREE.Mesh).geometry.dispose();
  }
  // 清空陣列:還在載入中的地標模型看到空陣列,就不會再加進場景
  meshes.length = 0;
}

const landmarkCache = new Map<string, Promise<THREE.Object3D | null>>();

/** 載入地標 GLB(同一檔只載一次);檔案不存在或不是 GLB 時回傳 null,不在 console 報錯 */
function loadLandmarkModel(url: string): Promise<THREE.Object3D | null> {
  let p = landmarkCache.get(url);
  if (!p) {
    p = fetch(url)
      .then(async (r) => {
        // Vite 對不存在的檔案會回 index.html,所以也要檢查內容類型
        if (!r.ok || (r.headers.get('content-type') ?? '').includes('text/html')) return null;
        const gltf = await new GLTFLoader().parseAsync(await r.arrayBuffer(), '');
        gltf.scene.traverse((o) => {
          const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          const glow = m && LANTERN_GLOW[m.name];
          if (!glow) return;
          m.emissive.set(0xffd9a0);
          m.emissiveIntensity = nightOn ? glow : 0;
          glowMaterials.set(m, glow);
        });
        batchLandmark(gltf);
        gltf.scene.traverse((o) => {
          o.userData.shared = true;
          if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
        });
        return gltf.scene;
      })
      .catch((e) => {
        console.warn('地標模型載入失敗,改用外框量體', url, e);
        return null;
      });
    landmarkCache.set(url, p);
  }
  return p;
}

/**
 * 地標:先放外框擠出的量體;模型載入成功就換成模型(原點 = 外框形心)。
 * 回傳的陣列會在模型載入後被更新,卸載時整個傳給 removeChunkMeshes。
 */
export function addLandmark(scene: THREE.Scene, lm: { model: string; x: number; z: number }, solid: MeshArrays, baseY = 0): THREE.Object3D[] {
  buildingMat ??= createBuildingMaterial(buildingLookFromSearch(globalThis.location?.search ?? ''));
  const fallback = new THREE.Mesh(toGeometry(solid), buildingMat);
  fallback.castShadow = fallback.receiveShadow = true;
  scene.add(fallback);
  const objs: THREE.Object3D[] = [fallback];
  loadLandmarkModel(`${import.meta.env.BASE_URL}${lm.model}`).then((model) => {
    if (!model || !objs.length) return; // 載入失敗,或在載入前已被卸載
    const inst = model.clone(true);
    inst.position.set(lm.x, baseY, lm.z);
    scene.remove(fallback);
    fallback.geometry.dispose();
    scene.add(inst);
    objs.splice(0, objs.length, inst);
  });
  return objs;
}

/**
 * 玩家車輛外觀。先顯示方塊車,MINI 模型(tools/models/mini_f55.py 產生的 GLB)載入完成後替換。
 * 模型原點 = 物理車體中心,+X 車頭、+Z 右側,與 src/vehicle/vehicle.ts 一致。
 */
export class CarMesh {
  readonly group = new THREE.Group();
  private readonly exterior = new THREE.Group();
  readonly wheels: THREE.Object3D[] = [];
  private spinners: THREE.Object3D[] = [];
  private placeholder: THREE.Object3D[] = [];

  /** 大燈(0043):白天強度 0,夜裡打開;一直掛在場景裡,開關不會讓材質重新編譯 */
  readonly headlight = new THREE.SpotLight(HEADLIGHT.color, 0, HEADLIGHT.distance, HEADLIGHT.angle, HEADLIGHT.penumbra, HEADLIGHT.decay);

  constructor(private p: VehicleParams) {
    const [hx, hy, hz] = p.halfExtents;
    this.headlight.name = 'car-headlight';
    this.headlight.position.set(...HEADLIGHT.pos);
    this.headlight.target.position.set(HEADLIGHT.pos[0] + HEADLIGHT.aim, HEADLIGHT.pos[1] - HEADLIGHT.drop, 0);
    this.group.add(this.exterior, this.headlight, this.headlight.target);
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2),
      new THREE.MeshLambertMaterial({ color: '#2A2D33' }), // 黑車身(F55 60 週年,黑車身白車頂)
    );
    body.castShadow = true;
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(hx * 1.1, 0.55, hz * 1.8),
      new THREE.MeshLambertMaterial({ color: '#ECEBE6' }), // 白車頂
    );
    cabin.position.set(-0.2, hy + 0.27, 0);
    cabin.castShadow = true;
    // 車頭方向標記(淺色前燈條),M0 方便辨識前後
    const nose = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, hz * 1.6), new THREE.MeshLambertMaterial({ color: '#fff7d6' }));
    nose.position.set(hx + 0.02, 0.05, 0);
    this.exterior.add(body, cabin, nose);
    this.placeholder.push(body, cabin, nose);

    const wheelGeo = new THREE.CylinderGeometry(p.wheelRadius, p.wheelRadius, 0.26, 16).rotateX(Math.PI / 2);
    const wheelMat = new THREE.MeshLambertMaterial({ color: '#3a3a42' });
    const pos: [number, number][] = [
      [p.wheelBaseHalf, -p.trackHalf],
      [p.wheelBaseHalf, p.trackHalf],
      [-p.wheelBaseHalf, -p.trackHalf],
      [-p.wheelBaseHalf, p.trackHalf],
    ];
    for (const [x, z] of pos) {
      const pivot = new THREE.Object3D();
      pivot.position.set(x, p.wheelY, z);
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.castShadow = true;
      pivot.add(w);
      this.exterior.add(pivot);
      this.wheels.push(pivot);
      this.spinners.push(w);
    }
  }

  /** 換成程式生成的 MINI(decisions/0016 §12;src/render/mini-car.ts) */
  useModel(car: MiniCar) {
    for (const o of this.placeholder) this.exterior.remove(o);
    this.placeholder = [];
    this.exterior.add(car.body);
    this.spinners.forEach((old, i) => {
      const w = car.makeWheel();
      this.wheels[i].remove(old);
      this.wheels[i].add(w);
      this.spinners[i] = w;
    });
    if (this.headlight.intensity) this.setHeadlights(true);
  }

  /**
   * 載入 MINI 模型(車身 + 一個輪子,四輪共用);失敗時保留方塊車。
   * wheelUrl 給 null:輪子就是車身的一部分,不另外掛會轉的輪子(AI 模型切出來的輪子只有外側一層殼、轉起來會晃,0016 §15.6)。
   * wheelTrackHalf:模型輪子實際的半輪距(和物理 trackHalf 不同時,視覺輪子往內 / 外移,物理不動);
   * mirrorRight:右側輪子鏡射(AI 模型只切出一個左輪,右側要翻面輪框才朝外)
   */
  async loadModel(bodyUrl: string, wheelUrl: string | null, opts: { wheelTrackHalf?: number; mirrorRight?: boolean } = {}) {
    const loader = new GLTFLoader();
    const [bodyGltf, wheelGltf] = await Promise.all([loader.loadAsync(bodyUrl), wheelUrl ? loader.loadAsync(wheelUrl) : null]);
    const castShadow = (o: THREE.Object3D) =>
      o.traverse((c) => {
        if ((c as THREE.Mesh).isMesh) c.castShadow = true;
      });
    const body = bodyGltf.scene;
    castShadow(body);
    for (const o of this.placeholder) this.exterior.remove(o);
    this.placeholder = [];
    this.exterior.add(body);
    this.spinners.forEach((old, i) => {
      if (!wheelGltf) {
        // 空節點:sync 照樣設轉動角度,但沒有東西可看
        const empty = new THREE.Object3D();
        this.wheels[i].remove(old);
        this.wheels[i].add(empty);
        this.spinners[i] = empty;
        return;
      }
      const w = wheelGltf.scene.clone(true);
      castShadow(w);
      // 掛點在 ±trackHalf(z);z > 0 是右側(Blender -Y)
      const side = Math.sign(this.wheels[i].position.z) || 1;
      if (opts.wheelTrackHalf !== undefined) w.position.z = side * (opts.wheelTrackHalf - this.p.trackHalf);
      if (opts.mirrorRight && side > 0) w.scale.z = -1;
      this.wheels[i].remove(old);
      this.wheels[i].add(w);
      this.spinners[i] = w;
    });
    if (this.headlight.intensity) this.setHeadlights(true);
  }

  /** 第一人稱只藏車殼和輪子，光源與照射目標繼續跟隨車體姿態。 */
  setFirstPerson(on: boolean) {
    this.exterior.visible = !on;
  }

  /** 夜景開大燈(0043):聚光燈 + 車燈玻璃發光 */
  setHeadlights(on: boolean) {
    this.headlight.intensity = on ? HEADLIGHT.intensity : 0;
    this.group.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (m && typeof m.userData?.headLens === 'number') m.emissiveIntensity = on ? HEADLIGHT.lens : m.userData.headLens;
    });
  }

  sync(pos: { x: number; y: number; z: number }, rot: { x: number; y: number; z: number; w: number }, wheels: { suspension: number; steering: number; rotation: number }[]) {
    this.group.position.set(pos.x, pos.y, pos.z);
    this.group.quaternion.set(rot.x, rot.y, rot.z, rot.w);
    wheels.forEach((w, i) => {
      this.wheels[i].position.y = this.p.wheelY - w.suspension;
      this.wheels[i].rotation.y = w.steering;
      this.spinners[i].rotation.z = -w.rotation;
    });
  }
}
