import R from '@dimforge/rapier3d-compat';
import { afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { chassisImpact } from '../../src/physics/impact';
import { ImpactDetector } from '../../src/game/pickup';

let world: R.World;
beforeAll(async () => {
  await R.init();
});
beforeEach(() => {
  world = new R.World({ x: 0, y: 0, z: 0 });
});
afterEach(() => world.free());

function drive(target: 'car' | 'wall' | 'drop' | 'brake') {
  const body = world.createRigidBody(R.RigidBodyDesc.dynamic().setCcdEnabled(true));
  world.createCollider(R.ColliderDesc.cuboid(1, 0.5, 0.8), body);
  const vehicle = world.createRigidBody(
    R.RigidBodyDesc.kinematicPositionBased().setTranslation(3, 0, target === 'car' ? 0 : 2.7),
  );
  world.createCollider(R.ColliderDesc.cuboid(1, 0.5, 0.8), vehicle);
  const others = new Map([[5, vehicle]]);
  if (target === 'wall' || target === 'drop') {
    const obstacle = world.createRigidBody(R.RigidBodyDesc.fixed());
    const wall = target === 'wall';
    world.createCollider(
      R.ColliderDesc.cuboid(wall ? 0.2 : 8, wall ? 2 : 0.2, 4).setTranslation(wall ? 3 : 0, wall ? 0 : -2, 0),
      obstacle,
    );
  }
  body.setLinvel({ x: target === 'drop' ? 0 : 20, y: target === 'drop' ? -20 : 0, z: 0 }, true);
  const detector = new ImpactDetector();
  const events = [];
  for (let tick = 0; tick < 15; tick++) {
    if (tick === 5 && target === 'brake') body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    world.step();
    const { x, z } = body.linvel();
    const hit = chassisImpact(world, body, others);
    if (detector.step(x, z) && hit) events.push(hit);
    if (target === 'drop') expect(hit).toBeUndefined();
  }
  return events;
}

it.each(['wall', 'car'] as const)('依車身碰撞衝量辨認 %s，路旁車不影響撞牆判定', (kind) => {
  const events = drive(kind);
  expect(events).toHaveLength(1);
  expect(events[0].kind).toBe(kind);
  expect(events[0].deltaV).toBeGreaterThan(10);
});
it('碾過落差的垂直著地與無碰撞速度突變都不算事故', () => {
  expect(drive('drop')).toEqual([]);
  expect(drive('brake')).toEqual([]);
});
