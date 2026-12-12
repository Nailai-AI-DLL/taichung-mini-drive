// 固定 60 Hz 使用真實 Rapier 懸吊，與手感量測並列。
import R from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { createPhysicsWorld, FIXED_DT } from '../../src/physics/world';
import { Vehicle, NO_INPUT, type DriveInput } from '../../src/vehicle/vehicle';

beforeAll(async () => { await R.init(); });

function fixture(grade = 0) {
  const pw = createPhysicsWorld(R, undefined, true);
  const a = Math.atan(grade) / 2;
  const floor = pw.world.createRigidBody(R.RigidBodyDesc.fixed().setRotation({ x: 0, y: 0, z: Math.sin(a), w: Math.cos(a) }));
  pw.world.createCollider(R.ColliderDesc.cuboid(500, 1, 50).setTranslation(0, -1, 0).setFriction(1), floor);
  const car = new Vehicle(pw, 0, 0, 90);
  function drive(frames: number, keys: Partial<DriveInput> = {}) {
    const input = { ...NO_INPUT, ...keys };
    for (let i = 0; i < frames; i++) {
      car.update(input, FIXED_DT);
      pw.world.step();
    }
  }
  drive(90);
  return { car, drive, dispose: () => { car.dispose(); pw.world.free(); } };
}

const both = { throttle: 1, brake: 1 };

describe('踏板與懸吊', () => {
  it.each([0, 60, -20, 120])('時速 %i 同按 W+S 煞停，按住不換向，單按仍可倒車', speed => {
    const { car, drive, dispose } = fixture();
    try {
      car.body.setLinvel({ x: speed / 3.6, y: 0, z: 0 }, true);
      drive(240, both);
      expect(Math.abs(car.speedKmh())).toBeLessThan(0.1);
      if (speed === 60) expect(car.position().x).toBeCloseTo(12.3, 0);
      if (!speed) expect(Math.abs(car.position().x)).toBeLessThan(0.01);
      drive(60, { brake: 1 });
      expect(car.speedKmh()).toBeLessThan(-5);
    } finally { dispose(); }
  });

  it.each([-0.0684, 0.0684])('坡度 %f，兩種停車方式都不溜坡，鬆開自然滑行', grade => {
    const { car, drive, dispose } = fixture(grade);
    try {
      for (const input of [both, { handbrake: true }]) {
        drive(90, input);
        const x = car.position().x;
        drive(600, input);
        expect(Math.abs(car.position().x - x)).toBeLessThan(0.05);
        expect(car.contactY(4)).toBeDefined();
      }
      drive(180);
      expect(car.speedKmh() * Math.sign(grade)).toBeLessThan(-2);
    } finally { dispose(); }
  });

  it('重設立即清掉舊車速，純垂直落下不顯示水平速度，駐車不凍結懸空車身', () => {
    const { car, drive, dispose } = fixture();
    try {
      drive(60, { throttle: 1 });
      expect(car.speedKmh()).toBeGreaterThan(10);
      car.reset(0, 0, 90, 10);
      expect(car.speedKmh()).toBe(0);
      drive(30, both);
      expect(car.body.linvel().y).toBeLessThan(-4);
      expect(car.speedKmh()).toBe(0);
      car.body.setLinvel({ x: 0.05, y: -5, z: 0 }, true);
      drive(1, both);
      expect(car.body.linvel().x).toBeGreaterThan(0.04);
    } finally { dispose(); }
  });

  it('高速 120 km/h 輕點 0.15 秒可微調、四輪穩定接地', () => {
    const { car, drive, dispose } = fixture();
    try {
      car.body.setLinvel({ x: 120 / 3.6, y: 0, z: 0 }, true);
      drive(9, { steer: 1, throttle: 0.3 });
      drive(120, { throttle: 0.3 });
      expect(car.headingDeg() - 90).toBeGreaterThan(5);
      expect(car.headingDeg() - 90).toBeLessThan(8.5);
      expect(car.contactY(4)).toBeDefined();
    } finally { dispose(); }
  });

  it('重設落地後 0.55 秒內穩定至靜態車高 ±5 mm，四輪不再彈離', () => {
    const { car, drive, dispose } = fixture();
    try {
      const rest = car.position().y;
      car.reset(0, 0, 90);
      drive(33);
      for (let i = 0; i < 60; i++) {
        expect(Math.abs(car.position().y - rest)).toBeLessThan(0.005);
        expect(car.contactY(4)).toBeDefined();
        drive(1);
      }
    } finally { dispose(); }
  });
});
