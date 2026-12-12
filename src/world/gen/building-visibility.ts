// 只處理一格內已完成配對的視覺重複。完整建物仍參與選牆、門廊、鋪面、碰撞與入口規劃。
import { KIND } from '../../config/buildings';
import type { planBuildings } from '../chunks';
import type { Frontage, ShopFront } from './frontage';
import type { Pt } from './geom';

type Plan = ReturnType<typeof planBuildings>[number];
const point = (a: Pt, b: Pt) => a[0] === b[0] && a[1] === b[1];

// prepareWalls 已統一繞向。允許不同起點，不能只按中心、面積、id 或包圍盒合併。
function sameRing(a: Pt[], b: Pt[]) {
  if (!a.length || a.length !== b.length) return false;
  for (let i = 0; i < b.length; i++) {
    if (!point(a[0], b[i])) continue;
    let j = 1;
    while (j < a.length && point(a[j], b[(i + j) % b.length])) j++;
    if (j === a.length) return true;
  }
  return false;
}

function sameOpening(a: Frontage['left'], b: Frontage['left']) {
  return a && b ? point(a.post, b.post) && point(a.back, b.back) : a === b;
}

function sameShell(a: Plan, b: Plan) {
  if (
    a.bd.h !== b.bd.h ||
    a.bd.t !== b.bd.t ||
    a.bd.s !== b.bd.s ||
    a.terrain?.maxY !== b.terrain?.maxY ||
    a.terrain?.minY !== b.terrain?.minY
  )
    return false;
  const { rings, front: f } = a.plan.walls;
  const { rings: other, front: g } = b.plan.walls;
  if (rings.length !== other.length || !rings.every((r, i) => sameRing(r, other[i]))) return false;
  if (!f || !g) return f === g;
  const r = rings[0],
    s = other[0];
  return (
    f.shop === g.shop &&
    f.bays === g.bays &&
    f.depth === g.depth &&
    f.roadId === g.roadId &&
    point(r[f.edge], s[g.edge]) &&
    point(r[(f.edge + 1) % r.length], s[(g.edge + 1) % s.length]) &&
    sameOpening(f.left, g.left) &&
    sameOpening(f.right, g.right)
  );
}

/** 分桶只用來排除不相干的樓，完全相同才選較小來源 id。返回陣列位置，容許一個 id 有多個外環。 */
export function hiddenShells(plans: readonly Plan[]) {
  const buckets = new Map<number, number[]>();
  const hidden = new Set<number>();
  for (let i = 0; i < plans.length; i++) {
    const p = plans[i];
    if (p.bd.col || p.bd.t === KIND.Temple) continue; // 指定色地點與廟宇保留各自造型
    let x = Infinity,
      z = Infinity;
    for (const v of p.bd.rings[0]) {
      if (v[0] < x || (v[0] === x && v[1] < z)) [x, z] = v;
    }
    const key = x * 65536 + z;
    const group = buckets.get(key);
    if (!group) {
      buckets.set(key, [i]);
      continue;
    }
    const at = group.findIndex((j) => sameShell(p, plans[j]));
    if (at < 0) group.push(i);
    else if (p.bd.id < plans[group[at]].bd.id) {
      hidden.add(group[at]);
      group[at] = i;
    } else hidden.add(i);
  }
  return hidden;
}

/** 只複製有重疊那格的繪圖索引。位置和碰撞索引仍逐筆完整。 */
export function drawIndex(index: Uint32Array, omit: [number, number][]) {
  if (!omit.length) return;
  const draw = new Uint32Array(index.length - omit.reduce((n, [a, b]) => n + b - a, 0));
  let read = 0,
    write = 0;
  for (const [a, b] of omit) {
    draw.set(index.subarray(read, a), write);
    write += a - read;
    read = b;
  }
  draw.set(index.subarray(read), write);
  return draw;
}

/** 即使上層樓高不同，同高、同向、同開間的橫招及夜間店光也只能顯示一次。每格至多 48 面。 */
export function visibleShops(fronts: ShopFront[]) {
  const kept: ShopFront[] = [];
  for (const f of fronts) {
    const i = kept.findIndex(
      (g) =>
        f.bays === g.bays &&
        f.depth === g.depth &&
        f.baseY === g.baseY &&
        f.roadId === g.roadId &&
        f.openStart === g.openStart &&
        f.openEnd === g.openEnd &&
        point(f.a, g.a) &&
        point(f.b, g.b) &&
        point(f.normal, g.normal),
    );
    if (i < 0) kept.push(f);
    else if (f.id < kept[i].id) kept[i] = f;
  }
  return kept.length === fronts.length ? fronts : kept;
}
