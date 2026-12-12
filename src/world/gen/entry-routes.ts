// 預先在完整碰撞場景選路，串流時只還原仍在同格、同一門面且共有壁確實開放的路徑。
import type { ShopFront } from './frontage';
import type { Pt } from './geom';

export interface RoutePlan {
  target: string;
  bay: number;
  via: 'offset' | 'sibling' | 'shared';
  source: string;
  sourceBay: number;
  offset: number;
}

export function signature(f: ShopFront) {
  return [f.id, f.roadId, ...[...f.a, ...f.b].map((x) => Math.round(x * 1000)), f.depth, f.bays].join('/');
}

export function routePoints(f: ShopFront, source: ShopFront, plan: RoutePlan): Pt[] | undefined {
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
    plan.bay < 0 ||
    plan.bay >= f.bays ||
    plan.sourceBay < 0 ||
    plan.sourceBay >= source.bays ||
    Math.abs(plan.offset) > width(source) / (2 * source.bays) - 0.55
  )
    return;
  const points = [at(source, start, -1.5)];
  if (plan.via !== 'offset') {
    points.push(at(source, start, source.depth / 2));
    if (plan.via === 'shared') {
      const same = (p: Pt, q: Pt) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.001;
      const fromLeft = source.openEnd && f.openStart && same(source.b, f.a);
      const fromRight = source.openStart && f.openEnd && same(source.a, f.b);
      if (!fromLeft && !fromRight) return;
      points.push(
        at(source, fromLeft ? width(source) - 0.6 : 0.6, source.depth / 2),
        at(f, fromLeft ? 0.6 : width(f) - 0.6, f.depth / 2),
      );
    } else if (source !== f) return;
    points.push(at(f, end, f.depth / 2));
  } else if (f !== source || plan.bay !== plan.sourceBay) return;
  points.push(at(f, end, f.depth - 0.35));
  return points;
}
