// 遠景山脈(decisions/0019,Cooper 2026-11-12:「山脈的話有可能依照實際位置呈現嗎?」)。
// 資料:public/map/<區域>/skyline.json(tools/map-build/skyline.py 從內政部 20 m DTM 算出:站在地圖中心,
// 每 0.5° 方位上近 3–12 km、中 12–30 km、遠 30 km 以上三個距離帶裡,山頂的最大仰角)。
// 畫法:三圈直立的環,跟著鏡頭水平移動(像天空一樣永遠在遠方),高度 = 半徑 × tan(仰角 × 放大倍數)。
// 低多邊形:每 1° 一段、中間加一排抖動的頂點,平面著色出稜面;不受霧影響,顏色自己往天空色混(空氣透視)。
import * as THREE from 'three';
import { LOOK_LIGHT, LOOK_MOUNTAINS } from '../config/look';
import { fetchJson } from '../map/fetch-retry';
import { mapAssetUrl, type MapUrlOptions } from '../map/load';

export interface Skyline {
  azStep: number;
  bands: { minDist: number; maxDist: number; angle: (number | null)[] }[];
}

/** 每 binsPer 個 0.5° 合成一段(取最大),沒資料的方位當成地平線下 */
export function bandProfile(angle: (number | null)[], binsPer: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < angle.length; i += binsPer) {
    let m = -Infinity;
    for (let j = 0; j < binsPer; j++) {
      const a = angle[(i + j) % angle.length];
      if (a !== null && a !== undefined && a > m) m = a;
    }
    out.push(Number.isFinite(m) ? m : -1);
  }
  return out;
}

export function createMountains(sky: Skyline): THREE.Group {
  const group = new THREE.Group();
  group.name = 'mountains';
  const horizon = new THREE.Color(LOOK_LIGHT.skyHorizon);
  const binsPer = Math.max(1, Math.round(1 / sky.azStep));
  // 由遠到近畫(遠的先畫,近的蓋在前面;深度也會處理,這只是保險)
  for (let b = sky.bands.length - 1; b >= 0; b--) {
    const prof = bandProfile(sky.bands[b].angle, binsPer);
    const R = LOOK_MOUNTAINS.radius[b] ?? 1400;
    const rawBase = new THREE.Color(LOOK_MOUNTAINS.color[b] ?? '#b3c9de');
    // 柔化近景山體飽和度，避免大肚山等低平稜線在霧帶上顯得像深綠浮條
    const base = b === 0 ? rawBase.clone().lerp(horizon, 0.28) : rawBase;
    const foot = base.clone().lerp(horizon, Math.max(0.55, LOOK_MOUNTAINS.haze[b] ?? 0.6));
    const n = prof.length;
    const step = (2 * Math.PI) / n;
    // 座標相對眼睛，整體微降 0.7° 讓山腳沉入遠景地表霧層而非浮在白霧之上；底緣延至 -5°
    const yDrop = R * Math.tan(THREE.MathUtils.degToRad(0.7));
    const yBottom = -R * Math.tan(THREE.MathUtils.degToRad(5.0));
    const h = (a: number) => R * Math.tan(THREE.MathUtils.degToRad(Math.max(-1, a) * LOOK_MOUNTAINS.exaggerate)) - yDrop;
    let seed = 7919 * (b + 1);
    const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32);
    const pos: number[] = [];
    const col: number[] = [];
    // 方位角 az(北 = 0、東 = 90)→ 世界 (x 東, z 南):(sin az, −cos az)
    const at = (i: number, r: number, y: number) => {
      const az = i * step;
      return [Math.sin(az) * r, y, -Math.cos(az) * r];
    };
    const tops = prof.map(h);
    // 中間一排:在山頂與地平線(y = 0)之間,約 40–65% 高;低平地平線（tops < 3%）收斂前後徑向抖動，消除垂直條紋鋸齒
    const mids = tops.map((t) => {
      const f = 0.4 + rnd() * 0.25;
      const ridgeFade = Math.min(1, Math.max(0, t / (R * 0.03)));
      return { y: Math.max(0, t) * f, f, r: R - ridgeFade * (15 + rnd() * 25) };
    });
    const push = (v: number[], c: THREE.Color, _f: number) => {
      pos.push(v[0], v[1], v[2]);
      col.push(c.r, c.g, c.b);
    };
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (tops[i] <= -yDrop * 0.4 && tops[j] <= -yDrop * 0.4) continue; // 兩端皆低於遠景地平線下:不用畫
      const T0 = at(i, R, tops[i]);
      const T1 = at(j, R, tops[j]);
      const M0 = at(i, mids[i].r, mids[i].y);
      const M1 = at(j, mids[j].r, mids[j].y);
      const B0 = at(i, R, yBottom);
      const B1 = at(j, R, yBottom);
      // 面朝內(朝鏡頭):環的內側
      const f0 = mids[i].f, f1 = mids[j].f;
      push(T0, base, 1); push(M0, base, f0); push(T1, base, 1);
      push(T1, base, 1); push(M0, base, f0); push(M1, base, f1);
      push(M0, foot, f0); push(B0, horizon, 0); push(M1, foot, f1);
      push(M1, foot, f1); push(B0, horizon, 0); push(B1, horizon, 0);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.computeVertexNormals();
    const horizonUniform = { value: horizon.clone() };
    // 山體在 0° 以上保持實體輪廓，僅於地平線下方 [-2.4°, +0.45°..+1.05°] 柔霧融合，避免低山下半部被白霧漂白而呈現懸浮薄條
    const mistBot = -Math.tan(THREE.MathUtils.degToRad(2.4));
    const mistTop = Math.tan(THREE.MathUtils.degToRad(0.45 + 0.3 * b));
    const mat = new THREE.MeshLambertMaterial({
      vertexColors: true, flatShading: true, fog: false, side: THREE.DoubleSide,
      // 遠景要亮、偏天空色,不要被太陽照出很深的陰影面
      emissive: base.clone().lerp(horizon, 0.5), emissiveIntensity: 0.45 + 0.12 * b,
    });
    mat.userData.dayEmissive = mat.emissiveIntensity; // 夜景(0042 驗收):setCloudsNight 依這個值縮放
    mat.userData.horizonColor = horizonUniform;
    mat.customProgramCacheKey = () => `mountain-mist-${b}`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uHorizonColor = horizonUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vMtElev;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>\nvMtElev = position.y / ${R.toFixed(1)};`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uHorizonColor;\nvarying float vMtElev;')
        .replace(
          '#include <opaque_fragment>',
          `#include <opaque_fragment>\nfloat mistT = 1.0 - smoothstep(${mistBot.toFixed(5)}, ${mistTop.toFixed(5)}, vMtElev);\ngl_FragColor.rgb = mix(gl_FragColor.rgb, uHorizonColor, mistT);`,
        );
    };
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = `mountains-${b}`;
    mesh.frustumCulled = false;
    mesh.renderOrder = -10 + b;
    group.add(mesh);
  }
  return group;
}

