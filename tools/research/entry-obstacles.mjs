// 只在未通過的開間，把命中的合併網格拆回逐棟重測。保留沒有明確來源的結果。
import R from '@dimforge/rapier3d-compat';
import { extrudeBuilding, planBuildings } from '../../src/world/chunks.ts';
import { FrontageIndex } from '../../src/world/gen/frontage.ts';
import { extendBuildingSkirt } from '../../src/world/gen/terrain.ts';
import { MeshBuilder } from '../../src/world/gen/mesh.ts';

export function obstacleSurvey(world, physics, walker, rotation) {
  const plans = new WeakMap();
  const owners = new Map();
  const zero = { x: 0, y: 0, z: 0 };
  const bind = (c, bodies, hasBuildings) => {
    for (const [j, b] of bodies.entries()) {
      if (!b) continue;
      for (let i = 0; i < b.numColliders(); i++)
        owners.set(b.collider(i).handle, { c, building: j === 0 && hasBuildings });
    }
  };
  const release = (b) => {
    for (let i = 0; i < b.numColliders(); i++) owners.delete(b.collider(i).handle);
  };
  const local = (c) => {
    if (plans.has(c)) return plans.get(c);
    const ground = c.roads.filter((r) => !r.elev?.some((y) => y > 0.05));
    const index = new FrontageIndex(ground.concat(c.frontageContext ?? []), c.buildings);
    const entries = planBuildings(c.buildings, index, world.elevation, c);
    plans.set(c, entries);
    return entries;
  };
  const scan = (p, q, id) => {
    const delta = { x: q.x - p.x, y: q.y - p.y, z: q.z - p.z };
    const contact = physics.castShape(p, rotation, delta, walker, 0, 1, true);
    const match = owners.get(contact?.collider.handle);
    if (!match) return ['unresolved', '', ''];
    const { c, building } = match;
    if (!building) return ['other', c.key.replace(',', '/'), ''];
    const hits = [];
    for (const { bd, terrain, plan } of local(c)) {
      const ring = bd.rings[0];
      if (
        ring.every(([x]) => x < Math.min(p.x, q.x) - 0.31) ||
        ring.every(([x]) => x > Math.max(p.x, q.x) + 0.31) ||
        ring.every(([, z]) => z < Math.min(p.z, q.z) - 0.31) ||
        ring.every(([, z]) => z > Math.max(p.z, q.z) + 0.31)
      )
        continue;
      const mesh = new MeshBuilder({ wall: true });
      extrudeBuilding(mesh, bd, plan);
      if (terrain)
        extendBuildingSkirt(
          mesh.pos,
          0,
          mesh.vertexCount,
          terrain.maxY,
          Math.max(3, terrain.maxY - terrain.minY + 2.5),
          mesh.wall,
        );
      const a = mesh.toArrays();
      if (!a.index.length) continue;
      const hit = new R.TriMesh(a.position, a.index).castShape(
        zero,
        rotation,
        zero,
        walker,
        p,
        rotation,
        delta,
        0,
        1,
        true,
      );
      if (hit) hits.push({ id: bd.id, time: hit.time_of_impact });
    }
    hits.sort((a, b) => a.time - b.time || a.id - b.id);
    return [
      !hits.length ? 'unresolved' : hits[0].id === id ? 'same' : 'neighbor',
      c.key.replace(',', '/'),
      hits.map((h) => h.id).join(' '),
    ];
  };
  return { bind, release, scan };
}
