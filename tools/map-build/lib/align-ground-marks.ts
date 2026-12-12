// 建圖最後一輪，直接核對量化後的路面與標線。單檔與分區共用同一份結果。
import { EDGE_W, STOP_W } from '../../../src/config/street';
import { isInterchangeRampEnabled } from '../../../src/map/elevated';
import { HIGHWAY_SMOOTH_TYPES } from '../../../src/map/highway-smooth';
import { RoadIndex } from '../../../src/map/road-index';
import { QUANT, roadWayOf, type WorldJson, type WorldStreet } from '../../../src/map/types';
import type { Pt } from '../../../src/world/gen/geom';
import { stripAxis } from './street';
import { closePairSeams, trimGradeCrossings } from './mark-joins';

type Strip = WorldStreet['strips'][number];
const point = (a: number[], i: number): Pt => [a.at(2 * i)! / QUANT, a.at(2 * i + 1)! / QUANT];

/** 只有同向完整道路的全部控制點依序吻合，才採用平滑後的道路軸，保留路口已裁短的標線。 */
function sameControls(axis: number[], road: number[]) {
  if (road.length <= axis.length || axis[0] !== road[0] || axis[1] !== road[1] ||
      axis.at(-2) !== road.at(-2) || axis.at(-1) !== road.at(-1)) return false;
  let j = 0;
  for (let i = 0; i < road.length; i += 2)
    if (axis[j] === road[i] && axis[j + 1] === road[i + 1]) j += 2;
  return j === axis.length;
}

/** 同一斷面切成兩條 way，偏移線在內彎會互穿。僅銜接唯一首尾重合、樣式完全相同的緩彎。 */
function joinProfiles(strips: Strip[]) {
  const ends = new Map<string, Strip[]>();
  for (const s of strips) for (const i of [0, -1]) {
    const key = point(s.pts, i).join(',');
    const group = ends.get(key) ?? [];
    group.push(s);
    ends.set(key, group);
  }
  const removed = new Set<Strip>();
  for (const s of strips) {
    if (removed.has(s) || !s.m.some((m) => m.c && !m.d)) continue;
    while (true) {
      const b = point(s.pts, -1), key = b.join(',');
      const group = ends.get(key)!;
      if (group.length !== 2) break;
      const next = group.find((t) => t !== s && !removed.has(t) && point(t.pts, 0).join(',') === key);
      if (!next || next.m.length !== s.m.length || s.m.some(({ c, d, o, w }, i) => {
        const m = next.m[i];
        return c !== m.c || d !== m.d || o !== m.o || w !== m.w;
      })) break;
      const a = point(s.pts, -2), c = point(next.pts, 1);
      const u = Math.hypot(b[0] - a[0], b[1] - a[1]), v = Math.hypot(c[0] - b[0], c[1] - b[1]);
      if (Math.min(u, v) < 2 || (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]) < 0.87 * u * v) break;
      const arc = stripAxis([a, b, c], true, 4).slice(1, -1).flat().map((q) => Math.round(q * QUANT));
      s.pts = [...s.pts.slice(0, -2), ...arc, ...next.pts.slice(2)];
      removed.add(next);
    }
  }
  return strips.filter((s) => !removed.has(s));
}

export function alignGroundMarks(json: WorldJson) {
  const st = json.street;
  if (!st) return;
  const roads = json.roads.filter((r) => !r.elev?.some((h) => h > 0) && isInterchangeRampEnabled(r.highway, r.name));
  const smooth = roads.filter((r) => HIGHWAY_SMOOTH_TYPES.has(r.highway));
  const index = new RoadIndex(roads.map(roadWayOf));
  const inside = (p: Pt) => index.near(...p).filter((h) => h.distance <= h.way.width / 2);
  const [x0, z0, x1, z1] = json.meta.bounds;
  const atEdge = ([x, z]: Pt) => x === x0 || x === x1 || z === z0 || z === z1;
  closePairSeams(st, index);
  st.strips = joinProfiles(st.strips.filter((s) => {
    if (s.m.some((m) => m.w === EDGE_W * 100)) {
      const matches = smooth.filter((r) => sameControls(s.pts, r.pts));
      if (matches.length === 1) s.pts = matches[0].pts.slice();
    }
    if (s.m.length !== 1 || s.pts.length !== 4) return true;
    const m = s.m[0], a = point(s.pts, 0), b = point(s.pts, 1);
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    // 圖界截斷的停止線，僅捨棄整段都在柏油外的殘片。
    if (m.w === STOP_W * 100 && (atEdge(a) || atEdge(b))) {
      const n = Math.max(1, Math.ceil(len / 0.25));
      for (let i = 0; i <= n; i++) if (inside([a[0] + dx * i / n, a[1] + dz * i / n]).length) return true;
      return false;
    }
    // 兩端分別落在同名反向橋面的短支路，僅在橫越橋幅時讓黃虛線退讓。
    if (!m.c || !m.d || len > 40) return true;
    const decks = (p: Pt) => inside(p).filter((h) => h.way.oneway && h.way.name.endsWith('橋') &&
      Math.abs(h.dirX * dx + h.dirZ * dz) < len * 0.5);
    const left = decks(a);
    if (!left.length) return true;
    return !decks(b).some((r) => left.some((l) => l.way.name === r.way.name && l.way.osmId !== r.way.osmId &&
      l.dirX * r.dirX + l.dirZ * r.dirZ < -0.9 && len <= l.way.width + r.way.width));
  }));
  st.strips = trimGradeCrossings(st.strips, roads, index);
  json.meta.stats.streetStrips = st.strips.length;
  json.meta.stats.streetMedians = st.medians.length;
}
