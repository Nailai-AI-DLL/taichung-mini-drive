// 市府一層鐵架搭建物緊貼店前時，按核對過的位置推估一條人行通道。沒有實測門位。
// 不刪除整棟，不移動屋頂。入口、出口、兩側牆和簷底全部使用同一份繪圖及碰撞網格。
import { KIND } from '../../config/buildings';
import { SIGNAL_HIT_R } from '../../config/furniture';
import type { ChunkSrc } from '../chunks';
import { signature } from './entry-routes';
import type { ShopFront } from './frontage';
import type { Pt } from './geom';
import { packBuildingCode, type MeshBuilder } from './mesh';
import rules from './front-passages.json';

const HALF = 0.68;
const HEAD = 2.4;
const PLAIN = packBuildingCode(KIND.Low, false, 0);
type Color = [number, number, number];
type Block = ChunkSrc['buildings'][number];
export interface PassageRule {
  id: number;
  ring: string;
  cell: string;
  shopCell: string;
  targets: { front: string; bay: number }[];
}
interface Slot {
  edge: number;
  left: Pt;
  right: Pt;
  start: number;
  end: number;
}
export interface Passage {
  outer: Slot;
  inner: Slot;
  depth: number;
}
export const passagesAt = new Map<string, PassageRule[]>();
for (const rule of rules as PassageRule[]) {
  for (const key of new Set([rule.cell, rule.shopCell])) {
    const list = passagesAt.get(key) ?? [];
    list.push(rule);
    passagesAt.set(key, list);
  }
}

export function passageKey(ring: Pt[]) {
  return ring.flatMap(([x, z]) => [Math.round(x * 1000), Math.round(z * 1000)]).join('/');
}

// 沿門面法線穿過兩段近似平行的牆。兩側各再留 15 cm，第三段、角點、凹口落在其間就放棄。
export function cutPassage(ring: Pt[], f: ShopFront, bay: number): Passage | undefined {
  const pitch = Math.hypot(f.b[0] - f.a[0], f.b[1] - f.a[1]) / f.bays;
  if (!Number.isInteger(bay) || bay < 0 || bay >= f.bays || pitch < 2 * (HALF + 0.55)) return;
  const [nx, nz] = f.normal;
  const along = pitch * (bay + 0.5);
  const x = f.a[0] - nz * along,
    z = f.a[1] + nx * along;
  const u = ring.map(([a, b]) => -nz * (a - x) + nx * (b - z));
  const hits: Slot[] = [];
  for (let i = 0; i < ring.length; i++) {
    const j = (i + 1) % ring.length;
    if (Math.abs(u[i]) < HALF + 0.15) return;
    if (Math.sign(u[i]) === Math.sign(u[j])) continue;
    const a = ring[i],
      b = ring[j];
    const du = u[j] - u[i],
      dv = (b[0] - a[0]) * nx + (b[1] - a[1]) * nz;
    if (Math.abs(dv / du) > 0.38) return;
    const at = (s: number): Pt => [a[0] + ((b[0] - a[0]) * (s - u[i])) / du, a[1] + ((b[1] - a[1]) * (s - u[i])) / du];
    const left = at(-HALF),
      right = at(HALF);
    hits.push({
      edge: i,
      left,
      right,
      start: (-Math.sign(du) * HALF - u[i]) / du,
      end: (Math.sign(du) * HALF - u[i]) / du,
    });
  }
  if (hits.length !== 2) return;
  const outward = (s: Slot) => u[s.edge] < 0;
  const outer = hits.find(outward),
    inner = hits.find((s) => !outward(s));
  if (!outer || !inner) return;
  const distance = ([px, pz]: Pt) => (px - x) * nx + (pz - z) * nz;
  const back = [inner.left, inner.right].map(distance);
  const face = [outer.left, outer.right].map(distance);
  if (back.some((v) => Math.abs(v) > 0.1) || face.some((v, i) => v - back[i] < 0.25 || v > 2.85)) return;
  return { outer, inner, depth: (face[0] + face[1]) / 2 };
}

/** 僅接受同一張圖磚內可重新確認的來源。更新輪廓、高度或門面就維持實牆。 */
export function matchPassages(rule: PassageRule, b: Block, ring: Pt[], base: number, shops: ShopFront[]) {
  if (
    rule.id !== b.id ||
    b.t !== KIND.Low ||
    b.h !== 2.9 ||
    b.s ||
    b.col ||
    b.rings.length !== 1 ||
    passageKey(ring) !== rule.ring
  )
    return;
  const result: (Passage & { shop: ShopFront; bay: number })[] = [];
  for (const { front, bay } of rule.targets) {
    const matches = shops.filter((f) => signature(f) === front);
    if (matches.length !== 1 || Math.abs(matches[0].baseY - base) > 0.31) return;
    const passage = cutPassage(ring, matches[0], bay);
    if (!passage) return;
    for (const old of result) {
      for (const a of [passage.outer, passage.inner])
        for (const p of [old.outer, old.inner]) {
          if (a.edge !== p.edge) continue;
          const from = ring[a.edge],
            to = ring[(a.edge + 1) % ring.length];
          if (Math.max(a.start - p.end, p.start - a.end) * Math.hypot(to[0] - from[0], to[1] - from[1]) < 0.3) return;
        }
    }
    result.push({ ...passage, shop: matches[0], bay });
  }
  return result.length ? result : undefined;
}

