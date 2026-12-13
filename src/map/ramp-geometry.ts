// 在分格前修順已通過原始線形核對的台 74 匝道。只寫入解碼後的 RoadWay，
// 避免渲染、碰撞、路線定位和 NPC 各自使用不同的中心線或縱坡。
import { rampChains, type RampLayout } from './ramp-plans';
import { RoadIndex } from './road-index';
import type { RoadWay } from './types';

interface Station {
  x: number;
  z: number;
  y: number;
  s: number;
}
const distance = (a: Station, b: Station) => Math.hypot(a.x - b.x, a.z - b.z);
function blend(zero: number, full: number, x: number) {
  const t = Math.min(1, Math.max(0, (x - zero) / (full - zero)));
  return t * t * (3 - 2 * t);
}
function measure(p: Station[]) {
  p[0].s = 0;
  for (let i = 1; i < p.length; i++) p[i].s = p[i - 1].s + distance(p[i], p[i - 1]);
  return p.at(-1)!.s;
}

// 崇德東向接主線時斜跨護欄的夾角較大。縮短最後 55 m 的檢查單位，避免提前切掉整段護欄。
function refineExit(r: RoadWay) {
  const p = r.points,
    e = r.elev!;
  let s = 0;
  for (let i = e.length - 1; i > 0 && s < 55; i--) {
    const dx = p[i * 2] - p[i * 2 - 2],
      dz = p[i * 2 + 1] - p[i * 2 - 1];
    const length = Math.hypot(dx, dz);
    s += length;
    const n = Math.ceil(length / 1.25),
      y = e[i - 1],
      h = e[i] - y;
    for (let j = n - 1; j > 0; j--) {
      p.splice(i * 2, 0, p[i * 2 - 2] + (dx * j) / n, p[i * 2 - 1] + (dz * j) / n);
      e.splice(i, 0, y + (h * j) / n);
    }
  }
}

// 按不等距折點的里程內插，邊界漸退。每輪保留原鏈兩端，接縫兩側共用同一點。
function smooth(p: Station[], center: number, radius: number, passes: number) {
  const s = p[center].s;
  for (let k = 0; k < passes; k++) {
    const next = p.map((q, i) => {
      if (!i || i === p.length - 1 || Math.abs(q.s - s) > radius) return q;
      const a = p[i - 1],
        b = p[i + 1],
        w = 0.5 * blend(radius, 0, Math.abs(q.s - s));
      const t = (q.s - a.s) / (b.s - a.s);
      return { ...q, x: q.x + w * (a.x + t * (b.x - a.x) - q.x), z: q.z + w * (a.z + t * (b.z - a.z) - q.z) };
    });
    p.splice(0, p.length, ...next);
  }
}

// 遇到短折返，沿前後兩點連線重排局部站位。未列入計畫的髮夾彎不做這個處理。
function repairKink(pts: Station[]) {
  for (let i = 1; i < pts.length - 2; i++) {
    const [a, p, q, b] = pts.slice(i - 1, i + 3);
    const d = distance(a, b);
    if (d < 0.01 || distance(p, q) >= 3 || (q.x - p.x) * (b.x - a.x) + (q.z - p.z) * (b.z - a.z) >= 0) continue;
    const x = (p.x + q.x) / 2,
      z = (p.z + q.z) / 2;
    const u = (b.x - a.x) / d,
      v = (b.z - a.z) / d;
    p.x = x - u * 2;
    p.z = z - v * 2;
    q.x = x + u * 2;
    q.z = z + v * 2;
    measure(pts);
    smooth(pts, i, 24, 2);
  }
}

function tangent(p: Station[], r: RoadWay, enter: boolean, len: number) {
  const a = enter ? p[0] : p.at(-1)!;
  for (let i = 0; i < r.points.length; i += 2) {
    if (Math.hypot(a.x - r.points[i], a.z - r.points[i + 1]) > 0.001) continue;
    const j = i + (enter ? -2 : 2);
    if (j < 0 || j >= r.points.length) continue;
    const dx = a.x - r.points[j],
      dz = a.z - r.points[j + 1],
      d = Math.hypot(dx, dz);
    if (d < 0.001) continue;
    for (const q of p) {
      const s = Math.abs(q.s - a.s);
      if (!s || s >= len) continue;
      const w = blend(len, 0, s);
      q.x += w * (a.x + (s * dx) / d - q.x);
      q.z += w * (a.z + (s * dz) / d - q.z);
    }
    return;
  }
}