/** 遠景地平線霧色圓環底盤（-24°..+4.5°），把地表載入邊界／遠霧、山腳底座與上層藍天自然融合，杜絕藍天漏縫 */
export function createHorizonSkirt(horizonHex = LOOK_LIGHT.skyHorizon): THREE.Mesh {
  const R = 1440;
  const segs = 72;
  const rings: readonly [number, number][] = [
    [-24, 1.0],
    [-2.2, 1.0],
    [-0.5, 0.80],
    [0.8, 0.42],
    [2.4, 0.12],
    [4.5, 0.0],
  ];
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (const [deg, alpha] of rings) {
    const y = R * Math.tan(THREE.MathUtils.degToRad(deg));
    for (let s = 0; s <= segs; s++) {
      const az = (s / segs) * Math.PI * 2;
      pos.push(Math.sin(az) * R, y, -Math.cos(az) * R);
      col.push(1, 1, 1, alpha);
    }
  }
  const stride = segs + 1;
  for (let r = 0; r + 1 < rings.length; r++) {
    for (let s = 0; s < segs; s++) {
      const a = r * stride + s;
      const b = a + 1;
      const c = (r + 1) * stride + s;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  geo.setIndex(idx);
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(horizonHex),
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'horizon-skirt';
  mesh.frustumCulled = false;
  mesh.renderOrder = -12;
  return mesh;
}

/** 同步更新遠景山脈底座霧色與地平線底盤色彩（日照切換／夜景切換用） */
export function setMountainsHorizon(
  mountains: THREE.Object3D | null,
  skirt: THREE.Object3D | null,
  horizonHex: string,
) {
  if (mountains) {
    for (const child of mountains.children) {
      const mat = (child as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined;
      const u = mat?.userData?.horizonColor as { value: THREE.Color } | undefined;
      if (u) u.value.set(horizonHex);
    }
  }
  if (skirt) {
    const mat = (skirt as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
    mat?.color.set(horizonHex);
  }
}

/**
 * 每幀:整圈跟著鏡頭(含高度),像天空一樣永遠在遠方,仰角照實。
 */
export function followMountains(m: THREE.Object3D, camera: THREE.Camera) {
  m.position.copy(camera.position);
}

export async function loadSkyline(area: string, opts?: MapUrlOptions): Promise<Skyline | null> {
  try {
    const sky = await fetchJson<Skyline>(fetch, mapAssetUrl(area, 'skyline.json', opts), { timeoutMs: 6000, retries: 0 });
    if (!Number.isFinite(sky.azStep) || sky.azStep <= 0 || !Array.isArray(sky.bands) ||
        !sky.bands.every(b => Array.isArray(b.angle) && b.angle.length > 2 && b.angle.every(a => a === null || Number.isFinite(a)))) return null;
    return sky;
  } catch {
    return null;
  }
}
