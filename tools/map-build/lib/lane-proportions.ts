// 5B-1：只收回有 R0002 + R0003 證據的窄巷多餘路幅，不移軸、不增闢柏油。
// R0003 是街道外緣，不能據此辨識真實人行道。沿用 0011 的窄巷表現方式。
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Origin } from '../../../src/map/projection';
import { QUANT, type WorldRoad } from '../../../src/map/types';
import type { Pt, Rect } from '../../../src/world/gen/geom';
import { cumLength, pointAt } from '../../../src/world/gen/polyline';
import { spatialIndex, surfaceEdges } from './corridors';

interface Reference {
  id: number; name: string; nominal: number; span: number; axisError: number;
}

const median = (a: number[]) => {
  a.sort((x, y) => x - y);
  return (a[(a.length - 1) >> 1] + a[a.length >> 1]) / 2;
};
const spread = (a: number[]) => Math.max(...a) - Math.min(...a);
// 數字街／巷異寫只用來判斷證據強度，不改遊戲中的路名、路線或導航。
const laneName = (s: string) => s.replaceAll('台', '臺').replace(/([段路街道]\d+)街(?=\d+弄|$)/, '$1巷');

export function fitNarrowLane(road: WorldRoad, refs: Reference[], support: number) {
  if (road.layer || road.elev || road.ls !== undefined || road.name.endsWith('橋') || road.widthFrom === 'override' || (road.lanes ?? 1) > 1 ||
      !['service', 'living_street', 'residential', 'unclassified'].includes(road.highway) || !refs.length) return;
  // 一個 OSM way 共用一種斷面。若跨街寬不同，或只在短距離可對應，整條保留。
  if (spread(refs.map(r => r.nominal)) > 1 || spread(refs.map(r => r.span)) > 1 ||
      refs.some(r => !(r.nominal > 0 && r.nominal < 8 && r.span > 0 && r.span < 8) ||
        Math.abs(r.span - r.nominal) > 1 || r.axisError > 1)) return;
  const named = refs.every(r => r.name && laneName(road.name) === laneName(r.name));
  if (!named && (road.widthFrom !== 'default' || road.sidewalk < 1.5 || refs.some(r => r.axisError > 0.75))) return;
  if (support < (named ? 0.5 : 0.65)) return;
  const target = median(refs.map(r => r.span));
  const before = road.width + 2 * road.sidewalk;
  if (before - target < 1.25) return;
  // 保障既有單線／雙向通行。既有柏油已較窄時，保留能放得下的步道，不擴到建物。
  const floor = road.oneway ? 3.6 : 5;
  const width = Math.min(road.width, Math.max(floor, Math.round(target * 10) / 10));
  const sidewalk = target - width < 1.2 ? 0 : Math.min(road.sidewalk, Math.round((target - width) * 50) / 100);
  const after = width + sidewalk * 2;
  if (before - after < 1 || Math.abs(after - target) >= before - target) return;
  return { width, sidewalk };
}

// 5B-2：建物避讓之前，先查住宅街道整段是否套了過寬的預設步道。
// 至少兩段同名 R0002 與圖面相符。其餘段即使名義寬不同，所有量到的 R0003 仍須一致。
export function fitResidentialSidewalk(road: WorldRoad, refs: Reference[], support: number) {
  if (road.highway !== 'residential' || road.oneway || road.layer || road.elev || road.ls !== undefined ||
      road.widthFrom === 'override' || road.sidewalk < 1.5 || (road.lanes ?? 1) > 1 ||
      support < 0.7 || new Set(refs.map(r => r.id)).size < 2 ||
      refs.some(r => !r.name || laneName(r.name) !== laneName(road.name) || r.axisError > 1 ||
        r.nominal < 8 || r.nominal > 20 || r.span < 8 || r.span > 15.5) ||
      spread(refs.map(r => r.span)) > 1 || new Set(refs.filter(r => Math.abs(r.span - r.nominal) <= 1.1).map(r => r.id)).size < 2) return;
  const target = median(refs.map(r => r.span));
  if (road.width + road.sidewalk * 2 - target < 2 || target < road.width - 0.15) return;
  // 保留雙側人行空間與雙向車道。分配是遊戲假設，不能從 R0003 推得實際步道寬。
  const width = Math.min(road.width, Math.max(6, Math.round((target - 3) * 10) / 10));
  return { width, sidewalk: Math.round((target - width) * 10) / 20 };
}

