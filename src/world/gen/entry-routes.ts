// 預先在完整碰撞場景選路，串流時只還原仍在同格、同一門面且共有壁確實開放的路徑。
import type { ShopFront } from './frontage';
import type { Pt } from './geom';

export interface RoutePlan {
  target: string;
  bay: number;
  via: 'offset' | 'sibling' | 'shared' | 'sidewalk';
  source: string;
  sourceBay: number;
  offset: number;
  /** 同店沿後牆前 35 cm 橫移時，終點相對目標開間中心的位移。未指定則走原半深路線。 */
  rearOffset?: number;
  /** 從目標開間中心量的橫向位移、向內進深。僅供從前方繞行的路線。 */
  approach?: Pt[];
  /** 由來源到目標依序經過的同格店面。 */
  through?: string[];
}

export function signature(f: ShopFront) {
  return [f.id, f.roadId, ...[...f.a, ...f.b].map((x) => Math.round(x * 1000)), f.depth, f.bays].join('/');
}

export function routePoints(
  f: ShopFront,
  source: ShopFront,
  plan: RoutePlan,
  shops: ShopFront[] = [],
): Pt[] | undefined {
  const width = (s: ShopFront) => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]);
  const at = (s: ShopFront, u: number, d: number): Pt => [
    s.a[0] - s.normal[1] * u - s.normal[0] * d,
    s.a[1] + s.normal[0] * u - s.normal[1] * d,
  ];
  const start = (width(source) * (plan.sourceBay + 0.5)) / source.bays + plan.offset;
  const end = plan.via === 'offset' ? start : (width(f) * (plan.bay + 0.5)) / f.bays;
  if (
    signature(f) !== plan.target ||
    signature(source) !== plan.source ||
    !Number.isInteger(plan.bay) ||
    !Number.isInteger(plan.sourceBay) ||
    !Number.isFinite(plan.offset) ||
    plan.bay < 0 ||
    plan.bay >= f.bays ||
    plan.sourceBay < 0 ||
    plan.sourceBay >= source.bays ||
    Math.abs(plan.offset) > width(source) / (2 * source.bays) - 0.55
  )
    return;
  if (plan.rearOffset !== undefined) {
    if (
      plan.via !== 'sibling' ||
      source !== f ||
      plan.bay === plan.sourceBay ||
      !Number.isFinite(plan.rearOffset) ||
      Math.abs(plan.rearOffset) > width(f) / (2 * f.bays) - 0.55
    )
      return;
    const rear = f.depth - 0.35;
    return [at(f, start, -1.5), at(f, start, rear), at(f, end + plan.rearOffset, rear)];
  }
  if (plan.via === 'sidewalk') {
    const path = plan.approach;
    if (
      !path ||
      path.length < 2 ||
      source !== f ||
      plan.bay !== plan.sourceBay ||
      plan.offset !== 0 ||
      path[0][1] !== -1.5 ||
      Math.abs(path.at(-1)![1] - (f.depth - 0.35)) > 1e-6 ||
      Math.abs(path.at(-1)![0]) > width(f) / (2 * f.bays) - 0.55
    )
      return;
    if (
      path.some(
        ([u, d]) =>
          !Number.isFinite(u + d) ||
          Math.abs(u) > 12 ||
          d < -1.5 ||
          d > f.depth - 0.35 + 1e-6 ||
          (d >= 0 && (end + u < 0.55 || end + u > width(f) - 0.55)),
      )
    )
      return;
    return path.map(([u, d]) => at(f, end + u, d));
  }
  const points = [at(source, start, -1.5)];
  if (plan.via !== 'offset') {
    points.push(at(source, start, source.depth / 2));
    if (plan.via === 'shared') {
      const same = (p: Pt, q: Pt) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.001;
      let prev = source;
      const seen = new Set([source]);
      for (const key of [...(plan.through ?? []), plan.target]) {
        const next = key === plan.target ? f : shops.find((s) => signature(s) === key);
        if (!next || seen.has(next) || Math.abs(prev.baseY - next.baseY) > 0.15) return;
        const fromLeft = prev.openEnd && next.openStart && same(prev.b, next.a);
        const fromRight = prev.openStart && next.openEnd && same(prev.a, next.b);
        if (!fromLeft && !fromRight) return;
        points.push(
          at(prev, fromLeft ? width(prev) - 0.6 : 0.6, prev.depth / 2),
          at(next, fromLeft ? 0.6 : width(next) - 0.6, next.depth / 2),
        );
        seen.add(next);
        prev = next;
      }
    } else if (source !== f) return;
    points.push(at(f, end, f.depth / 2));
  } else if (f !== source || plan.bay !== plan.sourceBay) return;
  points.push(at(f, end, f.depth - 0.35));
  return points;
}