/** 依臨路那一面鐵架的實際斜度重定位原店招，字面離牆 2.5 cm，避開相鄰開口和牆角。 */
export function passageHeader({ outer }: Passage, base: number, signals: { p: Pt }[]) {
  const [a, b] = [outer.left, outer.right];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const normal: Pt = [(b[1] - a[1]) / len, (a[0] - b[0]) / len];
  const center: Pt = [(a[0] + b[0]) / 2 + normal[0] * 0.025, (a[1] + b[1]) / 2 + normal[1] * 0.025];
  // 若中央字面正對號誌桿，只在本段封簷板內偏移。左右保留 6 cm，不移動公共設施。
  const span = len / (outer.end - outer.start);
  const mid = (span * (outer.start + outer.end)) / 2;
  for (const offset of [0, -0.28, 0.28, -0.48, 0.48]) {
    if (Math.min(mid + offset, span - mid - offset) < 0.82) continue;
    const x = center[0] - normal[1] * offset,
      z = center[1] + normal[0] * offset;
    if (
      signals.some(({ p }) => {
        const dx = p[0] - x,
          dz = p[1] - z;
        const t = dx * normal[0] + dz * normal[1];
        return t > 0 && t < 3 + SIGNAL_HIT_R && Math.abs(dz * normal[0] - dx * normal[1]) < SIGNAL_HIT_R + 0.2;
      })
    )
      continue;
    center[0] = x;
    center[1] = z;
    break;
  }
  return { center, normal, y: base + 2.65 };
}

export function addPassages(m: MeshBuilder, ring: Pt[], top: number, wall: Color, passages: Passage[]) {
  const code = m.code;
  const byEdge = new Map<number, Slot[]>();
  const side: Color = [146, 144, 135],
    trim: Color = [79, 99, 99];
  // 正面朝有向邊右方，門洞內的左右壁方向相反。基座與其他牆一起隨地形延伸。
  function panel(a: Pt, b: Pt, y: number, h: number, color: Color) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nx = (b[1] - a[1]) / len,
      nz = (a[0] - b[0]) / len;
    const k = m.vertex(a[0], y, a[1], nx, 0, nz, color);
    m.vertex(a[0], h, a[1], nx, 0, nz, color);
    m.vertex(b[0], h, b[1], nx, 0, nz, color, len);
    m.vertex(b[0], y, b[1], nx, 0, nz, color, len);
    m.tri(k, k + 1, k + 2);
    m.tri(k, k + 2, k + 3);
  }
  // 正面用鋼板直縫、基腳與封簷板區分原始附屬建物。以相鄰色塊分面，不在牆上疊片。
  const seam = wall.map((n) => Math.round(n * 0.77)) as Color;
  const base = wall.map((n) => Math.round(n * 0.68)) as Color;
  function clad(a: Pt, b: Pt) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const at = (d: number): Pt => [a[0] + ((b[0] - a[0]) * d) / len, a[1] + ((b[1] - a[1]) * d) / len];
    const bays = Math.min(48, Math.max(1, Math.round(len / 0.56)));
    const edge = Math.min(0.065, len * 0.2);
    const step = (len - edge * 2) / bays;
    panel(a, b, 0, 0.23, base);
    panel(a, at(edge), 0.23, HEAD, trim);
    for (let i = 0; i < bays; i++) {
      const start = edge + i * step;
      const end = start + step;
      if (i) panel(at(start), at(start + 0.025), 0.23, HEAD, seam);
      panel(at(start + (i ? 0.025 : 0)), at(end), 0.23, HEAD, wall);
    }
    panel(at(len - edge), b, 0.23, HEAD, trim);
    panel(a, b, HEAD, HEAD + 0.09, trim);
    panel(a, b, HEAD + 0.09, top - 0.06, seam);
    panel(a, b, top - 0.06, top, trim);
  }
  m.code = PLAIN;
  for (const { outer, inner } of passages) {
    for (const slot of [outer, inner]) {
      const row = byEdge.get(slot.edge) ?? [];
      row.push(slot);
      byEdge.set(slot.edge, row);
    }
    const { left: a, right: b } = outer,
      { left: d, right: c } = inner;
    panel(a, d, 0, HEAD, side);
    panel(c, b, 0, HEAD, side);
    const k = m.vertexCount;
    for (const [x, z] of [a, b, c, d]) m.vertex(x, HEAD, z, 0, -1, 0, side);
    m.tri(k, k + 1, k + 2);
    m.tri(k, k + 2, k + 3);
  }
  for (const [i, slots] of byEdge) {
    const a = ring[i],
      b = ring[(i + 1) % ring.length];
    const street = slots.some((slot) => passages.some((s) => s.outer === slot));
    const surface = (p: Pt, q: Pt) => (street ? clad(p, q) : panel(p, q, 0, top, wall));
    let p = a;
    for (const slot of slots.sort((a, b) => a.start - b.start)) {
      const [q, r] = passages.some((s) => s.outer === slot) ? [slot.left, slot.right] : [slot.right, slot.left];
      surface(p, q);
      panel(q, r, HEAD, top, trim);
      p = r;
    }
    surface(p, b);
  }
  m.code = code;
  return byEdge;
}