type Scan = ReturnType<typeof spatialIndex>;

// 按 TM2 投影後的環向，取中心線所在的連續道路面，遇孔洞、岔口、圖邊不外推。
function section(scan: Scan, [x, z]: Pt, [ux, uz]: Pt) {
  const hits = scan(x, z, ux, uz, 10, 0);
  const right = hits.findIndex(h => h.offset >= 0);
  if (right < 1) return;
  const a = hits[right - 1], b = hits[right];
  if (a.dir !== 1 || b.dir !== -1) return;
  return { span: b.offset - a.offset, center: (b.offset + a.offset) / 2 };
}

// 再沿實際 OSM 折線每約 8 m 檢查。容許局部路口開口，但不讓窄巷中點覆蓋寬路段。
function waySupport(road: WorldRoad, scan: Scan, target: number) {
  const line: Pt[] = [];
  for (let i = 0; i < road.pts.length; i += 2) line.push([road.pts[i] / QUANT, road.pts[i + 1] / QUANT]);
  const arc = cumLength(line), len = arc.at(-1)!;
  const count = Math.max(3, Math.ceil(len / 8));
  let good = 0, wide = 0;
  for (let i = 0; i < count; i++) {
    const { p, dir } = pointAt(line, arc, (i + 0.5) * len / count);
    const sample = section(scan, p, dir);
    if (!sample || Math.abs(sample.center) > 1.25) continue;
    if (Math.abs(sample.span - target) <= 1.25) good++;
    if (sample.span > Math.max(8, target + 1.5) || (target >= 8 && sample.span < target - 1.5)) wide++;
  }
  return wide >= 2 ? 0 : good / count;
}

