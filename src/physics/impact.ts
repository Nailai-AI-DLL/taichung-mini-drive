import type R from '@dimforge/rapier3d-compat';

export type ChassisImpact = { kind: 'car' | 'wall'; deltaV: number };

/** 只在物理步後有明顯水平速度變化時呼叫。以實際車身接觸區分車、牆及地面支撐。 */
export function chassisImpact(
  world: R.World,
  body: R.RigidBody,
  traffic: ReadonlyMap<number, R.RigidBody>,
): ChassisImpact | undefined {
  const hull = body.collider(0);
  const impulses = new Map<number, number>();
  world.contactPairsWith(hull, (other) => {
    const handle = other.parent()?.handle;
    if (handle === undefined) return;
    world.contactPair(hull, other, (manifold) => {
      const { x, z } = manifold.normal();
      const lateral = Math.hypot(x, z);
      // 排除落地、坡道及僅有預測接觸的情形，車廂和車身分開建模時按剛體合計。
      if (lateral < 0.5) return;
      let impulse = 0;
      for (let i = 0; i < manifold.numContacts(); i++) impulse += manifold.contactImpulse(i);
      if (impulse > 1e-5) impulses.set(handle, (impulses.get(handle) ?? 0) + impulse * lateral);
    });
  });
  if (!impulses.size) return;
  const [handle, impulse] = [...impulses].reduce((a, b) => (a[1] >= b[1] ? a : b));
  const deltaV = impulse / body.mass();
  for (const car of traffic.values()) if (car.handle === handle) return { kind: 'car', deltaV };
  return { kind: 'wall', deltaV };
}