function mainline(pts: Station[], layout: RampLayout, mains: RoadIndex, length: number, width: number) {
  if (!layout.match && !layout.separate) return;
  const matches = pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)],
      b = pts[Math.min(pts.length - 1, i + 1)],
      d = distance(a, b);
    const near = mains
      .near(p.x, p.z)
      .filter((h) => h.dirX * (b.x - a.x) + h.dirZ * (b.z - a.z) > 0.72 * d)
      .sort((a, b) => a.distance - b.distance || a.way.osmId - b.way.osmId)[0];
    if (!near) return;
    const { dirX, dirZ } = near;
    const lat = (near.x - p.x) * dirZ - (near.z - p.z) * dirX;
    return { dirX, dirZ, lat, height: near.y, span: (near.way.width + width) / 2 };
  });
  if (layout.match) {
    const [end, full, zero] = layout.match;
    pts.forEach((p, i) => {
      const h = matches[i];
      if (h && i && i !== pts.length - 1)
        p.y += blend(zero, full, end === 'from' ? p.s : length - p.s) * (h.height - p.y);
    });
  }
  if (!layout.separate) return;
  // 兩層都需要內外側翼板與護欄時，預留 1.1 m。以距離漸退，避免逐站避讓造成蛇行。
  const shifts = pts.map((p, i) => {
    const h = matches[i];
    if (!h || h.lat < 3 || h.height - p.y < 0.05 || h.height - p.y > 4.8) return 0;
    return Math.max(0, Math.min(4.85, h.span + 1.1 - h.lat));
  });
  for (let i = 1; i < pts.length - 1; i++) {
    const h = matches[i],
      p = pts[i];
    if (!h) continue;
    let amount = 0;
    for (let j = i; j >= 0 && p.s - pts[j].s < 65; j--)
      amount = Math.max(amount, shifts[j] * blend(65, 0, p.s - pts[j].s));
    for (let j = i + 1; j < pts.length && pts[j].s - p.s < 65; j++)
      amount = Math.max(amount, shifts[j] * blend(65, 0, pts[j].s - p.s));
    amount *= blend(0, 59, Math.min(p.s, length - p.s));
    if (layout.taper) amount *= blend(...layout.taper, length - p.s);
    if (amount > 0.001) {
      p.x -= h.dirZ * amount;
      p.z += h.dirX * amount;
    }
  }
}

function groundEnd(pts: Station[], layout: RampLayout, length: number) {
  if (!layout.level && !layout.offset) return;
  const rising = pts[0].y < 1;
  const shifts = pts.map((p, i) => {
    const s = rising ? p.s : length - p.s;
    if (s > 300 || !i || i === pts.length - 1) return;
    if (layout.level) {
      // 拋物線接入 5.5% 坡段，前 15 m 緩起坡，實際世界高度仍由 fitBridgeGrades 檢查。
      const t = Math.max(0, s - layout.level);
      p.y = Math.min(p.y, 0.055 * (t < 15 ? (t * t) / 30 : t - 7.5));
    }
    if (!layout.offset) return;
    const [right, at, until, returnAt] = layout.offset;
    if (s > returnAt) return;
    const u = pts[i - 1],
      v = pts[i + 1],
      d = distance(u, v);
    if (d < 0.001) return;
    const shift = (right * blend(0, at, s) * blend(returnAt, until, s)) / d;
    return { x: p.x - shift * (v.z - u.z), z: p.z + shift * (v.x - u.x) };
  });
  shifts.forEach((d, i) => {
    if (d) Object.assign(pts[i], d);
  });
}

const reviewed = new Set(rampChains.flatMap((c) => [c.from, ...c.ids, c.to]));
export function conditionRamps(roads: readonly RoadWay[]) {
  const byId = new Map(roads.filter((r) => reviewed.has(r.osmId)).map((r) => [r.osmId, r]));
  if (!byId.size) return;
  const mains = new RoadIndex(roads.filter((r) => r.highway === 'trunk' && r.elev));
  for (const { ids, from, to, layout } of rampChains) {
    if (!layout || !byId.has(from) || !byId.has(to)) continue;
    const rows = ids.map((id) => byId.get(id)!);
    if (rows.some((r) => !r?.elev)) continue;
    if (layout.refineExit) refineExit(rows.at(-1)!);
    const starts: number[] = [],
      pts: Station[] = [];
    for (const r of rows) {
      starts.push(Math.max(0, pts.length - 1));
      for (let i = pts.length ? 1 : 0; i < r.elev!.length; i++)
        pts.push({ x: r.points[2 * i], z: r.points[2 * i + 1], y: r.elev![i], s: 0 });
    }
    measure(pts);
    if (layout.reverseKink) repairKink(pts);
    if (layout.join) {
      smooth(pts, starts[layout.join], 41, 22);
      measure(pts);
    }
    if (layout.departure) tangent(pts, byId.get(to)!, false, layout.departure);
    if (layout.approach) tangent(pts, byId.get(from)!, true, layout.approach);
    const length = measure(pts);
    mainline(pts, layout, mains, length, rows[0].width);
    groundEnd(pts, layout, length);
    // 公分格共用座標，避免相鄰段在同一接點各自捨入。
    rows.forEach((r, j) => {
      for (let i = 0; i < r.elev!.length; i++) {
        const p = pts[starts[j] + i];
        r.points[i * 2] = Math.round(p.x * 100) / 100;
        r.points[i * 2 + 1] = Math.round(p.z * 100) / 100;
        r.elev![i] = p.y;
      }
    });
  }
}
