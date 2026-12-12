// R0002 11897。保留原單向道路與中央分隔，只沿太原路三段東行線右側補足 R0003 外緣。
import { QUANT, type WorldJson } from '../../../src/map/types';
import { clipPolyline, type Pt } from '../../../src/world/gen/geom';
import type { spatialIndex } from './corridors';

export const taiyuanBounds = { minX: 6580, minZ: 505, maxX: 6830, maxZ: 595 };
const axis = [66025, 5090, 68189, 5695];

export function fitTaiyuanVerge(world: WorldJson, scan: ReturnType<typeof spatialIndex>) {
  const out: NonNullable<WorldJson['verges']> = [];
  const ways = world.roads.filter(r => r.osmId === 1047453143);
  const road = ways[0];
  if (ways.length !== 1 || road.name !== '太原路三段' || !road.oneway || road.layer || road.elev ||
      road.widthFrom !== 'gov' || road.width !== 7.52 || road.sidewalk !== 8.5 ||
      road.pts.length !== axis.length || !axis.every((v, i) => road.pts[i] === v)) return out;

  const [x, z, bx, bz] = axis.map(v => v / QUANT);
  const len = Math.hypot(bx - x, bz - z), u = (bx - x) / len, v = (bz - z) / len;
  const inner = road.width / 2 + road.sidewalk;
  // 投影到沿路里程與右側偏距。使用完整外環範圍，連兩端都在帶外的穿越建物也會擋住。
  const blocked: [number, number][] = [];
  const local = (p: number[], i: number): Pt => {
    const dx = p[i] / QUANT - x, dz = p[i + 1] / QUANT - z;
    return [dx * u + dz * v, dz * u - dx * v];
  };
  for (const b of world.buildings) {
    const p = b.rings[0];
    let lo = Infinity, hi = -Infinity, near = Infinity, far = -Infinity;
    for (let i = 0; i < p.length; i += 2) {
      const [s, t] = local(p, i);
      lo = Math.min(lo, s); hi = Math.max(hi, s);
      near = Math.min(near, t); far = Math.max(far, t);
    }
    if (hi >= 0 && lo <= len && far >= inner - 0.2 && near <= inner + 3) blocked.push([lo - 0.2, hi + 0.2]);
  }
  // 保留側街的完整路幅、人行道及量化餘裕。阻擋只讓景觀斷開，不裁建物、不動車道。
  for (const r of world.roads) {
    if (r === road || r.layer || r.elev) continue;
    const pad = r.width / 2 + r.sidewalk + 0.2;
    const box = { minX: -pad, maxX: len + pad, minZ: inner - pad, maxZ: inner + 2.8 + pad };
    for (let i = 2; i < r.pts.length; i += 2) {
      const a = local(r.pts, i - 2), b = local(r.pts, i);
      if (Math.max(a[0], b[0]) < box.minX || Math.min(a[0], b[0]) > box.maxX) continue;
      const clipped = clipPolyline([a, b], box)[0];
      if (!clipped) continue;
      const left = clipped[0][0], right = clipped[1][0];
      blocked.push([Math.min(left, right) - pad, Math.max(left, right) + pad]);
    }
  }
  // 太和路口後 16 m 才開始，終點保留 4 m。只接受最近的右側外緣，遇孔洞或斷面異常就留白。
  const reach = (s: number) => {
    const edge = scan(x + u * s, z + v * s, u, v, 18, 0).find(h => h.offset > 0);
    return edge?.dir === -1 && edge.offset >= inner + 1.7 && edge.offset <= inner + 2.8 ? edge.offset : undefined;
  };
  const at = (s: number, t: number): Pt => [
    Math.round((x + u * s - v * t) * QUANT),
    Math.round((z + v * s + u * t) * QUANT),
  ];
  const steps = Math.ceil((len - 20) / 4);
  for (let i = 0; i < steps; i++) {
    const a = 16 + (len - 20) * i / steps, b = 16 + (len - 20) * (i + 1) / steps;
    if (blocked.some(([lo, hi]) => lo <= b && hi >= a)) continue;
    const l = reach(a), r = reach(b), mid = reach((a + b) / 2);
    if (!l || !r || !mid || Math.abs(l - r) > 0.25 || Math.abs(mid - (l + r) / 2) > 0.1) continue;
    // 綠帶 0.5 m 為景觀推估。外側步行鋪面預留 0.1 m，避免量化後越過測得邊界。
    const p = at(a, inner + 0.5), q = at(b, inner + 0.5);
    out.push({ green: true, ring: [at(a, inner), at(b, inner), q, p].flat() });
    out.push({ green: false, ring: [p, q, at(b, r - 0.1), at(a, l - 0.1)].flat() });
  }
  return out;
}
