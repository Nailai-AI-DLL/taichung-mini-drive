import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { ChaseCamera } from '../../src/camera/chase-camera';
import { HEADLIGHT } from '../../src/config/look';
import { TREE_REF_HEIGHT } from '../../src/config/furniture';
import { LOWPOLY_TREE_NODES } from '../../src/config/props';
import { PropLayer } from '../../src/render/props';
import { CarMesh } from '../../src/render/scene';
import { SceneDepthPass } from '../../src/render/post';
import { DEFAULT_QUALITY, QUALITY_PRESETS, renderDpr, setNightShadow, setShadowQuality } from '../../src/render/quality';
import { DEFAULT_PARAMS } from '../../src/vehicle/params';

afterEach(() => vi.restoreAllMocks());

describe('畫質切換', () => {
  it('預設平衡只省略 GTAO，高畫質保留原效果，低畫質降低 3D 解析度並關泛光', () => {
    expect(DEFAULT_QUALITY).toBe('balanced');
    expect(QUALITY_PRESETS.high.fx).toEqual({ gtao: true, bloom: true });
    expect(QUALITY_PRESETS.balanced.fx).toEqual({ gtao: false, bloom: true });
    expect(QUALITY_PRESETS.low.fx).toEqual({ gtao: false, bloom: false });
    expect(renderDpr('high', 3)).toBe(2);
    expect(renderDpr('balanced', 1.5)).toBe(1.5);
    expect(renderDpr('low', 2)).toBe(1);
  });

  it('不需深度貼圖時只畫一次場景，再開啟時仍會複製到後製鏈', () => {
    const pass = new SceneDepthPass(new THREE.Scene(), new THREE.PerspectiveCamera());
    const render = vi.fn(), setRenderTarget = vi.fn();
    const renderer = { setRenderTarget, clear: vi.fn(), render } as unknown as THREE.WebGLRenderer;
    const read = new THREE.WebGLRenderTarget(), write = new THREE.WebGLRenderTarget();
    pass.needsDepthTexture = false;
    pass.render(renderer, write, read);
    expect(render).toHaveBeenCalledTimes(1);
    expect(setRenderTarget.mock.calls[0][0]).toBe(read);
    pass.needsDepthTexture = true;
    pass.render(renderer, write, read);
    expect(render).toHaveBeenCalledTimes(3);
    expect(setRenderTarget.mock.calls[1][0]).toBe(pass.target);
    expect(setRenderTarget.mock.calls[2][0]).toBe(read);
  });

  it('夜景開局先初始化一次，避免逐幀重繪，換尺寸才釋放舊貼圖，日間恢復更新', () => {
    const sun = new THREE.DirectionalLight();
    sun.castShadow = true;
    const shadow = sun.shadow;
    setShadowQuality(sun, 'balanced');
    setNightShadow(sun, true);
    expect(shadow.needsUpdate).toBe(true);
    const map = new THREE.WebGLRenderTarget();
    const dispose = vi.spyOn(map, 'dispose');
    shadow.map = map;
    shadow.needsUpdate = false;
    setShadowQuality(sun, 'high');
    expect(shadow.map).toBe(map);
    expect(shadow.mapSize.x).toBe(2048);
    setNightShadow(sun, true);
    expect(shadow.needsUpdate || shadow.autoUpdate).toBe(false);
    expect(shadow.intensity).toBe(0);
    setShadowQuality(sun, 'low');
    expect(dispose).toHaveBeenCalledOnce();
    expect(shadow.map).toBeNull();
    expect(shadow.mapSize.x).toBe(1024);
    expect(shadow.needsUpdate).toBe(true);
    expect(shadow.autoUpdate).toBe(false);
    setNightShadow(sun, false);
    expect(sun.castShadow).toBe(true);
    expect(shadow.autoUpdate).toBe(true);
    expect(shadow.intensity).toBe(1);
  });
});

describe('第一人稱車燈', () => {
  it.each([false, true])('夜景 %s 的四個視角，燈與照射點永遠跟車，只有第一人稱隱藏車殼及輪子', (night) => {
    const cam = new ChaseCamera(1);
    const car = new CarMesh(DEFAULT_PARAMS);
    car.setHeadlights(night);
    car.sync(new THREE.Vector3(7, 5, 3), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2), []);
    for (const mode of [0, 1, 2, 3]) {
      cam.setMode(mode);
      car.setFirstPerson(cam.isFirstPerson);
      const objects: THREE.Object3D[] = [];
      car.group.traverseVisible((o) => objects.push(o));
      expect(objects.filter((o) => o instanceof THREE.SpotLight && o.intensity > 0)).toHaveLength(night ? 1 : 0);
      expect(objects.includes(car.headlight.target)).toBe(true);
      expect(objects.some((o) => o instanceof THREE.Mesh)).toBe(mode !== 2);
      const lamp = car.headlight.getWorldPosition(new THREE.Vector3());
      const target = car.headlight.target.getWorldPosition(new THREE.Vector3());
      expect(lamp.z - target.z).toBeCloseTo(HEADLIGHT.aim);
      expect(lamp.y - target.y).toBeCloseTo(HEADLIGHT.drop);
    }
  });

  it('第一人稱途中模型抵達時車身與輪子仍隱藏，切回外觀時燈罩已亮起', () => {
    const car = new CarMesh(DEFAULT_PARAMS);
    car.setHeadlights(true);
    car.setFirstPerson(true);
    const material = new THREE.MeshStandardMaterial();
    material.userData.headLens = 0.35;
    const body = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(), material));
    car.useModel({ body, makeWheel: () => new THREE.Mesh() });
    const visible = () => {
      let n = 0;
      car.group.traverseVisible((o) => { if (o instanceof THREE.Mesh) n++; });
      return n;
    };
    expect(visible()).toBe(0);
    car.setFirstPerson(false);
    expect(visible()).toBe(5);
    expect(material.emissiveIntensity).toBe(HEADLIGHT.lens);
    car.setHeadlights(false);
    expect(material.emissiveIntensity).toBe(0.35);
  });
});

