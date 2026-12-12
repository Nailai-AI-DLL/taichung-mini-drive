import * as THREE from 'three';
import { LOOK_LIGHT_OLD, type LOOK_LIGHT } from '../config/look';

// 以世界方向繪製天空。鏡頭抬頭或變焦時，地平線、太陽和月亮保持在同一方位。
// 使用一片遠平面三角形，關閉深度寫入，不參與陰影及地面幾何。
export function atmosphere(light: typeof LOOK_LIGHT) {
  const uniforms = {
    uZenith: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uSun: { value: new THREE.Vector3() },
    uNightSky: { value: false },
    uScatter: { value: 1 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vRay;
      void main() {
        vec2 f = vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
        vec2 shift = projectionMatrix[2].xy;
        vRay = vec3((position.xy + shift) / f, -1.0) * mat3(viewMatrix);
        gl_Position = vec4(position.xy, 1.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vRay;
      uniform vec3 uZenith, uHorizon, uSun;
      uniform bool uNightSky;
      uniform float uScatter;
      float hash(vec2 p) {
        vec3 h = fract(p.xyx * vec3(.1031,.1030,.0973));
        h += dot(h, h.yzx + 33.33);
        return fract((h.x + h.y) * h.z);
      }
      void main() {
        vec3 ray = normalize(vRay);
        float elev = max(0.0, ray.y);
        float t = 1.0 - exp(-elev * (uNightSky ? 7.0 : 3.3 + 1.5 * uScatter));
        vec3 sky = mix(uHorizon, uZenith, t);
        // 低空的薄霧依日月方位帶色，地平線端收至場景霧色，天頂無方位接縫。
        float facing = 0.5 + 0.5 * dot(ray.xz, uSun.xz);
        float air = uScatter * t * (1.0 - t);
        float d = length(ray - uSun);
        float aa = max(fwidth(d), 0.0003);
        float radius = uNightSky ? 0.015 : 0.011;
        float disk = 1.0 - smoothstep(radius - aa, radius + aa, d);
        float above = smoothstep(0.0, 0.085, elev);
        if (uNightSky) {
          sky += air * mix(vec3(0.07,0.018,0.04), vec3(0.01,0.035,0.09), facing);
          // 星點固定在世界方位，每格位置打散。以像素足跡擴散，低解析度轉彎時不易閃爍。
          vec2 grid = 128.0 * ray.xz / (1.0 + elev);
          float h = hash(floor(grid));
          vec2 center = 0.30 + 0.40 * fract(h * vec2(113.54,237.11));
          vec2 dp = fwidth(grid);
          float size = clamp(0.055 + 0.7 * max(dp.x,dp.y), 0.105, 0.29);
          float star = 1.0 - smoothstep(0.0, size, length(fract(grid) - center));
          star *= min(1.0, 0.018 / (size * size)) * smoothstep(0.981,1.0,h) * smoothstep(0.10,0.50,elev);
          sky += vec3(0.50,0.66,0.81) * star;
          // 極少數月面像素才求陰影邊界，保留暗部輪廓與微弱月暈。
          if (disk > 0.0) {
            vec3 east = normalize(vec3(uSun.z, 0.0, -uSun.x));
            float limb = length(ray - uSun + radius * (east + 0.55 * cross(east, uSun)));
            disk *= 0.055 + 1.5 * smoothstep(radius - aa, radius + aa, limb);
          }
          sky += vec3(0.72,0.83,1.0) * above * (disk + 0.16 * exp(-16.0*d));
        } else {
          sky += air * mix(vec3(-0.14,0.15,0.20), vec3(0.78,0.29,0.01), facing * facing);
          sky += vec3(1.0,0.78,0.54) * above * (disk * 2.3 + 0.85 * exp(-16.0*d) + 0.15 * exp(-3.0*d));
        }
        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  material.allowOverride = false;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-1,-1,0, 3,-1,0, -1,3,0], 3));
  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;
  mesh.name = 'Taichung sky';
  function update(L: typeof LOOK_LIGHT, night: boolean) {
    uniforms.uZenith.value.set(L.skyTop);
    uniforms.uHorizon.value.set(L.skyHorizon);
    uniforms.uSun.value.set(...L.sunOffset).normalize();
    uniforms.uNightSky.value = night;
    uniforms.uScatter.value = L === LOOK_LIGHT_OLD ? 0 : 1;
  }
  update(light, false);
  return { mesh, update };
}

const up = new THREE.Vector3(0, 1, 0);
const normal = new THREE.Vector3(), right = new THREE.Vector3(), vertical = new THREE.Vector3();

/** 在光源的正交投影平面對齊陰影像素，沿光軸的高度仍連續跟隨地形。 */
export function stabilizeShadow(sun: THREE.DirectionalLight, offset: [number, number, number], x: number, y: number, z: number) {
  const shadow = sun.shadow, camera = shadow.camera;
  const p = sun.target.position.set(x, y, z);
  normal.set(...offset).normalize();
  right.crossVectors(up, normal).normalize();
  vertical.crossVectors(normal, right);
  const w = (camera.right - camera.left) / shadow.mapSize.x;
  const h = (camera.top - camera.bottom) / shadow.mapSize.y;
  const u = p.dot(right), v = p.dot(vertical);
  p.addScaledVector(right, Math.round(u / w) * w - u);
  p.addScaledVector(vertical, Math.round(v / h) * h - v);
  sun.position.set(...offset).add(p);
}
