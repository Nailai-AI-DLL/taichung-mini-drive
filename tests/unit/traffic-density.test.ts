import R from '@dimforge/rapier3d-compat';
import { Scene, InstancedMesh } from 'three';
import { expect, it, beforeAll } from 'vitest';
import { TRAFFIC, trafficDensity } from '../../src/config/traffic';
import { TrafficSystem } from '../../src/traffic/traffic-system';
import { createPhysicsWorld, FIXED_DT } from '../../src/physics/world';

beforeAll(async () => {
  await R.init();
});
it('密度只有 3 個有效值，空值及異常儲存值回到一般', () => {
  expect([null, '', 'toString', 'normal', 'light', 'busy'].map(trafficDensity)).toEqual([
    'normal',
    'normal',
    'normal',
    'normal',
    'light',
    'busy',
  ]);
});
it('調低車流先回收遠車。車身、夜燈、剛體同步，保留距玩家近的車及另一場次的預設值', () => {
  const pw = createPhysicsWorld(R),
    scene = new Scene();
  try {
    const road = {
      osmId: 1,
      name: '',
      nameEn: '',
      highway: 'primary',
      width: 8,
      points: [-500, 0, 500, 0],
      oneway: true,
    };
    const s = new TrafficSystem([road], scene, pw);
    s.setDensity('busy');
    s.setNight(true);
    const player = { x: 0, z: 0, y: 20 };
    for (let i = 0; i < 45; i++) {
      const x = i < 16 ? i * 4 : 90 + i * 3;
      s.traffic.cars.push({
        x,
        y: 0,
        z: 0,
        id: i + 100,
        kind: 'car',
        color: 0,
        dir: 1,
        way: 0,
        from: 0,
        s: x + 500,
        lane: 0,
        speed: 0,
        cruise: 0,
        pace: 0,
        heading: 0,
        stuck: 0,
      });
    }
    const fixed = pw.world.bodies.len();
    const check = (n: number) => {
      s.syncRender();
      for (const name of ['traffic-body', 'traffic-lamps-car']) {
        const mesh = scene.getObjectByName(name) as InstancedMesh;
        expect(mesh.instanceMatrix.count).toBeGreaterThanOrEqual(45);
        expect(mesh.count).toBe(n);
      }
      expect(s.physics.bodies.size).toBe(n);
      expect(pw.world.bodies.len()).toBe(n + fixed);
    };
    s.stepPhysics(FIXED_DT, player);
    check(45);
    s.setDensity('light');
    expect(TRAFFIC.count).toBe(30);
    s.stepPhysics(FIXED_DT, player);
    check(16);
    expect(s.cars.every((c) => c.x < 90)).toBe(true);
    s.stepPhysics(FIXED_DT, { ...player, x: -35 });
    check(15);
    expect(s.physics.bodies.has(115)).toBe(false);
    s.setEnabled(false);
    check(0);
  } finally {
    pw.world.free();
  }
});
