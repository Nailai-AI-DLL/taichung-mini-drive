// 建物投影只代表建築輪廓。道路的有限線段 + 端帽做差集，不從剩餘空間推估地籍或土地用途。
import { difference, setPrecision } from 'polyclip-ts';
import { QUANT } from '../../../src/map/types';
import { cleanRing, pointInPolygon, signedArea, type Pt } from '../../../src/world/gen/geom';
import { ELEVATED_ROAD_CFG } from '../../../src/world/gen/elevated-road';
import { GOV_MIN_AREA } from './gov-buildings';

export const ROAD_CLEAR_MARGIN = 0.3;
export const ROAD_CLEAR_MIN_KEEP = 0.4;

export interface ClearRoad {
  id?: number;
  pts: Pt[];
  width: number;
  sidewalk?: number;
  /** 實際通過分段校正的地面道路。 */
  profiled?: boolean;
  highway: string;
  bridge?: boolean;
  /** 已配對市府路軸的地面巷道段，允許局部避讓，保留其他穿樓通道。 */
  surveyed?: ReadonlySet<number>;
  /** 同 pts 的相對地面高度，公尺。只有 bridge 標籤時，仍按地面道路處理。 */
  elev?: number[];
  /** 目前未開放、可切換啟用的道路，保留未來行車所需空間並另記原因。 */
  reserved?: boolean;
}

export interface ClearResult {
  ring: Pt[];
  holes: Pt[][];
  /** 依淨面積遞減，主體外的各塊都帶自己的內院。 */
  extra: Pt[][][];
  status: 'ok' | 'clipped' | 'removed' | 'through-service';
  reason?: 'centreline' | 'service' | 'small-remainder' | 'clearance' | 'topology' | 'degenerate';
  roadIds?: number[];
  recoveredCorner?: boolean;
  under?: number[];
  reserved?: number[];
}

interface Segment {
  a: Pt;
  b: Pt;
  id?: number;
  radius: number;
  service: boolean;
  surveyed?: boolean;
  capsule?: Pt[];
  frontage?: Segment;
  lowerDeck: number;
  reserved?: boolean;
  raised: boolean;
}

export function netArea(rings: Pt[][]) {
  return rings.reduce((s, r, i) => s + (i === 0 ? 1 : -1) * Math.abs(signedArea(r)), 0);
}

function orient(a: Pt, b: Pt, p: Pt) {
  return (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
}

function crosses(a: Pt, b: Pt, c: Pt, d: Pt) {
  return orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0;
}

function dist2(p: Pt, a: Pt, b: Pt) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
  const x = a[0] + t * dx - p[0], z = a[1] + t * dz - p[1];
  return x * x + z * z;
}

function intersect(a: Pt, b: Pt, c: Pt, d: Pt) {
  return crosses(a, b, c, d) || dist2(a, c, d) < 1e-12 || dist2(b, c, d) < 1e-12 ||
    dist2(c, a, b) < 1e-12 || dist2(d, a, b) < 1e-12;
}

/** 量化後再驗，每一個中庭都要嚴格在外環內，不能與其他中庭相交、相切或互相包含。 */
export function validFootprint(rings: Pt[][]): boolean {
  for (let k = 0; k < rings.length; k++) {
    const r = rings[k];
    if (r.length < 3 || Math.abs(signedArea(r)) < 1e-6) return false;
    for (let i = 0; i < r.length; i++) {
      const a = r[i], b = r[(i + 1) % r.length];
      for (let j = i + 2; j < r.length; j++) {
        if (i === 0 && j === r.length - 1) continue;
        if (intersect(a, b, r[j], r[(j + 1) % r.length])) return false;
      }
    }
    for (let j = 0; j < k; j++) {
      const q = rings[j];
      if (pointInPolygon(r[0], q) !== (j === 0) || pointInPolygon(q[0], r)) return false;
      if (r.some((a, i) => q.some((b, h) => intersect(a, r[(i + 1) % r.length], b, q[(h + 1) % q.length])))) return false;
    }
  }
  return rings.length > 0;
}

// 外切正多邊形端帽，偏差至多半個量化單位。直邊由兩段圓弧的端點直接連接。
// 無限直線截斷會切掉端點後方整翼，尤其在短巷口和歪斜的長形建物。
function capsule(s: Segment): Pt[] {
  if (s.capsule) return s.capsule;
  const n = Math.max(6, Math.ceil(Math.PI / (2 * Math.acos(s.radius / (s.radius + 0.5 / QUANT)))));
  const step = Math.PI / n;
  const r = s.radius / Math.cos(step / 2);
  const start = Math.atan2(s.b[1] - s.a[1], s.b[0] - s.a[0]) - Math.PI / 2;
  const ring: Pt[] = [];
  for (let i = 0; i < n * 2; i++) {
    const p = i < n ? s.b : s.a;
    const angle = start + (i + 0.5) * step;
    ring.push([p[0] + r * Math.cos(angle), p[1] + r * Math.sin(angle)]);
  }
  return (s.capsule = ring);
}

