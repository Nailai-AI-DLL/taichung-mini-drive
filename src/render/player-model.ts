import * as THREE from 'three';
import type { CarMesh } from './scene';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createMiniCar } from './mini-car';
import { toonifyCar } from './car-style';
export const bodyUrl = `${import.meta.env.BASE_URL}models/mini_ai3_body.glb`;

export function loadPlayerCar(params: URLSearchParams, car: CarMesh, renderer: THREE.WebGLRenderer, onLoaded: () => void) {
  if (params.get('car') === 'gen') {
    car.useModel(createMiniCar(renderer));
    onLoaded();
    return;
  }
  car
    .loadModel(bodyUrl, null)
    .then(() => {
      onLoaded();
      if (params.get('carstyle') !== 'pbr') {
        toonifyCar(car.group);
      } else {
        // 只有寫實材質需要反射環境。預設卡通材質和下載失敗均不建立離屏紋理。
        const pmrem = new THREE.PMREMGenerator(renderer);
        const room = new RoomEnvironment();
        const target = (() => {
          try {
            return pmrem.fromScene(room, 0.04);
          } finally {
            pmrem.dispose();
            room.dispose();
          }
        })();
        let used = false;
        car.group.traverse((o) => {
          const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
          if (m?.isMeshStandardMaterial && !m.envMap) {
            m.envMap = target.texture;
            used = true;
            m.needsUpdate = true;
          }
        });
        if (!used) target.dispose();
      }
    })
    .catch((e) => console.warn('MINI 模型載入失敗,改用方塊車', e));
}
