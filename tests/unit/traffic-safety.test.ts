import R from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { beforeAll, expect, it } from 'vitest';
import { TRAFFIC } from '../../src/config/traffic';
import { ImpactDetector } from '../../src/game/pickup';
import type { RoadWay } from '../../src/map/types';
import { createPhysicsWorld, FIXED_DT } from '../../src/physics/world';
import { TrafficLayer } from '../../src/render/traffic';
import { carSize, mulberry32, Traffic, type TrafficCar } from '../../src/traffic/traffic';
import { TrafficPhysicsSync } from '../../src/traffic/traffic-system';
import { NO_INPUT, Vehicle } from '../../src/vehicle/vehicle';

beforeAll(async () => { await R.init(); });

const speeds = [30, 40, 45, 50, 60, 80, 100];
const kinds = ['car', 'bus'] as const;
function setup(kmh: number, kind: TrafficCar['kind'], grade = 0) {
  const road: RoadWay = {
    osmId: 1, name: '測試道路', nameEn: '', points: [-300, 0, 300, 0], width: 3.3,
    highway: 'primary', spd: kmh, oneway: true,
  };
  const traffic = new Traffic([road], mulberry32(3), { ...TRAFFIC, count: 0 }, (x) => grade * x);
  const car: TrafficCar = {
    x: -60, y: -60 * grade, z: 0, s: 240, speed: kmh / 3.6, id: 1, way: 0, dir: 1, from: 0,
    lane: 0, heading: 0, pitch: Math.atan(grade), cruise: kmh / 3.6, pace: 1, stuck: 0, color: 0, kind,
  };
  traffic.cars.push(car);
  return { traffic, car };
}

it.each(kinds)('玩家前方靜止或煞停，%s 在 30–100 km/h 追車矩陣中都保有車身間隔', (kind) => {
  for (const kmh of speeds) for (const mode of ['position', 'stopped', 'braking']) {
    const { traffic, car } = setup(kmh, kind);
    const pw = createPhysicsWorld(R);
    const sync = new TrafficPhysicsSync(pw), impact = new ImpactDetector();
    const player = new Vehicle(pw, 0, 0, 90);
    let hits = 0, min = Infinity, maxTravel = 0;
    for (let i = 0; i < 600; i++) {
      // 煞停後改拉手煞，持續踩倒車鍵會讓玩家主動倒車。
      const input = mode !== 'braking' ? NO_INPUT : {
        ...NO_INPUT, throttle: i < 120 ? 1 : 0, brake: i >= 120 && player.speed() > 0.65 ? 1 : 0,
        handbrake: i >= 120 && player.speed() <= 0.65,
      };
      player.update(input, FIXED_DT);
      const { x, y, z } = player.position();
      const gone = traffic.update(FIXED_DT, mode === 'position' ? { x, y, z } : {
        x, y, z, velocity: player.body.linvel(), heading: player.heading(), halfExtents: player.params.halfExtents,
      });
      sync.sync(traffic.cars, gone);
      pw.world.step();
      const v = player.body.linvel();
      if (impact.step(v.x, v.z)) hits++;
      min = Math.min(min, player.position().x - car.x - carSize(kind).len / 2 - player.params.halfExtents[0]);
      maxTravel = Math.max(maxTravel, Math.abs(player.position().x));
    }
    const label = mode + ' at ' + kmh;
    expect(hits, label).toBe(0);
    expect(traffic.cars, label).toContain(car);
    expect(min, label).toBeGreaterThan(1.75);
    expect(min, label).toBeLessThan(2.4);
    expect(car.speed, label).toBeLessThan(0.1);
    if (mode === 'braking') expect(maxTravel, label).toBeGreaterThan(12);
    else expect(maxTravel, label).toBeLessThan(0.01);
    pw.world.free();
  }
});