function candidates(roads: ClearRoad[]) {
  const cell = 50;
  const grid = new Map<string, Segment[]>();
  function visit(x0: number, z0: number, x1: number, z1: number, fn: (key: string) => void) {
    for (let x = Math.floor(x0 / cell); x <= Math.floor(x1 / cell); x++)
      for (let z = Math.floor(z0 / cell); z <= Math.floor(z1 / cell); z++) fn(x + ',' + z);
  }
  for (const road of roads) {
    const radius = road.width / 2 + (road.sidewalk ?? 0) + ROAD_CLEAR_MARGIN;
    for (let i = 1; i < road.pts.length; i++) {
      const a = road.pts[i - 1], b = road.pts[i];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 1e-6) continue;
      // 保守取兩端低點，底板另留 1 m 給橋軸與建築基準面的局部地形差。無高程的一律不豁免。
      const lowerDeck = Math.min(road.elev?.[i - 1] ?? 0, road.elev?.[i] ?? 0) - ELEVATED_ROAD_CFG.slabDepth - 1;
      const seg: Segment = { a, b, radius, raised: !!road.bridge || !!road.elev, service: road.highway === 'service', surveyed: road.surveyed?.has(i-1), id: road.id, lowerDeck, reserved: road.reserved };
      // 有完整步道的校正街廓：市府建物外緣僅需再留 16 cm 給格網捨入。
      // 即使量化到最近的 0.1 m 格點，仍保留至少 8 cm 淨距。兩個端帽快取分開。
      if (road.profiled && (road.sidewalk ?? 0) >= 1.5 && !seg.service && !seg.reserved && !seg.raised) {
        seg.frontage = { ...seg, radius: radius - ROAD_CLEAR_MARGIN + 0.16 };
      }
      visit(Math.min(a[0], b[0]) - radius, Math.min(a[1], b[1]) - radius,
        Math.max(a[0], b[0]) + radius, Math.max(a[1], b[1]) + radius, (key) => {
          let group = grid.get(key);
          if (!group) grid.set(key, (group = []));
          group.push(seg);
        });
    }
  }
  return (ring: Pt[]) => {
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (const [x, z] of ring) {
      x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z);
    }
    const out = new Set<Segment>();
    visit(x0, z0, x1, z1, (key) => { for (const s of grid.get(key) ?? []) out.add(s); });
    return out;
  };
}

// 線段到多邊形的最短距離在端點、頂點或交點上取得，不再每公尺離散抽樣。
function contact({ a, b, radius }: Segment, rings: Pt[][]): 'cross' | 'near' | undefined {
  const inside = (p: Pt) => pointInPolygon(p, rings[0]) && !rings.some((r, i) => i > 0 && pointInPolygon(p, r));
  if (inside(a) || inside(b)) return 'cross';
  const limit = (radius - 0.5 / QUANT) ** 2;
  let hit = false;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const c = ring[i], d = ring[(i + 1) % ring.length];
      if (crosses(a, b, c, d)) return 'cross';
      if (!hit && (dist2(c, a, b) < limit || dist2(a, c, d) < limit || dist2(b, c, d) < limit)) hit = true;
    }
  }
  return hit ? 'near' : undefined;
}

function snapped(ring: Pt[]) {
  return cleanRing(ring.map(([x, z]) => [Math.round(x * QUANT) / QUANT, Math.round(z * QUANT) / QUANT]));
}

// 同一個端點有多個方向的圓帽相切，浮點交點偶爾無法閉環。只在這種情況以微米容差重跑，
// 仍不閉合就明確中止，避免無聲地保留穿越道路的量體。polyclip 的精度開關是全域的，必須還原。
function subtract(outer: Pt[], holes: Pt[][]) {
  const subtractors = holes.map((r) => [r]);
  try {
    return difference([outer], ...subtractors);
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes('Unable to complete output ring')) throw error;
    try {
      setPrecision(1e-6);
      return difference([outer], ...subtractors);
    } finally {
      setPrecision();
    }
  }
}

// 若兩界只在一個格點相切，外環與內院不能共用同一個頂點。
// 只在接觸點挖開一格半徑的缺口，不平移整個中庭，也不靠覆蓋整個孔洞補面。
function pinches(rings: Pt[][]) {
  const patches: Pt[][] = [];
  for (let i = 0; i < rings.length; i++) {
    const ring = rings[i];
    for (let j = 0; j < ring.length; j++) {
      const p = ring[j];
      const touching = rings.some((r, k) => r.some((a, n) => {
        const next = (n + 1) % r.length;
        if (i === k && (n === j || next === j)) return false;
        return dist2(p, a, r[next]) < 1e-12;
      }));
      if (touching) {
        const [x, z] = p, d = 1 / QUANT;
        patches.push([[x - d, z - d], [x + d, z - d], [x + d, z + d], [x - d, z + d]]);
      }
    }
  }
  return patches;
}

