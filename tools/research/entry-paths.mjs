// 在已載入 Rapier 碰撞鄰域搜尋。只接受來回皆能掃過、起訖不在其他建物內的路線。
// 固定半徑 0.30 m，候選多留 2 cm。入口由簷外 1.5 m 起步，終點為原開間後牆前 35 cm。
import Flatbush from 'flatbush';
import { pointInPolygon } from '../../src/world/gen/geom.ts';
import { routePoints, signature } from '../../src/world/gen/entry-routes.ts';

export function entrySearch(world) {
  const blocks = [...world.chunks.values()].flatMap((c) => c.buildings);
  const index = new Flatbush(blocks.length);
  for (const b of blocks) {
    const q = b.rings[0],
      xs = q.map((p) => p[0]),
      zs = q.map((p) => p[1]);
    index.add(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs));
  }
  index.finish();
  const inside = ([x, z], permitted) =>
    index.search(x, z, x, z).some((i) => {
      const { id, rings } = blocks[i];
      return (
        !permitted.includes(id) &&
        pointInPolygon([x, z], rings[0]) &&
        !rings.slice(1).some((h) => pointInPolygon([x, z], h))
      );
    });
  return (shop, bay, shops, clear) => {
    const pitch = Math.hypot(shop.b[0] - shop.a[0], shop.b[1] - shop.a[1]) / shop.bays;
    const attempt = (source, sourceBay, via, offset) => {
      const plan = { target: signature(shop), bay, via, source: signature(source), sourceBay, offset };
      const pts = routePoints(shop, source, plan);
      if (!pts || inside(pts[0], []) || inside(pts.at(-1), [shop.id])) return;
      if (pts.slice(1, -1).some((p) => inside(p, [shop.id, source.id]))) return;
      if (clear(pts)) return plan;
    };
    for (let k = 1; k * 0.05 <= pitch / 2 - 0.55; k++)
      for (const dir of [-1, 1]) {
        const plan = attempt(shop, bay, 'offset', (dir * k) / 20);
        if (plan) return plan;
      }
    const sources = [
      shop,
      ...shops.filter((s) => s !== shop && ((s.openEnd && shop.openStart) || (s.openStart && shop.openEnd))),
    ];
    for (const source of sources) {
      for (let j = 0; j < source.bays; j++) {
        if (source === shop && j === bay) continue;
        const plan = attempt(source, j, source === shop ? 'sibling' : 'shared', source.entryOffsets?.[j] ?? 0);
        if (plan) return plan;
      }
    }
  };
}
