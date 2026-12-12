import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it, vi } from 'vitest';
import { batchLandmark } from '../../src/render/landmark-batch';
import { createPlaceSign, PLACE_SIGN, signBoardGeometry } from '../../src/render/place-signs';

function part(color: string, x: number, roughness = 0.75) {
  const geometry = new THREE.BoxGeometry(1, 2, 3).translate(x, 0, 0);
  geometry.clearGroups();
  return new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness }));
}

describe('地標載入時合併同材質圖元', () => {
  it('保留索引、位置、法線、線性底色和父節點變換，粗糙度不同的玻璃另畫', () => {
    const scene = new THREE.Group(), building = new THREE.Group();
    scene.add(building);
    building.position.set(3, 8, -7);
    building.rotation.y = 0.5;
    const a = part('#A03E2E', -2), b = part('#ECDAD5', 2), glass = part('#365159', 1, 0.35);
    building.add(a, b, glass);
    const left = a.geometry, right = b.geometry;
    const colors = [a.material.color.clone(), b.material.color.clone()];
    batchLandmark({ scene, animations: [] });
    expect(building.children).toEqual([a, glass]);
    expect(building.position.toArray()).toEqual([3, 8, -7]);
    expect(building.rotation.y).toBe(0.5);
    expect(glass.material.roughness).toBe(0.35);
    expect(a.material.color.getHex()).toBe(0xffffff);
    expect(a.material.vertexColors).toBe(true);
    expect(left.hasAttribute('color')).toBe(false);
    const v = left.getAttribute('position').count;
    expect(Array.from(a.geometry.index!.array)).toEqual([
      ...left.index!.array, ...Array.from(right.index!.array, (i) => i + v),
    ]);
    for (const name of ['position', 'normal']) {
      expect(Array.from(a.geometry.getAttribute(name).array)).toEqual([
        ...left.getAttribute(name).array, ...right.getAttribute(name).array,
      ]);
    }
    const rgb = a.geometry.getAttribute('color');
    for (let i = 0; i < rgb.count; i++) {
      const expected = colors[i < v ? 0 : 1];
      expect([rgb.getX(i), rgb.getY(i), rgb.getZ(i)]).toEqual(expected.toArray().map(Math.fround));
    }
    const cached = a.geometry;
    batchLandmark({ scene, animations: [] });
    expect(a.geometry).toBe(cached);
    expect((scene.clone(true).children[0].children[0] as THREE.Mesh).geometry).toBe(cached);
  });

  it('不跨地標分組，不合併動畫、貼圖、透明、有變換或原本有頂點色的網格', () => {
    const scene = new THREE.Group();
    const untouched = [part('#445566', 1), part('#998877', 2)];
    scene.add(...untouched);
    batchLandmark({ scene, animations: [new THREE.AnimationClip()] });
    expect(scene.children).toHaveLength(2);
    const [a, b] = untouched;
    const sub = new THREE.Group();
    scene.add(sub);
    sub.add(b);
    const extra = [1, 2, 3, 4, 5].map((x) => part('#f9f9f9', x));
    extra[0].material.map = new THREE.Texture();
    extra[1].material.transparent = true;
    extra[2].rotation.y = Math.PI;
    extra[3].material.vertexColors = true;
    extra[4].material.side = THREE.DoubleSide;
    scene.add(...extra);
    batchLandmark({ scene, animations: [] });
    expect(scene.children).toEqual([a, sub, ...extra]);
    expect(sub.children).toEqual([b]);
  });

  it.each(['city-hall', 'second-market', 'maple-garden', 'top-city'])('%s 真實 GLB 保留全部三角形與包圍盒', async (id) => {
    const bytes = readFileSync(join(__dirname, '../../public/models/landmarks', id + '.glb'));
    const gltf = await new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    const stats = () => {
      let count = 0, triangles = 0;
      gltf.scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        count++;
        triangles += o.geometry.index!.count / 3;
      });
      return { count, triangles, box: new THREE.Box3().setFromObject(gltf.scene, true) };
    };
    const before = stats();
    batchLandmark(gltf);
    const after = stats();
    expect(after.count).toBeLessThan(before.count);
    expect(after.triangles).toBe(before.triangles);
    expect(after.box.equals(before.box)).toBe(true);
  });
});

describe('地名招牌', () => {
  it('板框與正反面共用一次繪製，保留六面索引順序、邊框亮度與文字 UV', () => {
    const board = signBoardGeometry(8, 3), old = new THREE.BoxGeometry(8, 3, PLACE_SIGN.thick);
    expect(board.groups).toHaveLength(0);
    expect(board.index!.array).toEqual(old.index!.array);
    for (const attr of ['position', 'normal']) expect(board.getAttribute(attr).array).toEqual(old.getAttribute(attr).array);
    const { uv, color } = board.attributes;
    for (let i = 0; i < board.index!.count; i++) {
      const j = board.index!.getX(i), side = i < 24;
      const original = old.getAttribute('uv');
      expect([uv.getX(j), uv.getY(j)]).toEqual(side ? [0, 0] : [original.getX(j), original.getY(j)]);
      expect([color.getX(j), color.getY(j), color.getZ(j)]).toEqual(Array(3).fill(side ? Math.fround(0.6) : 1));
    }
  });

  it('屋頂雙腳共用網格，路邊桿件仍會投影', () => {
    vi.stubGlobal('document', { createElement: () => ({
      getContext: () => ({ fillRect() {}, strokeRect() {}, fillText() {} }),
    }) });
    try {
      const spec = { name: '臺中', color: '#4477aa', x: 20, z: -35, facing: 0, baseY: 2.5 };
      const roof = createPlaceSign({ ...spec, roofY: 40 });
      expect(roof.children).toHaveLength(2);
      expect(Array.isArray((roof.children[0] as THREE.Mesh).material)).toBe(false);
      const legs = roof.children[1] as THREE.Mesh;
      expect(legs.geometry.index!.count).toBe(72);
      expect(legs.position.y).toBeCloseTo(40 + PLACE_SIGN.roofGap / 2);
      expect(roof.position.toArray()).toEqual([20, 2.5, -35]);
      expect(createPlaceSign(spec).children[1].castShadow).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
