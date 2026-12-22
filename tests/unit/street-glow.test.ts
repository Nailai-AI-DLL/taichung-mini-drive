import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { LIGHT_LENS_OFFSET } from '../../src/config/furniture';
import { addChunkFurniture, addChunkMeshes, removeChunkMeshes } from '../../src/render/scene';
import { StreetGlow, streetGlow } from '../../src/render/street-glow';
import { buildChunk, buildFurniture, type ChunkSrc } from '../../src/world/chunks';

function uniforms(layer: StreetGlow) {
  const shader = {
    vertexShader: THREE.ShaderLib.lambert.vertexShader,
    fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
    uniforms: {} as Record<string, THREE.IUniform>,
  };
  layer.material.onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  expect(shader.vertexShader).toContain('vStreetXZ =');
  expect(shader.fragmentShader).toContain('texture2D(uStreetMask, uv)');
  const u = shader.uniforms;
  return {
    get texture() { return u.uStreetMask.value as THREE.DataTexture; },
    get night() { return u.uStreetNight.value as boolean; },
    at(x: number, z: number) {
      const { width, height, data } = this.texture.image;
      const center = u.uStreetCenter.value as THREE.Vector2;
      return data![Math.floor(x - center.x + width / 2) + width * Math.floor(z - center.y + height / 2)];
    },
  };
}