function gltfNode(name: string) {
  const geometry = new THREE.BoxGeometry();
  geometry.setAttribute('color', geometry.getAttribute('position').clone());
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
  mesh.name = name;
  return { scene: new THREE.Group().add(mesh) } as GLTF;
}

describe('樹與路燈模型替身', () => {
  it('404 仍顯示六種樹，位置、地形高度及縮放正確，卸載同步消失', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockRejectedValue(new Error('404'));
    const scene = new THREE.Scene(), key = {};
    const props = PropLayer.fromGlbNodes(scene, 'trees.glb', LOWPOLY_TREE_NODES, (x, z) => x + z);
    props.set(key, new Float32Array(LOWPOLY_TREE_NODES.flatMap((_, k) => [k, k, 7, 0, 0.5])));
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    expect(props.counts()).toEqual([1, 1, 1, 1, 1, 1]);
    scene.children.forEach((object, k) => {
      const mesh = object as THREE.InstancedMesh;
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(0, matrix);
      expect(new THREE.Vector3().setFromMatrixPosition(matrix).toArray()).toEqual([k, k + 7, 7]);
      expect(mesh.geometry.boundingBox!.max.y * matrix.elements[5]).toBeCloseTo(TREE_REF_HEIGHT * 0.5);
    });
    props.delete(key);
    expect(props.counts()).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('缺節點時其餘正常替換，不重複畫，並釋放舊簡模', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockResolvedValue(gltfNode('tree'));
    const scene = new THREE.Scene();
    const layer = PropLayer.fromGlbNodes(scene, 'trees.glb', ['tree', 'missing']);
    layer.set({}, new Float32Array([0, 1, 2, 0, 1, 1, 3, 4, 0, 1]));
    const [tree, missing] = scene.children as THREE.InstancedMesh[];
    const disposed = vi.spyOn(tree.geometry, 'dispose');
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    expect(disposed).toHaveBeenCalledOnce();
    expect(scene.children.includes(missing)).toBe(true);
    expect(scene.children.includes(tree)).toBe(false);
    expect(scene.children).toHaveLength(2);
    expect(layer.counts()).toEqual([1, 1]);
  });

  it('已卸載的格子不會因慢載完成而重現', async () => {
    let finish!: (value: GLTF) => void;
    vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const scene = new THREE.Scene(), key = {};
    const layer = PropLayer.fromGlbNodes(scene, 'trees.glb', ['tree']);
    layer.set(key, new Float32Array([0, 3, 4, 0, 1]));
    expect(layer.counts()).toEqual([1]);
    layer.delete(key);
    finish(gltfNode('tree'));
    await vi.waitFor(() => expect(scene.children).toHaveLength(0));
    expect(layer.counts()).toEqual([0]);
  });

  it('Tripo 模式路燈載入失敗仍有替身，樹可獨立替換', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockResolvedValueOnce(gltfNode('tree')).mockRejectedValueOnce(new Error('404'));
    const scene = new THREE.Scene();
    const layer = new PropLayer(scene, '/');
    layer.set({}, new Float32Array([0, 1, 2, 0, 1, 1, 3, 4, 0, 1]));
    const [tree, light] = scene.children;
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    expect(scene.children.includes(light)).toBe(true);
    expect(scene.children.includes(tree)).toBe(false);
    expect(layer.counts()).toEqual([1, 1]);
  });
});

it('限制大螢幕 3D 像素，保留小螢幕原始 DPR 上限', () => {
  expect(renderDpr('low',2,3840,2160)).toBe(0.5);
  expect(renderDpr('balanced',2,1920,1080)).toBeCloseTo(4/3);
  expect(renderDpr('high',2,1920,1080)).toBe(2);
  expect(renderDpr('balanced',3,390,844)).toBe(2);
});

import { chooseQuality } from '../../src/ui/preferences';

it('只有未指定畫質的低資源裝置預設流暢', () => {
  expect(chooseQuality(null,2,8)).toBe('low');
  expect(chooseQuality(null,8,2)).toBe('low');
  expect(chooseQuality('high',2,2)).toBe('high');
  expect(chooseQuality('balanced',2,2)).toBe('balanced');
  expect(chooseQuality(null)).toBe('balanced');
});