// 個別扣掉內院，原本超出外牆的洞會變成凹口。最終重查十分之一公尺格網，避免小縫量化後自交。
function normalize(parts: Pt[][][], attempts = 2): Pt[][][] {
  const result: Pt[][][] = [];
  for (const part of parts) {
    const rings = part.map(snapped).filter((r, i) => i === 0 || (r.length >= 3 && Math.abs(signedArea(r)) > 1e-6));
    if (rings[0].length < 3) continue;
    if (validFootprint(rings)) result.push(rings);
    else if (attempts > 0) result.push(...normalize(subtract(rings[0], [...rings.slice(1), ...pinches(rings)]), attempts - 1));
    else throw new Error('建物量化後仍有相切或自交，請檢查 ' + JSON.stringify(rings));
  }
  return result;
}

export function clearBuildingsOffRoads(
  rings: Pt[][], roads: ClearRoad[], courtyards: Pt[][][] = [], tops: number[] = [], surveyedBuildings: boolean[] = [],
): ClearResult[] {
  const nearby = candidates(roads);
  return rings.map((ring, i): ClearResult => {
    const holes = courtyards[i] ?? [];
    const source = [ring, ...holes];
    const result: ClearResult = { ring, holes, extra: [], status: 'ok' };
    const hits: Segment[] = [];
    let throughService = false, through = false;
    for (const segment of nearby(ring)) {
      const s = surveyedBuildings[i] && segment.frontage ? segment.frontage : segment;
      const hit = contact(s, source);
      if (!hit) continue;
      if (s.lowerDeck > (tops[i] ?? Infinity)) {
        if (s.id !== undefined && !result.under?.includes(s.id)) (result.under ??= []).push(s.id);
        continue;
      }
      if (s.reserved && s.id !== undefined && !result.reserved?.includes(s.id)) (result.reserved ??= []).push(s.id);
      hits.push(s);
      if (hit === 'cross' && !s.surveyed) {
        if (s.service) throughService = true;
        else through = true;
      }
    }
    if (hits.length) result.roadIds = [...new Set(hits.flatMap((s) => s.id ?? []))].sort((a, b) => a - b);
    // 市府實測外框只被平面道路擦角時先做完整差集。橋、匝道與穿樓通道不套用。
    if (through && (!surveyedBuildings[i] || throughService || hits.some(s => s.raised || s.reserved)))
      return { ...result, status: 'removed', reason: 'centreline' };
    const cuts = hits.filter((s) => !throughService || !s.service || s.surveyed);
    const valid = validFootprint(source);
    if (through && !valid) return { ...result, status: 'removed', reason: 'centreline' };
    if (!cuts.length && valid) {
      return throughService ? { ...result, status: 'through-service', reason: 'service' } : result;
    }
    if (ring.length < 3) return { ...result, status: 'removed', reason: 'degenerate' };
    const diff = subtract(ring, [...holes.filter((h) => h.length >= 3), ...cuts.map(capsule)]);
    const parts = normalize(diff).sort((a, b) => netArea(b) - netArea(a) || a[0][0][0] - b[0][0][0] || a[0][0][1] - b[0][0][1]);
    // 保留小型既有建築。只有斷開來的附屬碎片才沿用市府圖層的小面積門檻。
    const kept = parts.filter((p, j) => j === 0 || netArea(p) >= GOV_MIN_AREA);
    if (through) {
      // 不合併被道路切開的兩棟。僅接回單一完整主體，至少保有原淨面積的七成。
      if (kept.length !== 1 || netArea(kept[0]) < Math.max(GOV_MIN_AREA, 0.7 * netArea(source)) ||
          cuts.some(s => contact(s, kept[0]) === 'cross')) {
        return { ...result, status: 'removed', reason: 'centreline' };
      }
      result.recoveredCorner = true;
    }
    if (!kept.length || kept.reduce((sum, p) => sum + netArea(p), 0) < netArea(source) * ROAD_CLEAR_MIN_KEEP) {
      return { ...result, status: 'removed', reason: valid ? 'small-remainder' : 'degenerate' };
    }
    return {
      ...result, ring: kept[0][0], holes: kept[0].slice(1), extra: kept.slice(1),
      status: throughService && !cuts.length ? 'through-service' : 'clipped',
      reason: cuts.length ? 'clearance' : 'topology',
    };
  });
}
