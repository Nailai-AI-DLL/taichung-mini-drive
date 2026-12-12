import * as THREE from 'three';
import type { LOOK_LIGHT } from '../config/look';

// 以世界方向繪製天空。鏡頭抬頭或變焦時，地平線、太陽和月亮保持在同一方位。
// 使用一片遠平面三角形，關閉深度寫入，不參與陰影及地面幾何。
export function atmosphere(light: typeof LOOK_LIGHT) {
  const uniforms = {
    uZenith: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uSun: { value: new THREE.Vector3() },
    uNightSky: { value: false },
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
      float hash(vec2 p) {
        vec3 h = fract(p.xyx * vec3(.1031,.1030,.0973));
        h += dot(h, h.yzx + 33.33);
        return fract((h.x + h.y) * h.z);
      }
      void main() {
        vec3 ray = normalize(vRay);
        float elev = max(0.0, ray.y);
        float t = 1.0 - exp(-elev * (uNightSky ? 5.5 : 3.3));
        vec3 sky = mix(uHorizon, uZenith, t);
        float d = length(ray - uSun);
        float aa = max(fwidth(d), 0.0003);
        float radius = uNightSky ? 0.014 : 0.011;
        float disk = 1.0 - smoothstep(radius - aa, radius + aa, d);
        if (uNightSky) {
          // 立體投影在天頂連續，地平線附近的星光淡入都市霧氣。
          vec2 grid = 128.0 * ray.xz / (1.0 + elev);
          float h = hash(floor(grid));
          float star = 1.0 - smoothstep(0.015, 0.14, length(fract(grid) - 0.5));
          sky += vec3(0.50,0.66,0.81) * star * smoothstep(0.983,1.0,h) * smoothstep(0.08,0.55,elev);
          sky += vec3(0.52,0.66,0.98) * (disk * 1.6 + 0.13 * exp(-19.0*d));
        } else {
          sky += vec3(1.0,0.78,0.54) * (disk * 2.3 + 0.85 * exp(-16.0*d) + 0.15 * exp(-3.0*d));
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