describe('夜間路燈光暈', () => {
  it('白天不配置照度圖，夜間同一範圍內移動和遠處分塊變更不重傳', () => {
    const layer = new StreetGlow(), u = uniforms(layer);
    const owner: THREE.Object3D[] = [];
    layer.setLights(owner, [{ p: [1, 0], a: 0 }]);
    layer.update(0, 0);
    expect(u.texture).toBeNull();
    layer.setNight(true);
    layer.update(0, 0);
    const tex = u.texture, revision = tex.version;
    expect(tex.format).toBe(THREE.RedFormat);
    expect(tex.image.data!.byteLength).toBe(256 * 1024);
    expect(u.night).toBe(true);
    layer.setLights([], [{ p: [2050, 80], a: 1 }]);
    layer.update(18, -15);
    expect(tex.version).toBe(revision);
    layer.setNight(false);
    layer.setLights(owner);
    layer.update(-1000, -1000);
    expect(u.night).toBe(false);
    expect(tex.version).toBe(revision);
    layer.setNight(true);
    layer.update(18, -15);
    expect(u.at(3, 0)).toBe(0);
    const release = vi.fn();
    tex.addEventListener('dispose', release);
    layer.material.dispose();
    expect(release).toHaveBeenCalledOnce();
  });

  it('攤位棚燈照在攤前，範圍比路燈小，相鄰兩攤連成光帶，移除後消失', () => {
    const layer = new StreetGlow(), u = uniforms(layer), owner: THREE.Object3D[] = [];
    layer.setNight(true);
    layer.setLights(owner, [{ p: [0, 0], a: 0, stall: true }, { p: [0, 2.3], a: 0, stall: true }]);
    layer.update(0, 0);
    expect(u.at(1, 1)).toBeGreaterThan(150);
    expect(u.at(3, 1)).toBeGreaterThan(40);
    expect(u.at(7, 1)).toBe(0);
    layer.setLights(owner);
    layer.update(0, 0);
    expect(u.at(1, 1)).toBe(0);
  });

  it('中心在燈頭下方，橢圓沿道路延展。相機跨格、疊燈和換區後皆不漂移', () => {
    const layer = new StreetGlow(), u = uniforms(layer);
    const x = -29.5, z = 21.5;
    const east = { p: [x - LIGHT_LENS_OFFSET, z] as [number, number], a: 0 };
    const a: THREE.Object3D[] = [], b: THREE.Object3D[] = [];
    layer.setNight(true);
    layer.setLights(a, [east]);
    layer.update(-31, 0);
    expect(u.at(x, z)).toBe(255);
    expect(u.at(x + 5, z)).toBeLessThan(u.at(x, z + 5));
    expect(u.at(x + 8, z)).toBeGreaterThan(0);
    expect(u.at(x + 9, z)).toBe(0);
    expect(u.at(x, z + 11)).toBe(0);
    const v = u.at(x + 3, z - 4);
    layer.setLights(b, [east]);
    layer.update(-33, 0);
    expect(u.at(x + 3, z - 4)).toBe(v);
    layer.setLights(a);
    layer.update(-33, 0);
    expect(u.at(x + 3, z - 4)).toBe(v);
    layer.update(3000, -3000);
    expect(u.texture.image.data!.some(Boolean)).toBe(false);
    layer.setLights(b, [{ p: [x, z - LIGHT_LENS_OFFSET], a: Math.PI / 2 }]);
    layer.update(-33, 0);
    expect(u.at(x + 5, z)).toBeGreaterThan(u.at(x, z + 5));
  });

  it('只套用於路面和標線。分兩幀建置、跨格照明、卸載與整格載入不遺漏也不留下殘光', () => {
    const c: ChunkSrc = {
      key: '0,0', cx: 0, cz: 0, rect: { minX: 0, minZ: 0, maxX: 250, maxZ: 250 },
      roads: [
        { pts: [[249, 0], [249, 250]], width: 10, sidewalk: 3.5, curbs: [], highway: 'secondary' },
        { pts: [[0, 126], [250, 126]], width: 10, sidewalk: 0, curbs: [], highway: 'primary', elev: [8, 8], lanes: 2 },
      ],
      areas: [], waterways: [], buildings: [], landmarks: [],
      street: { strips: [{ line: [[249, 0], [249, 250]], m: [{ c: 0, d: 0, w: 15, o: 0 }] }], medians: [], crosswalks: [], junctions: [] },
      furniture: { trees: [], treeKinds: [], signals: [], lights: [{ p: [243, 126], a: 0 }], scooters: [], signs: [], busStops: [] },
    };
    const scene = new THREE.Scene(), layer = streetGlow(scene), u = uniforms(layer);
    layer.setNight(true);
    const m = buildChunk(c, false);
    expect(m.roadDeck!.index.length).toBeGreaterThan(0);
    const objects = addChunkMeshes(scene, m);
    expect(objects.filter(o => (o as THREE.Mesh).material === layer.material).map(o => o.renderOrder)).toEqual([2, 3]);
    layer.update(250, 126);
    expect(u.at(250, 126)).toBe(0);
    addChunkFurniture(scene, objects, buildFurniture(c));
    layer.update(250, 126);
    const gain = u.at(250, 126);
    expect(gain).toBeGreaterThan(0);
    expect(scene.children.some(o => o instanceof THREE.Light)).toBe(false);
    removeChunkMeshes(scene, objects);
    layer.update(250, 126);
    expect(u.at(250, 126)).toBe(0);
    const complete = addChunkMeshes(scene, buildChunk(c));
    layer.update(250, 126);
    expect(u.at(250, 126)).toBe(gain);
    removeChunkMeshes(scene, complete);
    expect(scene.children.length).toBe(0);
  });
});

it('夜間四向捲動、對角跨格及移除光源與重繪逐像素相同', () => {
  const lamps = Array.from({length: 520}, (_, i) => ({
    p: [(i * 17 % 757) - 355, (i * 53 % 751) - 352] as [number, number], a: i * 0.7,
  }));
  const owner: THREE.Object3D[] = [];
  const layer = new StreetGlow();
  layer.setNight(true);
  layer.setLights(owner, lamps);
  const cached = uniforms(layer);
  for (const [x, z] of [[0,0], [64,0], [64,64], [0,64], [0,0], [-64,-64], [256,0], [192,0]]) {
    const fresh = new StreetGlow();
    fresh.setNight(true);
    const ref = uniforms(fresh);
    if (x === 192) layer.setLights(owner);
    else fresh.setLights([], lamps);
    layer.update(x, z);
    fresh.update(x, z);
    const pixels = cached.texture.image.data!;
    expect(pixels.findIndex((v, i) => v !== ref.texture.image.data![i]), JSON.stringify([x,z])).toBe(-1);
  }
});
