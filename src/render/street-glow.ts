// 夜間路燈只照在柏油和道路標線。局部單通道照度圖跨越道路分塊，
// 由既有材質依世界 XZ 取樣，不另畫光圈平面，不增加幾何、碰撞、陰影或逐燈的光源。
import * as THREE from 'three';
import { LIGHT_LENS_OFFSET } from '../config/furniture';
import type { ChunkSrc } from '../world/chunks';

type Lamps = ChunkSrc['furniture']['lights'];
type Owner = THREE.Object3D[];

const SIZE = 512; // 1 m / texel，R8 共 256 KiB
const SNAP = 64; // 世界整數公尺對齊，切換覆蓋範圍時相同地點仍取樣相同的光暈
const LONG = 11, ACROSS = 7.5; // 沿道路、沿懸臂的半徑
const PAD = SIZE / 2 + LONG + LIGHT_LENS_OFFSET;

/** 以路燈發光面下方為中心。光照向道路縱向伸展，重合的光斑採較亮的一盞，避免過曝。 */
function stamp(data: Uint8Array, x: number, z: number, angle: number) {
  const dx = Math.cos(angle), dz = Math.sin(angle);
  const cx = x + dx * LIGHT_LENS_OFFSET - 0.5, cz = z + dz * LIGHT_LENS_OFFSET - 0.5;
  const x0 = Math.max(0, Math.ceil(cx - LONG)), x1 = Math.min(SIZE - 1, Math.floor(cx + LONG));
  const z0 = Math.max(0, Math.ceil(cz - LONG)), z1 = Math.min(SIZE - 1, Math.floor(cz + LONG));
  for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
    const u = ((i - cx) * dx + (j - cz) * dz) / ACROSS;
    const v = ((i - cx) * dz - (j - cz) * dx) / LONG;
    const gain = 1 - u * u - v * v;
    if (gain <= 0) continue;
    const k = j * SIZE + i;
    data[k] = Math.max(data[k], Math.round(255 * gain * gain));
  }
}

export class StreetGlow {
  readonly material = new THREE.MeshLambertMaterial({ vertexColors: true, depthWrite: false });
  private lamps = new Map<Owner, Lamps>();
  private dirty = true;
  private readonly night = { value: false };
  private readonly center = { value: new THREE.Vector2() };
  private readonly mask = { value: null as THREE.DataTexture | null };

  constructor() {
    const mat = this.material;
    mat.onBeforeRender = (_renderer, _scene, camera) => {
      if (!this.night.value) return;
      const e = camera.matrixWorld.elements;
      this.update(e[12], e[14]);
    };
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uStreetNight = this.night;
      shader.uniforms.uStreetMask = this.mask;
      shader.uniforms.uStreetCenter = this.center;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vStreetXZ;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStreetXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec2 vStreetXZ;
          uniform bool uStreetNight;
          uniform sampler2D uStreetMask;
          uniform vec2 uStreetCenter;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          if (uStreetNight) {
            vec2 delta = vStreetXZ - cameraPosition.xz;
            float d2 = dot(delta, delta);
            // 半徑 210 m 以外完全淡出。跨越 64 m 格線前仍留足邊界。
            if (d2 < 44100.0) {
              vec2 uv = (vStreetXZ - uStreetCenter) / ${SIZE}.0 + 0.5;
              float weight = texture2D(uStreetMask, uv).r * (1.0 - smoothstep(25600.0, 44100.0, d2));
              // 保留柏油和白線的反射率差異。光暈同樣受色調映射與遠霧影響。
              totalEmissiveRadiance += weight * vec3(1.0, 0.72, 0.38) * (0.055 + diffuseColor.rgb * 0.61);
            }
          }`);
    };
    mat.customProgramCacheKey = () => 'street-glow-v1';
    mat.addEventListener('dispose', () => {
      this.mask.value?.dispose();
      this.mask.value = null;
      this.lamps.clear();
      this.dirty = true;
    });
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
    this.center.value.set(x, z);
    const tex = this.mask.value ??= new THREE.DataTexture(new Uint8Array(SIZE * SIZE), SIZE, SIZE, THREE.RedFormat);
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    const data = tex.image.data as Uint8Array;
    data.fill(0);
    for (const lights of this.lamps.values()) for (const l of lights) {
      const dx = l.p[0] - x, dz = l.p[1] - z;
      if (Math.abs(dx) < PAD && Math.abs(dz) < PAD) stamp(data, dx + SIZE / 2, dz + SIZE / 2, l.a);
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
