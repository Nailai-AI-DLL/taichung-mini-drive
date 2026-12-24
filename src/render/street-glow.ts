// 夜間路燈與店面照在柏油、標線、鋪面和路緣。局部單通道照度圖跨越道路分塊，
// 由既有材質依世界 XZ 取樣，不另畫光圈平面，不增加幾何、碰撞、陰影或逐燈的光源。
import * as THREE from 'three';
import { LIGHT_LENS_OFFSET } from '../config/furniture';
import { LAND_DETAIL } from './land-detail';
import { GROUND_CLASS, PAVING_DETAIL, PAVING_UNIFORMS, pavementGrain } from './paving-detail';
import { PALETTE } from '../config/palette';
import type { ShopFront } from '../world/gen/frontage';
import { shopBrightness } from '../world/gen/night-shops';
import type { ChunkSrc } from '../world/chunks';

type Lamps = ChunkSrc['furniture']['lights'];
type Owner = THREE.Object3D[];

const SIZE = 512; // 1 m / texel，R8 共 256 KiB
const SNAP = 64; // 世界整數公尺對齊，切換覆蓋範圍時相同地點仍取樣相同的光暈
const LONG = 11, ACROSS = 8.5; // 沿道路、沿懸臂的半徑
const PAD = SIZE / 2 + LONG + LIGHT_LENS_OFFSET;

/** 光斑沿道路或店面長軸伸展。重合時採較亮的一盞，避免過曝。 */
function stamp(data: Uint8Array, cx: number, cz: number, dx: number, dz: number, depth: number, width: number, peak: number) {
  const radius = Math.max(depth, width);
  cx -= 0.5;
  cz -= 0.5;
  const x0 = Math.max(0, Math.ceil(cx - radius)), x1 = Math.min(SIZE - 1, Math.floor(cx + radius));
  const z0 = Math.max(0, Math.ceil(cz - radius)), z1 = Math.min(SIZE - 1, Math.floor(cz + radius));
  for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
    const u = ((i - cx) * dx + (j - cz) * dz) / depth;
    const v = ((i - cx) * dz - (j - cz) * dx) / width;
    const gain = 1 - u * u - v * v;
    if (gain <= 0) continue;
    const k = j * SIZE + i;
    data[k] = Math.max(data[k], Math.round(peak * gain * gain));
  }
}

// 臨街開口最寬 28 m，外擴 6 m 涵蓋門口光暈，使用外框判斷以免斜向店面漏算。
function covers(f: ShopFront, x: number, z: number) {
  const pad = SIZE / 2 + 6;
  return Math.min(f.a[0], f.b[0]) < x + pad && Math.max(f.a[0], f.b[0]) > x - pad
    && Math.min(f.a[1], f.b[1]) < z + pad && Math.max(f.a[1], f.b[1]) > z - pad;
}

