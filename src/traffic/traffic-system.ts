// AI 車流系統協調器:整合 Traffic 邏輯、Rapier 運動學剛體同步(含 3D 高程 y)與 TrafficLayer 渲染。
import type * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { TRAFFIC, TRAFFIC_TARGETS, type TrafficDensity } from '../config/traffic';
import type { TrafficSignals } from './signals';
import type { RoadWay } from '../map/types';
import type { PhysicsWorld } from '../physics/world';
import { TrafficLayer } from '../render/traffic';
import { Traffic, type TrafficCar, type TrafficPlayer } from './traffic';
import { TRAFFIC_PARTS, trafficPose } from './traffic-pose';

/** 將 AI 車輛列表同步為 Rapier 運動學剛體(不依賴 Three.js,可在 Node 測試) */
export class TrafficPhysicsSync {
  readonly bodies = new Map<number, RAPIER_NS.RigidBody>();

  constructor(private readonly pw: PhysicsWorld) {}

  sync(cars: readonly TrafficCar[], removedIds: readonly number[]) {
    const { R, world } = this.pw;
    for (const id of removedIds) {
      const b = this.bodies.get(id);
      if (b) world.removeRigidBody(b);
      this.bodies.delete(id);
    }
    for (const c of cars) {
      const { rotation, center } = trafficPose(c);
      const b = this.bodies.get(c.id);
      if (!b) {
        const body = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased()
          .setTranslation(center.x, center.y, center.z).setRotation(rotation));
        const attach = ({ size: [l, h, w], x, y }: typeof TRAFFIC_PARTS[keyof typeof TRAFFIC_PARTS]) =>
          world.createCollider(R.ColliderDesc.cuboid(l / 2, h / 2, w / 2).setTranslation(x, y, 0)
            .setFriction(0.4).setRestitution(0.2), body);
        if (c.kind === 'bus') attach(TRAFFIC_PARTS.bus);
        else {
          attach(TRAFFIC_PARTS.body);
          attach(TRAFFIC_PARTS.cabin);
          if (c.color === TRAFFIC.taxiColor) attach(TRAFFIC_PARTS.sign);
        }
        this.bodies.set(c.id, body);
      } else {
        b.setNextKinematicTranslation(center);
        b.setNextKinematicRotation(rotation);
      }
    }
  }
}

export class TrafficSystem {
  readonly traffic: Traffic;
  readonly physics: TrafficPhysicsSync;
  readonly layer: TrafficLayer;
  private _enabled: boolean;

  constructor(
    roads: RoadWay[],
    scene: THREE.Scene,
    pw: PhysicsWorld,
    enabled = true,
    terrainY?: (x: number, z: number) => number,
    signals?: TrafficSignals,
  ) {
    this._enabled = enabled;
    this.traffic = new Traffic(roads, Math.random, { ...TRAFFIC }, terrainY, signals);
    this.physics = new TrafficPhysicsSync(pw);
    this.layer = new TrafficLayer(scene, Math.max(...Object.values(TRAFFIC_TARGETS)));
  }

  setDensity(value: TrafficDensity) {
    this.traffic.cfg.count = TRAFFIC_TARGETS[value];
  }

  get enabled(): boolean {
    return this._enabled;
  }

  /** 開關街道車流;關閉時立即清空所有車輛、物理剛體與渲染實例 */
  setEnabled(on: boolean) {
    if (this._enabled === on) return;
    this._enabled = on;
    if (!on) this.clearCars();
  }

  private clearCars() {
    const gone = this.traffic.clear();
    this.physics.sync(this.traffic.cars, gone);
    this.layer.sync(this.traffic.cars);
  }

  /** 遊戲回標題時一併重設。單車扶正及 R 回道路不改變其他用路人的時相。 */
  reset() {
    this.clearCars();
    this.traffic.signals?.reset();
  }

  get cars(): readonly TrafficCar[] {
    return this.traffic.cars;
  }

  /** 固定物理時間步更新車流與剛體 */
  stepPhysics(dt: number, playerPos: TrafficPlayer) {
    if (!this._enabled) {
      this.traffic.signals?.step(dt);
      return;
    }
    const gone = this.traffic.update(dt, playerPos);
    // 降低密度只回收生成區的遠車。近車先保留，避免行駛中消失或直接移除接觸剛體。
    const { cars, cfg } = this.traffic;
    if (cars.length > cfg.count) {
      const distance = (c: TrafficCar) => Math.hypot(c.x - playerPos.x, c.z - playerPos.z);
      const far = cars.filter(c => distance(c) >= cfg.spawnMin).sort((a, b) => distance(b) - distance(a));
      for (const car of far.slice(0, cars.length - cfg.count)) {
        cars.splice(cars.indexOf(car), 1);
        gone.push(car.id);
      }
    }
    this.physics.sync(this.traffic.cars, gone);
  }

  /** 渲染幀同步 InstancedMesh 矩陣 */
  syncRender() {
    this.traffic.signals?.step(0);
    this.layer.sync(this.traffic.cars);
  }

  /** 切換夜景車頭燈與尾燈 */
  setNight(on: boolean) {
    this.layer.setNight(on);
  }
}
