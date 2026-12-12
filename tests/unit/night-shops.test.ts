import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { KIND } from '../../src/config/buildings';
import { CODE_DISTRICT, GLOW_CODE, MeshBuilder, packBuildingCode } from '../../src/world/gen/mesh';
import { DISTRICT } from '../../src/world/gen/district';
import { shopBrightness, SHOP_BRIGHTNESS_GLSL } from '../../src/world/gen/night-shops';
import { addShopHeaders } from '../../src/world/gen/shop-signs';
import { createBuildingMaterial } from '../../src/render/building-material';
import { streetGlow } from '../../src/render/street-glow';
import { addChunkFurniture, addChunkMeshes, removeChunkMeshes } from '../../src/render/scene';
import { buildChunk, buildFurniture, type ChunkSrc } from '../../src/world/chunks';

function program(mat: THREE.MeshLambertMaterial) {
  const shader = {
    vertexShader: THREE.ShaderLib.lambert.vertexShader,
    fragmentShader: THREE.ShaderLib.lambert.fragmentShader,
    uniforms: {} as Record<string, THREE.IUniform>,
  };
  mat.onBeforeCompile(shader as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  return shader;
}

describe('夜間街屋', () => {
  it('每個店格結果穩定，逢甲商圈晚間開店率較高，兩區都保留歇業及不同強度的店家', () => {
    function census(district: number) {
      const samples = [];
      for (let seed = 1; seed <= 255; seed++) {
        const code = district * CODE_DISTRICT + packBuildingCode(KIND.House, true, seed);
        for (let j = 0; j < 5; j++) samples.push(shopBrightness(code, j));
      }
      expect(new Set(samples).size).toBeGreaterThan(5);
      expect(Math.min(...samples)).toBe(0);
      expect(Math.max(...samples)).toBeLessThanOrEqual(1);
      return samples.filter(Boolean).length / samples.length;
    }
    const regular = census(0);
    expect(regular).toBeCloseTo(0.60, 1);
    expect(census(DISTRICT.fengjia)).toBeCloseTo(0.82, 1);
    expect(census(0)).toBe(regular);
  });

  it('三間相鄰橫招沿用原圖集與發光代碼，亮度跟隨各自的店格，沒有額外幾何', () => {
    const m = new MeshBuilder({ wall: true });
    const code = packBuildingCode(KIND.House, true, 1);
    addShopHeaders(m, [{ code, id: 10, a: [0, 0], b: [15, 0], normal: [0, -1], depth: 1.75, baseY: 10, bays: 3 }], []);
    expect(m.idx.length).toBe(18);
    expect(m.vertexCount).toBe(12);
    for (let i = 0; i < 12; i++) {
      expect(m.wall![3 * i + 1]).toBe(GLOW_CODE);
      expect(m.col[3 * i]).toBe(Math.round(255 * shopBrightness(code, Math.floor(i / 4))));
    }
    expect(m.col[12]).toBe(0);
    expect(m.col[0]).toBeGreaterThan(0);
  });

  it('有夜間店面及住宅光影，沿用原交通號誌的自發光開關，細節依像素淡出', () => {
    for (const look of ['old', 'fps'] as const) {
      const fs = program(createBuildingMaterial(look)).fragmentShader;
      expect(fs).toContain(SHOP_BRIGHTNESS_GLSL);
      expect(fs).toContain('trade = shopBrightness(seed, bay, district)');
      expect(fs).toContain('uSignGlow * glow * uNight');
      expect(fs).toContain('mix(step(roomHash, activeShare), levelMean, blurW)');
      expect(fs).not.toContain('uTime');
    }
  });

  it('先載入店面、再補傢俱、跨格取樣、卸載皆共用原本照度圖，閉店門前不自行發光', () => {
    const c: ChunkSrc = {
      key: '0,0', cx: 0, cz: 0, rect: { minX: 0, minZ: 0, maxX: 250, maxZ: 250 },
      roads: [{ pts: [[0, 100], [250, 100]], width: 10, sidewalk: 2.5, curbs: [], highway: 'secondary' }],
      areas: [], waterways: [], landmarks: [],
      buildings: [{ id: 100, h: 12.8, t: KIND.House, s: true,
        rings: [[[30, 108], [42, 108], [42, 118], [30, 118]]], sharp: [true, true, true, true] }],
      street: { strips: [], medians: [], crosswalks: [], junctions: [] },
      furniture: { trees: [], treeKinds: [], signals: [], lights: [], scooters: [], signs: [], busStops: [] },
    };
    const scene = new THREE.Scene(), lighting = streetGlow(scene);
    const road = program(lighting.material), pavement = program(lighting.pavement);
    expect(pavement.uniforms.uStreetMask).toBe(road.uniforms.uStreetMask);
    expect(pavement.uniforms.uPavement.value).toBe(true);
    expect(road.uniforms.uPavement.value).toBe(false);
    const m = buildChunk(c, false);
    expect(m.shopfronts?.length).toBe(1);
    const f = m.shopfronts![0];
    f.code = packBuildingCode(KIND.House, true, 1); // 依序開、關、開
    const objects = addChunkMeshes(scene, m);
    lighting.update(0, 100);
    expect(road.uniforms.uStreetMask.value).toBeNull();
    lighting.setNight(true);
    function read(x: number) {
      lighting.update(x, 100);
      const tex = road.uniforms.uStreetMask.value as THREE.DataTexture;
      const center = road.uniforms.uStreetCenter.value as THREE.Vector2;
      expect(tex.image.data!.byteLength).toBe(256 * 1024);
      return [32, 36, 40].map(u => tex.image.data![(107 - center.y + 256) * 512 + u - center.x + 256]);
    }
    const first = read(31);
    expect(first[0]).toBeGreaterThan(0);
    expect(first[1]).toBe(0);
    expect(first[2]).toBeGreaterThan(0);
    addChunkFurniture(scene, objects, buildFurniture(c));
    expect(read(33)).toEqual(first);
    removeChunkMeshes(scene, objects);
    expect(read(33)).toEqual([0, 0, 0]);
    expect(scene.children).toHaveLength(0);
  });
});
