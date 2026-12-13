// 處理一格內已完成配對的重合外框。完整建物仍參與選牆、門廊、鋪面、碰撞與入口規劃。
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

// 全圖重合外框盤點中通過逐案檢查的異高組。較矮的外殼被包在同一基座、門廊與
// 含中庭的高樓內。來源 id 可能跨多個外框，仍須逐點核對。未列出的不同用途或高度維持分立。
const reviewed: [number, number, number, number, number, number][] = [
  // 矮 id、樓高、用途，高 id、樓高、用途
  [8015008448, 6.4, KIND.House, 8008818176, 9.6, KIND.House],
  [8022200576, 9.6, KIND.House, 8008794368, 12.8, KIND.House],
  [8029275968, 2.9, KIND.Low, 8029277248, 3.2, KIND.House],
  [8029276032, 2.9, KIND.Low, 8029277312, 3.2, KIND.House],
  [19620599, 12.8, KIND.House, 1431072346, 16, KIND.House],
  [19620599, 12.8, KIND.House, 1431072347, 16, KIND.House],
  [1206585224, 12.8, KIND.Commercial, 16310024, 16, KIND.Generic],
  [8012457856, 6.4, KIND.House, 8008855104, 9.6, KIND.House],
  [8029277184, 3.2, KIND.House, 8029275904, 6.4, KIND.House],
];

function sameBase(a: Plan, b: Plan) {
  if (a.bd.s !== b.bd.s || a.terrain?.maxY !== b.terrain?.maxY || a.terrain?.minY !== b.terrain?.minY) return false;
  const rings = a.plan.walls.rings,
    other = b.plan.walls.rings;
  return rings.length === other.length && rings.every((r, i) => sameRing(r, other[i]));
}

function sameOriginal(a: Plan, b: Plan) {
  return (
    a.bd.rings.length === b.bd.rings.length &&
    a.bd.rings.every((r, i) => sameRing(r, b.bd.rings[i]) || sameRing(r, [...b.bd.rings[i]].reverse()))
  );
}

/** 民權路兩戶在店面預算用完後，重合的另一筆資料仍生成實牆。沿用原開間與柱位，
 * 不增加門面預算、不重做招牌或鋪面，也不改動任何跨棟開口。 */
export function alignDuplicateShopDoors(plans: readonly Plan[]) {
  for (const [donor, copy] of [
    [8023138880, 8023356992],
    [8023138944, 8023357056],
  ]) {
    const pair = plans.filter((p) => p.bd.id === donor || p.bd.id === copy);
    if (
      pair.length !== 2 ||
      pair.some((p) => p.bd.t !== KIND.House || p.bd.h !== 12.8 || !p.bd.s || p.bd.col || p.plan.passages)
    )
      continue;
    const a = pair.find((p) => p.bd.id === donor),
      b = pair.find((p) => p.bd.id === copy);
    if (!a || !b || !sameBase(a, b) || !sameOriginal(a, b) || b.plan.walls.front) continue;
    const f = a.plan.walls.front;
    if (!f?.shop || f.roadId !== 898487486 || f.bays !== 1 || f.depth !== 1.75 || f.left || f.right) continue;
    const r = a.plan.walls.rings[0],
      s = b.plan.walls.rings[0];
    const edge = s.findIndex((p, i) => point(p, r[f.edge]) && point(s[(i + 1) % s.length], r[(f.edge + 1) % r.length]));
    if (edge !== -1) b.plan.walls.front = { ...f, edge };
  }
}

function sameShell(a: Plan, b: Plan) {
  if (!sameBase(a, b)) return false;
  if (a.bd.h === b.bd.h) {
    if (a.bd.t !== b.bd.t) return false;
  } else {
    const [lo, hi] = a.bd.h < b.bd.h ? [a.bd, b.bd] : [b.bd, a.bd];
    if (
      !reviewed.some(
        ([i, h, t, j, H, T]) => i === lo.id && h === lo.h && t === lo.t && j === hi.id && H === hi.h && T === hi.t,
      ) ||
      !sameOriginal(a, b)
    )
      return false;
  }
  const { rings, front: f } = a.plan.walls;
  const { rings: other, front: g } = b.plan.walls;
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

/** 分桶只用來排除不相干的樓，完整相容才選較高或同高較小來源 id。返回陣列位置，容許一個 id 有多個外環。 */
export function hiddenShells(plans: readonly Plan[]) {
  const buckets = new Map<number, number[]>();
  const hidden = new Set<number>();
  for (let i = 0; i < plans.length; i++) {
    const p = plans[i];
    if (p.plan.passages || p.bd.col || p.bd.t === KIND.Temple) continue; // 指定色地點與廟宇保留各自造型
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
    else if (p.bd.h > plans[group[at]].bd.h || (p.bd.h === plans[group[at]].bd.h && p.bd.id < plans[group[at]].bd.id)) {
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