export function calibrateLaneProportions(roads: WorldRoad[], gov: string, origin: Origin, rect: Rect,
                                          exclude: ReadonlySet<number> = new Set()) {
  const surface = join(gov, 'shp/surface/114期末_R0003_1106.shp');
  const csv = join(gov, 'centerline-114.csv');
  const center = join(gov, 'shp/centerline/114期末_R0002_1226.shp');
  const attr = center.replace(/\.shp$/, '.dbf');
  if (![surface, csv, center, attr].every(file => existsSync(file))) return [];
  const segments = [];
  const seen = new Set<number>(), blocked = new Set(exclude);
  for (const road of roads) {
    if (seen.has(road.osmId)) blocked.add(road.osmId);
    seen.add(road.osmId);
    if (road.layer || road.elev) continue;
    const p = road.pts;
    for (let i = 2; i < p.length; i += 2) {
      segments.push({ road, x: p[i - 2] / QUANT, z: p[i - 1] / QUANT,
        dx: (p[i] - p[i - 2]) / QUANT, dz: (p[i + 1] - p[i - 1]) / QUANT });
    }
  }
  if (!segments.length) return [];
  const edges = surfaceEdges(surface, origin, rect);
  if (!edges.length) return [];
  const ways = spatialIndex(segments), boundary = spatialIndex(edges);
  const samples = new Map<WorldRoad, Reference[]>();

  const residential = new Map<WorldRoad, Reference[]>();
  const conflict = new Set(blocked);
  const d = readFileSync(center), db = readFileSync(attr);
  let cursor = 100, dbRow = db.readUInt16LE(8);
  const rowSize = db.readUInt16LE(10);
  for (const row of readFileSync(csv, 'utf8').split(/\r?\n/).slice(1)) {
    if (!row) continue;
    const rec = cursor + 8;
    cursor = rec + 2 * d.readInt32BE(cursor + 4);
    const cols = row.split(','), id = +cols[0], nominal = +cols[7];
    if (+db.toString('ascii', dbRow + 1, dbRow + 9) !== id) throw new Error('R0002 來源 ID 不相符');
    dbRow += rowSize;
    if (cols.length !== 19 || !(nominal > 0) || cols[14] !== '平面路段' || d.readInt32LE(rec + 36) !== 1) continue;
    const start = rec + 48;
    if (Math.abs(d.readDoubleLE(start) - +cols[10]) > 0.02 || Math.abs(d.readDoubleLE(start + 8) - +cols[11]) > 0.02) continue;
    const line: Pt[] = [];
    for (let i = 0, n = d.readInt32LE(rec + 40); i < n; i++) {
      line.push([d.readDoubleLE(start + i * 16) - origin.e, origin.n - d.readDoubleLE(start + i * 16 + 8)]);
    }
    const arc = cumLength(line), mid = arc.at(-1)! / 2;
    if (mid < 10) continue;
    const at = (offset: number) => pointAt(line, arc, mid + offset).p;
    const [x, z] = at(0);
    if (x <= rect.minX + 70 || x >= rect.maxX - 70 || z <= rect.minZ + 70 || z >= rect.maxZ - 70) continue;
    const [ax, az] = at(-9), [bx, bz] = at(9);
    const length = Math.hypot(bx - ax, bz - az);
    if (length < 17.95) continue;
    const dir: Pt = [(bx - ax) / length, (bz - az) / length];
    if (nominal >= 8 || +cols[15] > 1 || +cols[16] > 1) {
      for (const { road } of ways(x, z, ...dir, nominal / 2 + 0.5, 0.97)) {
        blocked.add(road!.osmId);
        if (nominal > 20 || +cols[15] > 1 || +cols[16] > 1) conflict.add(road!.osmId);
      }
      if (nominal > 20 || +cols[15] > 1 || +cols[16] > 1) continue;
    }
    if (mid < 20) continue;
    const observations = [-6, 0, 6].map(ds => {
      const p = at(ds), hits = ways(...p, ...dir, 5, 0.97);
      if (hits.length !== 1 || Math.abs(hits[0].offset) > 1 || !hits[0].road) return;
      const ref = section(boundary, p, dir);
      if (!ref || Math.abs(ref.center) > 1) return;
      return { road: hits[0].road, span: ref.span,
        error: Math.max(Math.abs(hits[0].offset), Math.abs(hits[0].offset - ref.center)) };
    });
    const [a, b, c] = observations;
    if (!a || !b || !c || a.road !== b.road || a.road !== c.road || spread([a.span, b.span, c.span]) > 1.5) continue;
    const group = nominal >= 8 ? residential : samples;
    const refs = group.get(a.road) ?? [];
    refs.push({ id, name: cols[2] + cols[4] + cols[5], nominal, span: median([a.span, b.span, c.span]),
      axisError: Math.max(a.error, b.error, c.error) });
    group.set(a.road, refs);
  }
  const audit = [];
  for (const [road, refs] of [...samples, ...residential]) {
    const wider = residential.has(road);
    if (wider ? (conflict.has(road.osmId) || samples.has(road) ||
      road.highway !== 'residential' || refs.length < 2) : blocked.has(road.osmId)) continue;
    const support = waySupport(road, boundary, median(refs.map(r => r.span)));
    const after = (wider ? fitResidentialSidewalk : fitNarrowLane)(road, refs, support);
    if (!after) continue;
    const before = { width: road.width, sidewalk: road.sidewalk, widthFrom: road.widthFrom };
    audit.push({ osmId: road.osmId, name: road.name, before, after, refs, support });
    Object.assign(road, after);
    road.widthFrom = 'gov';
  }
  return audit;
}
