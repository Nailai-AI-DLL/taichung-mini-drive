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
  const roads = Map.groupBy(
    world.json.roads.filter((r) => !r.layer && !r.elev),
    (r) => r.osmId,
  );
  return (shop, bay, shops, clear) => {
    const pitch = Math.hypot(shop.b[0] - shop.a[0], shop.b[1] - shop.a[1]) / shop.bays;
    const attempt = (source, sourceBay, via, offset, through = []) => {
      const plan = { target: signature(shop), bay, via, source: signature(source), sourceBay, offset };
      if (through.length) plan.through = through.map(signature);
      const pts = routePoints(shop, source, plan, shops);
      if (!pts || inside(pts[0], []) || inside(pts.at(-1), [shop.id])) return;
      if (pts.slice(1, -1).some((p) => inside(p, [shop.id, source.id, ...through.map((s) => s.id)]))) return;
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

    // 從同排其他店面找入口。只走已開的實體共有壁，不讓鏈結跨出目前載入的格子。
    for (const forward of [true, false]) {
      const through = [];
      let current = shop;
      while (through.length < 6) {
        const end = forward ? 'openEnd' : 'openStart',
          start = forward ? 'openStart' : 'openEnd';
        if (!current[end]) break;
        const p = forward ? current.b : current.a;
        const source = shops.find((s) => s[start] && (forward ? s.a : s.b).join() === p.join());
        if (!source || source === shop || through.includes(source) || Math.abs(shop.baseY - source.baseY) > 0.15) break;
        for (let j = 0; j < source.bays; j++) {
          const width = Math.hypot(source.b[0] - source.a[0], source.b[1] - source.a[1]) / source.bays;
          for (let k = 0; k * 0.2 <= width / 2 - 0.55; k++)
            for (const dir of k ? [-1, 1] : [1]) {
              const plan = attempt(source, j, 'shared', (dir * k) / 5, through);
              if (plan) return plan;
            }
        }
        through.unshift(source);
        current = source;
      }
    }
    return sidewalk(shop, bay, pitch, roads.get(shop.roadId) ?? [], inside, clear);
  };
}

// 由原開間終點反向搜尋到簷外 1.5 m。候選點之間每一步都雙向掃掠，
// 不穿越鄰棟，亦不把躲在前排建物背後的孤立點當作人行道入口。
function sidewalk(shop, bay, pitch, roads, inside, clear) {
  const center = pitch * (bay + 0.5),
    width = pitch * shop.bays,
    [nx, nz] = shop.normal;
  const at = (u, d) => [shop.a[0] - nz * (u + center) - nx * d, shop.a[1] + nx * (u + center) - nz * d];
  const destination = Math.round((shop.depth - 0.35) * 100) / 100;
  const depths = [-1.5, -1.25, -1, -0.75, -0.5, -0.35, -0.2, 0, 0.2, 0.4, 0.6, 0.7, 0.8, 1, 1.2, 1.4].filter(
    (d) => d <= destination,
  );
  const points = new Map(),
    queue = [],
    visited = new Set();
  const node = (i, j) => {
    if (j < 0 || j >= depths.length || Math.abs(i) > 60) return;
    const u = i / 5,
      d = depths[j],
      key = (i + 60) * 100 + j;
    if (visited.has(key) || (d >= 0 && (center + u < 0.55 || center + u > width - 0.55))) return;
    if (points.has(key)) return points.get(key);
    const p = at(u, d);
    const result = inside(p, d < 0 ? [] : [shop.id]) ? null : { i, j, p, key, u, d };
    points.set(key, result);
    return result;
  };
  const onWalk = ([x, z]) =>
    roads.some((r) => {
      for (let i = 2; i < r.pts.length; i += 2) {
        const a = r.pts[i - 2] / 10,
          b = r.pts[i - 1] / 10,
          dx = r.pts[i] / 10 - a,
          dz = r.pts[i + 1] / 10 - b;
        const t = ((x - a) * dx + (z - b) * dz) / (dx * dx + dz * dz);
        if (!(t >= 0 && t <= 1)) continue;
        const rx = a + t * dx - x,
          rz = b + t * dz - z,
          d = Math.hypot(rx, rz),
          curb = d - r.width / 2;
        if (curb < 0.32 || rx * nx + rz * nz < d * 0.9 || !r.sidewalk) continue;
        const edge = [x + (rx * (curb - 0.32)) / d, z + (rz * (curb - 0.32)) / d];
        if (!inside(edge, []) && clear([[x, z], edge])) return true;
      }
      return false;
    });
  for (let k = 0; k / 5 <= pitch / 2 - 0.55; k++)
    for (const sign of k ? [-1, 1] : [1]) {
      const q = node(sign * k, depths.length - 1);
      if (q) {
        queue.push(q);
        visited.add(q.key);
      }
    }
  for (let head = 0; head < queue.length; head++) {
    const q = queue[head];
    if (q.j === 0 && onWalk(q.p)) {
      const path = [];
      for (let v = q; v; v = v.parent) path.push(v);
      const approach = [];
      for (let i = 0; i < path.length; ) {
        const p = path[i];
        approach.push([p.u, p.d]);
        if (i === path.length - 1) break;
        let j = path.length - 1;
        while (j > i + 1 && !clear([p.p, path[j].p])) j--;
        i = j;
      }
      const plan = {
        target: signature(shop),
        source: signature(shop),
        sourceBay: bay,
        bay,
        offset: 0,
        via: 'sidewalk',
        approach,
      };
      const pts = routePoints(shop, shop, plan);
      if (pts && clear(pts)) return plan;
    }
    for (const dj of [-1, 0, 1])
      for (const di of [0, -1, 1]) {
        const next = node(q.i + di, q.j + dj);
        if (!next || !clear([q.p, next.p])) continue;
        visited.add(next.key);
        next.parent = q;
        queue.push(next);
      }
  }
}