export class StreetGlow {
  readonly material = new THREE.MeshLambertMaterial({ vertexColors: true, depthWrite: false });
  readonly pavement = new THREE.MeshLambertMaterial({ vertexColors: true, depthWrite: false });
  readonly land = new THREE.MeshLambertMaterial({ vertexColors: true, depthWrite: false });
  /** 裸地。建築與路緣之間沒有鋪面時，燈光照得到地面，不會在柏油邊緣中斷（docs/decisions/0061）。
   * 視覺地形比物理面略低 20 cm，深度往後推，避免穿出路面與綠地。 */
  readonly ground = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 8 });
  private lamps = new Map<Owner, Lamps>();
  private fronts = new Map<Owner, ShopFront[]>();
  private dirty = true;
  private readonly night = { value: false };
  private readonly center = { value: new THREE.Vector2() };
  private readonly mask = { value: null as THREE.DataTexture | null };

  constructor() {
    this.prepare(this.material, false);
    this.prepare(this.pavement, true);
    this.prepare(this.land, true, true);
    this.prepare(this.ground, true, false, true);
    this.material.addEventListener('dispose', () => {
      this.pavement.dispose();
      this.land.dispose();
      this.ground.dispose();
      this.mask.value?.dispose();
      this.mask.value = null;
      this.lamps.clear();
      this.fronts.clear();
      this.dirty = true;
    });
  }

  private prepare(mat: THREE.MeshLambertMaterial, pavement: boolean, land = false, ground = false) {
    mat.onBeforeRender = (_renderer, _scene, camera) => {
      if (!this.night.value) return;
      const e = camera.matrixWorld.elements;
      this.update(e[12], e[14]);
    };
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uGrain = { value: pavementGrain() };
      shader.uniforms.uStreetNight = this.night;
      shader.uniforms.uPavement = { value: pavement };
      shader.uniforms.uCurbColor = { value: new THREE.Color(PALETTE.curb) };
      shader.uniforms.uStreetMask = this.mask;
      shader.uniforms.uStreetCenter = this.center;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vPaving;\nvarying vec2 vStreetXZ;' +
          (land ? '\nattribute vec3 aLand; varying vec3 vLand;' : ''))
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStreetXZ = (modelMatrix * vec4(transformed, 1.0)).xz;\n' +
          (ground ? 'vPaving=0.0;' : land ? 'vPaving=1.0; vLand=vec3(dot(aLand.xy,vStreetXZ),dot(vec2(-aLand.y,aLand.x),vStreetXZ),aLand.z);' : GROUND_CLASS));
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          ${PAVING_UNIFORMS}
          ${land ? 'varying vec3 vLand;' : ''}
          uniform bool uStreetNight, uPavement;
          uniform vec3 uCurbColor;
          uniform sampler2D uStreetMask;
          uniform vec2 uStreetCenter;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          if (uStreetNight) {
            vec2 delta = vStreetXZ - cameraPosition.xz;
            float d2 = dot(delta, delta);
            // 半徑 210 m 以外完全淡出。跨越 64 m 格線前仍留足邊界。
            // 同批次中的河川、湖泊與綠地不接收照度。色票和頂點皆已轉為線性 RGB。
            bool receive = ${ground} || !uPavement || vPaving > 0.5
                           || distance(diffuseColor.rgb, uCurbColor) < 0.001;
            if (receive && d2 < 44100.0) {
              vec2 uv = (vStreetXZ - uStreetCenter) / ${SIZE}.0 + 0.5;
              float weight = texture2D(uStreetMask, uv).r * (1.0 - smoothstep(25600.0, 44100.0, d2));
              // 保留柏油和白線的反射率差異。光暈同樣受色調映射與遠霧影響。
              totalEmissiveRadiance += weight * vec3(1.0, 0.72, 0.38) * (0.055 + diffuseColor.rgb * (uPavement ? 0.36 : 0.61));
            }
          }
          ${ground ? '' : land ? LAND_DETAIL : PAVING_DETAIL}`);
    };
    mat.customProgramCacheKey = () => ground ? 'ground-glow-v1' : land ? 'land-cover-v1' : 'street-glow-v5';
  }

  /** 每個真正的臨街騎樓都有與材質共享的店格。店面和道路照明分兩階段載入。 */
  setShops(owner: Owner, fronts?: ShopFront[]) {
    const old = this.fronts.get(owner);
    if (old === fronts) return;
    if (fronts?.length) this.fronts.set(owner, fronts);
    else this.fronts.delete(owner);
    if (this.dirty) return;
    const { x, y: z } = this.center.value;
    const nearby = (f: ShopFront) => covers(f, x, z);
    if (old?.some(nearby) || fronts?.some(nearby)) this.dirty = true;
  }

  setNight(on: boolean) {
    this.night.value = on;
  }

  /** 以場景物件陣列辨識同一次載入。卸載舊格只撤掉該格的路燈。 */
  setLights(owner: Owner, lights?: Lamps) {
    const old = this.lamps.get(owner);
    if (old === lights) return;
    if (lights?.length) this.lamps.set(owner, lights);
    else this.lamps.delete(owner);
    if (this.dirty) return;
    const { x, y: z } = this.center.value;
    const nearby = (l: Lamps[number]) => Math.abs(l.p[0] - x) < PAD && Math.abs(l.p[1] - z) < PAD;
    if (old?.some(nearby) || lights?.some(nearby)) this.dirty = true;
  }

  /** 首次夜間繪製、相機跨格或近處燈位變化才更新；同一幀載入多格只上傳一次。 */
  update(cameraX: number, cameraZ: number) {
    if (!this.night.value) return;
    const x = Math.round(cameraX / SNAP) * SNAP, z = Math.round(cameraZ / SNAP) * SNAP;
    if (!this.dirty && this.center.value.x === x && this.center.value.y === z) return;
    const sx = x - this.center.value.x, sz = z - this.center.value.y;
    this.center.value.set(x, z);
    const tex = this.mask.value ??= new THREE.DataTexture(new Uint8Array(SIZE * SIZE), SIZE, SIZE, THREE.RedFormat);
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    const data = tex.image.data as Uint8Array;
    // 單軸平移時舊像素仍對齊同一世界座標。光源有變或對角跨格時完整重畫。
    const reuse = !this.dirty && Math.abs(sx) + Math.abs(sz) === SNAP;
    if (reuse && sz) {
      data.copyWithin(Math.max(0, -sz) * SIZE, Math.max(0, sz) * SIZE);
      data.fill(0, sz > 0 ? (SIZE - sz) * SIZE : 0, sz > 0 ? data.length : -sz * SIZE);
    } else if (reuse) {
      for (let row = 0; row < data.length; row += SIZE) {
        data.copyWithin(row + Math.max(0, -sx), row + Math.max(0, sx), row + SIZE + Math.min(0, sx));
        data.fill(0, row + (sx > 0 ? SIZE - sx : 0), row + (sx > 0 ? SIZE : -sx));
      }
    } else data.fill(0);
    // 跨界光斑可整個重畫，重疊區用最大亮度合併。
    const edge = SIZE / 2 - SNAP;
    const needed = (dx: number, dz: number, pad: number) =>
      !reuse || (sx ? Math.sign(sx) * dx : Math.sign(sz) * dz) >= edge - pad;

    for (const lights of this.lamps.values()) for (const l of lights) {
      const dx = l.p[0] - x, dz = l.p[1] - z;
      if (!needed(dx, dz, PAD - SIZE / 2) || Math.abs(dx) >= PAD || Math.abs(dz) >= PAD) continue;
      const nx = Math.cos(l.a), nz = Math.sin(l.a);
      if (l.stall) {
        // 棚燈照在攤前路面。相鄰攤位的光斑重疊，連成一條光帶。
        stamp(data, dx + SIZE / 2 + nx * 1.1, dz + SIZE / 2 + nz * 1.1, nx, nz, 4.2, 3.2, 215);
        continue;
      }
      stamp(data, dx + SIZE / 2 + nx * LIGHT_LENS_OFFSET, dz + SIZE / 2 + nz * LIGHT_LENS_OFFSET,
        nx, nz, ACROSS, LONG, 255);
    }
    for (const list of this.fronts.values()) for (const f of list) {
      if (!covers(f, x, z)) continue;
      if (!needed(f.a[0] - x, f.a[1] - z, 6) && !needed(f.b[0] - x, f.b[1] - z, 6)) continue;
      const dx = f.b[0] - f.a[0], dz = f.b[1] - f.a[1];
      const width = Math.min(4, Math.hypot(dx, dz) * 0.82 / f.bays);
      for (let i = 0; i < f.bays; i++) {
        const power = shopBrightness(f.code, i);
        if (!power) continue;
        const t = (i + 0.5) / f.bays;
        const px = f.a[0] + t * dx - x + SIZE / 2 + f.normal[0] * 0.85;
        const pz = f.a[1] + t * dz - z + SIZE / 2 + f.normal[1] * 0.85;
        stamp(data, px, pz, f.normal[0], f.normal[1], 3.9, width, 190 * power);
      }
    }
    tex.needsUpdate = true;
    this.dirty = false;
  }
}

const layers = new WeakMap<THREE.Scene, StreetGlow>();
export function streetGlow(scene: THREE.Scene) {
  let layer = layers.get(scene);
  if (!layer) {
    layer = new StreetGlow();
    layers.set(scene, layer);
  }
  return layer;
}