it.each([-0.08, 0, 0.08])('坡度 %f 沿路面比較高度，同層停車，異層及鄰車道不停車', (grade) => {
  for (const kind of kinds) for (const kmh of speeds) for (const [level, z] of [[0, 0], [-6, 0], [6, 0], [0, 3.3]]) {
    const { traffic, car } = setup(kmh, kind, grade);
    let maxError = 0;
    for (let i = 0; i < 600; i++) {
      traffic.update(FIXED_DT, { x: 0, z, y: level + 0.8 });
      maxError = Math.max(maxError, Math.abs(car.y! - car.x * grade));
    }
    expect(maxError).toBeLessThan(1e-6);
    if (level === 0 && z === 0) {
      expect(car.speed).toBeLessThan(0.1);
      expect(-car.x - carSize(kind).len / 2).toBeGreaterThan(3.85);
    } else {
      expect(car.speed).toBeCloseTo(kmh / 3.6);
      expect(car.x).toBeGreaterThan(15);
    }
  }
});

it('前車離開後重新起步，追蹤游標不會讓車身跳到前車裡', () => {
  const { traffic, car } = setup(100, 'bus');
  for (let i = 0; i < 600; i++) traffic.update(FIXED_DT, { x: 0, z: 0 });
  const stop = car.x;
  expect(car.speed).toBeLessThan(0.1);
  for (let i = 0; i < 120; i++) traffic.update(FIXED_DT, { x: 0, z: 4 });
  expect(car.x).toBeGreaterThan(stop + 3);
  expect(car.x).toBeLessThan(stop + 6);
});

it('玩家主動撞上已停車的 NPC 時，仍保留實體碰撞和撞擊事件', () => {
  const { car } = setup(0, 'car');
  const pw = createPhysicsWorld(R);
  const sync = new TrafficPhysicsSync(pw), impact = new ImpactDetector();
  const player = new Vehicle(pw, -80, 0, 90);
  let hits = 0;
  for (let i = 0; i < 240; i++) {
    player.update({ ...NO_INPUT, throttle: 1 }, FIXED_DT);
    sync.sync([car], []);
    pw.world.step();
    const v = player.body.linvel();
    if (impact.step(v.x, v.z)) hits++;
  }
  expect(hits).toBeGreaterThan(0);
  expect(player.position().x).toBeLessThan(car.x - 3);
  pw.world.free();
});

it('Three.js 與 Rapier 的車身、車廂、燈箱與公車尺寸、中心及坡道姿態一致', () => {
  const pw = createPhysicsWorld(R);
  const sync = new TrafficPhysicsSync(pw);
  const scene = new THREE.Scene(), layer = new TrafficLayer(scene);
  const taxi = { ...setup(30, 'car').car, color: TRAFFIC.taxiColor };
  const bus = { ...setup(30, 'bus').car, id: 2, z: 8 };
  for (const pitch of [-0.12, 0.08]) {
    const cars = [taxi, bus].map((c) => ({ ...c, x: 20, y: 6, pitch, heading: 1 + pitch }));
    sync.sync(cars, []);
    pw.world.step();
    layer.sync(cars);
    for (const [name, id, index] of [['body', 1, 0], ['cabin', 1, 1], ['taxi-sign', 1, 2], ['bus', 2, 0]] as const) {
      const mesh = scene.getObjectByName('traffic-' + name) as THREE.InstancedMesh;
      const m = new THREE.Matrix4();
      mesh.getMatrixAt(0, m);
      const object = sync.bodies.get(id)!.collider(index);
      const center = new THREE.Vector3().setFromMatrixPosition(m);
      const q = new THREE.Quaternion().setFromRotationMatrix(m);
      expect(center.distanceTo(object.translation())).toBeLessThan(1e-4);
      expect(Math.abs(q.dot(new THREE.Quaternion().copy(object.rotation())))).toBeCloseTo(1, 5);
      mesh.geometry.computeBoundingBox();
      const extent = mesh.geometry.boundingBox!.getSize(new THREE.Vector3()).multiplyScalar(0.5);
      expect(extent.distanceTo(object.halfExtents()!)).toBeLessThan(1e-5);
    }
  }
  pw.world.free();
});
