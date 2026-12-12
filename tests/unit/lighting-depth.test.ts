import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HEADLIGHT, LOOK_LIGHT, LOOK_LIGHT_OLD, LOOK_NIGHT, NIGHT } from '../../src/config/look';
import { PALETTE } from '../../src/config/palette';
import { createScene, followSun, setLook, setNight } from '../../src/render/scene';
import { setCloudsNight } from '../../src/render/clouds';
import { setShadowQuality } from '../../src/render/quality';
import { createMountains } from '../../src/render/mountains';

// 水平 Lambert 面的線性反射與 NeutralToneMapping 低亮度區段，排除車燈、路燈、霧和後製。
// 單獨驗證未受局部照明的路線，避免用整張畫面的平均亮度取代車道對比。
function roadLevel(look: typeof LOOK_LIGHT, color: string) {
  const dot = new THREE.Vector3(...look.sunOffset).normalize().y;
  const rgb = new THREE.Color(look.hemiSky)
    .multiplyScalar(look.hemiIntensity)
    .add(new THREE.Color(look.sunColor).multiplyScalar(dot * look.sunIntensity))
    .multiply(new THREE.Color(color))
    .multiplyScalar(1 / Math.PI);
  const min = Math.min(rgb.r, rgb.g, rgb.b);
  rgb.addScalar(-(min < 0.08 ? min - 6.25 * min * min : 0.04));
  expect(Math.max(rgb.r, rgb.g, rgb.b)).toBeLessThan(0.76);
  rgb.convertLinearToSRGB();
  return 255 * (rgb.r * 0.2126 + rgb.g * 0.7152 + rgb.b * 0.0722);
}

describe('日夜光照與遠景層次', () => {
  it('暗處柏油及標線對比提升，保留路燈與車燈的亮度空間', () => {
    const old = {
      ...LOOK_NIGHT,
      sunOffset: LOOK_LIGHT.sunOffset,
      sunColor: '#a9bde6',
      hemiSky: '#3a4f86',
      hemiIntensity: 1.02,
    };
    const [road, yellow, white] = [PALETTE.road, PALETTE.markYellow, PALETTE.markWhite].map((c) =>
      roadLevel(LOOK_NIGHT, c),
    );
    const previous = roadLevel(old, PALETTE.road);
    expect(road - previous).toBeGreaterThan(6);
    expect(road).toBeLessThan(30);
    for (const [line, paint] of [
      [white, PALETTE.markWhite],
      [yellow, PALETTE.markYellow],
    ] as const) {
      expect(line - road).toBeGreaterThan(roadLevel(old, paint) - previous + 10);
      expect(line).toBeLessThan(115);
    }
    expect(HEADLIGHT.intensity).toBe(300);
  });

  it('三種畫質切換時天體、方向光、霧和投影同步，無新增光源或材質', () => {
    const w = createScene([-500, -500, 500, 500]);
    const lights = w.scene.children.filter((o) => o instanceof THREE.Light);
    const { mesh } = w.sky;
    const { material } = mesh;
    const fog = w.scene.fog as THREE.Fog;
    const mountains = createMountains({ azStep: 90, bands: [{ minDist: 3000, maxDist: 9000, angle: [1, 2, 3, 4] }] });
    const distant = [...w.clouds.children, ...mountains.children].map(
      (m) => (m as THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>).material,
    );
    expect(lights).toHaveLength(2);
    const check = (look: typeof LOOK_LIGHT, night: boolean) => {
      const toSun = w.sun.position.clone().sub(w.sun.target.position).normalize();
      expect(toSun.distanceTo(material.uniforms.uSun.value)).toBeLessThan(1e-8);
      expect(material.uniforms.uNightSky.value).toBe(night);
      expect(material.uniforms.uHorizon.value).toEqual(fog.color);
      expect(w.scene.fog).toBe(fog);
      expect(fog.near).toBe(look.fogNear);
      expect(fog.far).toBe(look.fogFar);
      expect(w.sun.shadow.autoUpdate).toBe(!night);
      expect(w.sky.mesh.material).toBe(material);
      expect(w.scene.children.filter((o) => o instanceof THREE.Light)).toEqual(lights);
      expect(mesh.geometry.getAttribute('position').count).toBe(3);
    };
    try {
      followSun(w.sun, -3681, 540, 120);
      for (const q of ['low', 'balanced', 'high'] as const) {
        setShadowQuality(w.sun, q);
        setNight(w, true);
        setCloudsNight(w.clouds, NIGHT.clouds);
        setCloudsNight(mountains, NIGHT.mountains);
        check(LOOK_NIGHT, true);
        expect(distant.every((m) => m.color.r < 0.4 && m.emissiveIntensity < 0.06)).toBe(true);
        const altitude = (Math.asin(material.uniforms.uSun.value.y) * 180) / Math.PI;
        expect(altitude).toBeGreaterThan(10);
        expect(altitude).toBeLessThan(18);
        setLook(w, false);
        check(LOOK_NIGHT, true);
        setNight(w, false);
        check(LOOK_LIGHT_OLD, false);
        setLook(w, true);
        setCloudsNight(w.clouds, 1);
        setCloudsNight(mountains, 1);
        expect(distant.every((m) => m.color.r === 1 && m.emissiveIntensity === m.userData.dayEmissive)).toBe(true);
        check(LOOK_LIGHT, false);
      }
    } finally {
      setLook(w, true);
      setNight(w, false);
    }
  });
});
