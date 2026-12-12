import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import R from '@dimforge/rapier3d-compat';
import { ChaseCamera } from '../../src/camera/chase-camera';
import { createPhysicsWorld } from '../../src/physics/world';

beforeAll(async () => { await R.init(); });
const fwd = new THREE.Vector2(1, 0);
const car = new THREE.Vector3(0, 0.8, 0);

// 同一條 4 秒上坡彎道，方向跨越 ±π，疊加 6Hz 路面擾動。
function replay(mode: number, steps: number[]) {
  const cam = new ChaseCamera(16 / 9);
  cam.setMode(mode);
  const hood = new THREE.Group();
  const motion: { p: THREE.Vector3; heading: THREE.Vector3; nose: number; bump: number }[] = [];
  let tick = 0;
  function sample(t: number, dt: number) {
    const a = t * 1.8, bump = 0.08 * Math.sin(12 * Math.PI * t);
    const pos = new THREE.Vector3(8 * Math.sin(a), 0.8 + t * 1.1 + bump, -8 * Math.cos(a));
    const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.15 * Math.sin(a), -a, 0.076 + bump / 2, 'YZX'));
    cam.update(dt, pos, new THREE.Vector2(Math.cos(a), Math.sin(a)), 51.84, rotation);
    if (tick % 4) return;
    cam.placeHood(hood);
    hood.updateMatrixWorld();
    cam.camera.updateMatrixWorld();
    const p = cam.camera.position.clone();
    motion.push({
      p, heading: cam.camera.getWorldDirection(new THREE.Vector3()),
      nose: new THREE.Vector3(1.6, -0.02, 0).applyMatrix4(hood.matrixWorld).project(cam.camera).y,
      bump: p.y - t * 1.1,
    });
  }
  sample(0, 0);
  for (let i = 0; tick < 480; i++) {
    const step = steps[i % steps.length];
    tick += step;
    sample(tick / 120, step / 120);
  }
  return motion;
}

describe('行車鏡頭動態', () => {
  it.each([0, 1, 2])('視角 %i 在 30、60、120Hz 和交替幀率下保持一致', (mode) => {
    const ref = replay(mode, [1]);
    const span = (a: number[]) => Math.max(...a) - Math.min(...a);
    for (const steps of [[4], [2], [1], [1, 3]]) {
      const path = replay(mode, steps);
      expect(Math.max(...path.map((s, i) => s.p.distanceTo(ref[i].p)))).toBeLessThan(0.02);
      expect(Math.max(...path.map((s, i) => s.heading.angleTo(ref[i].heading)))).toBeLessThan(0.004);
      expect(span(path.slice(60).map((s) => s.bump))).toBeLessThan(0.06);
      if (mode === 2) {
        expect(span(path.map((s) => s.nose))).toBeLessThan(1e-6);
        expect(path[90].heading.y).toBeGreaterThan(0.04);
      }
    }
  });

  it('甩尾轉向 180 度不穿過車身，原地重設立即切到新位置', () => {
    const cam = new ChaseCamera(1);
    cam.update(0, car, fwd, 0);
    for (let i = 0; i < 90; i++) {
      cam.update(1 / 60, car, new THREE.Vector2(-1, 0), 0);
      const p = cam.camera.position;
      expect(Math.hypot(p.x, p.z)).toBeCloseTo(7.5, 5);
    }
    expect(cam.camera.position.x).toBeGreaterThan(7.49);
    cam.setSmoothing('world');
    cam.snap();
    cam.update(0, new THREE.Vector3(120, 32, 0), fwd, 108);
    expect(cam.camera.position.x).toBeCloseTo(112.5);
  });

  it.each([0, 1])('視角 %i 避開靜態建物，離牆後平順恢復，忽略車身和觸發區', (mode) => {
    const pw = createPhysicsWorld(R);
    const { world } = pw;
    try {
      const wall = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(-3, 3, 0));
      world.createCollider(R.ColliderDesc.cuboid(0.2, 3, 4), wall);
      const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(0, 1, 0));
      world.createCollider(R.ColliderDesc.cuboid(1, 1, 1), body);
      world.createCollider(R.ColliderDesc.cuboid(1, 3, 3).setSensor(true));
      world.step();
      const cam = new ChaseCamera(16 / 9, () => 0, pw);
      cam.setMode(mode);
      const draw = () => { cam.update(1 / 60, car, fwd, 0); return -cam.camera.position.x; };
      expect(draw()).toBeCloseTo(2.4, 2);
      world.removeRigidBody(wall);
      world.step();
      const first = draw();
      expect(first).toBeGreaterThan(2.4);
      expect(first).toBeLessThan(3);
      for (let i = 0; i < 60; i++) draw();
      expect(draw()).toBeCloseTo(mode ? 4.8 : 7.5, 1);
    } finally { world.free(); }
  });

  it('橋底追尾鏡頭留在橋板下方，切換俯視不受追尾臂縮短影響', () => {
    const pw = createPhysicsWorld(R);
    try {
      const deck = new Float32Array([-10, 3.6, -6, -10, 3.6, 6, 10, 3.6, 6, 10, 3.6, -6]);
      const body = pw.world.createRigidBody(R.RigidBodyDesc.fixed());
      pw.world.createCollider(R.ColliderDesc.trimesh(deck, new Uint32Array([0, 1, 2, 0, 2, 3])), body);
      pw.world.step();
      const cam = new ChaseCamera(16 / 9, () => 0, pw);
      cam.update(1 / 60, car, fwd, 0);
      expect(cam.camera.position.y).toBeCloseTo(3.2, 2);
      cam.setMode(3);
      cam.update(1 / 60, car, fwd, 0);
      expect(cam.camera.position.y).toBeCloseTo(60.8);
    } finally { pw.world.free(); }
  });
});
