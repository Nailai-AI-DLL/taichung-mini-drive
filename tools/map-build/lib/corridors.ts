// R0002 的路寬是整條街的外緣距離。R0003 只用於定位外緣，不能直接當成柏油面。
// 僅在同名、同層、兩個方向均匹配時校正。每個 way 採多站中位數，保留路網節點。
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import Flatbush from 'flatbush';
import type { Origin } from '../../../src/map/projection';
import { QUANT, type WorldRoad } from '../../../src/map/types';
import type { Rect } from '../../../src/world/gen/geom';

interface Segment {
  x: number; z: number; dx: number; dz: number;
  road?: WorldRoad;
}

export function spatialIndex(edges: Segment[]) {
  const index = new Flatbush(edges.length);
  for (const { x, z, dx, dz } of edges) {
    index.add(Math.min(x, x + dx), Math.min(z, z + dz), Math.max(x, x + dx), Math.max(z, z + dz));
  }
  index.finish();
  // 以斷面法向為量距軸。半開線段避免端點交會算兩次。
  return (x: number, z: number, ux: number, uz: number, radius: number, cosine: number) => {
    const hits: { offset: number; dir: number; road?: WorldRoad }[] = [];
    const rx = Math.abs(uz * radius), rz = Math.abs(ux * radius);
    for (const i of index.search(x - rx, z - rz, x + rx, z + rz)) {
      const e = edges[i];
      const along = e.dx * ux + e.dz * uz;
      if (!along || Math.abs(along) < cosine * Math.hypot(e.dx, e.dz)) continue;
      const t = ((x - e.x) * ux + (z - e.z) * uz) / along;
      if (t < 0 || t >= 1) continue;
      const offset = (e.z + e.dz * t - z) * ux - (e.x + e.dx * t - x) * uz;
      if (Math.abs(offset) <= radius) hits.push({ offset, dir: Math.sign(along), road: e.road });
    }
    return hits.sort((a, b) => a.offset - b.offset);
  };
}

export function surfaceEdges(file: string, { e, n }: Origin, rect: Rect) {
  const d = readFileSync(file);
  if (d.readInt32LE(108) !== 15 || d.length !== 108 + d.readInt32BE(104) * 2)
    throw new Error('R0003 預期為單筆 PolygonZ');
  const rings = d.readInt32LE(144), count = d.readInt32LE(148), start = 152 + 4 * rings;
  const edges: Segment[] = [];
  for (let j = 0; j < rings; j++) {
    const end = j + 1 === rings ? count : d.readInt32LE(156 + j * 4);
    let x = 0, z = 0;
    const first = d.readInt32LE(152 + j * 4);
    for (let i = first; i < end; i++) {
      const u = d.readDoubleLE(start + i * 16) - e, v = n - d.readDoubleLE(start + i * 16 + 8);
      if (i > first && Math.max(u, x) >= rect.minX && Math.min(u, x) <= rect.maxX &&
          Math.max(v, z) >= rect.minZ && Math.min(v, z) <= rect.maxZ) {
        edges.push({ x, z, dx: u - x, dz: v - z });
      }
      x = u;
      z = v;
    }
  }
  return edges;
}

const cm = (v: number) => Math.round(v * 100) / 100;
const median = (sorted: number[]) => (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2;

/** 外側先調人行道，空間不足時才收窄柏油。車道寬、既有最窄路面及單次調幅均有下限。 */
export function fitSection(r: Pick<WorldRoad, 'width' | 'sidewalk' | 'lanes'>, outer: number, inner: number) {
  const floor = Math.min(r.width, Math.max(3.2, (r.lanes ?? 1) * 2.8 + 0.4, 0.62 * r.width));
  const width = cm(Math.max(floor, Math.min(r.width, 2 * (outer - 1.5), 2 * inner)));
  const sidewalk = cm(Math.min(6, Math.max(1, outer - width / 2)));
  return { width, sidewalk };
}

/** 多幅道路不可把同一欄「每向總數」各套到快車道和慢車道。只有重複套用時才拆。 */
export function splitDirectionalLanes(total: number, innerWidth: number, outerWidth: number) {
  const inner = Math.min(total - 1, Math.max(1, Math.round(total * innerWidth / (innerWidth + outerWidth))));
  return [inner, total - inner] as const;
}

/**
 * 市區分向道路在 OSM 也可能屬 residential。若有多個穩定市府斷面，改用車道
 * 數及中央保留空間限制寬度，避免窄路預設值塞入兩線，或每個方向各分掉全幅。
 */
export function fitLocalCarriageway(road: Pick<WorldRoad, 'lanes' | 'width' | 'sidewalk'>, outer: number, inner: number) {
  const lanes = road.lanes ?? 1;
  const room = Math.min(2 * (outer - 1.5), 2 * inner);
  const minWidth = lanes * 2.8 + 0.4;
  const expand = road.width < minWidth && room >= minWidth;
  // 分向中心距很大時，外側界線不足以單獨判斷內側路緣。限制單次縮幅。
  const floor = Math.min(road.width, Math.max(minWidth, (lanes > 1 ? 0.6 : 0.45) * road.width));
  const width = cm(expand ? Math.min(room, lanes * 3.3 + 0.6) : Math.max(floor, Math.min(road.width, room)));
  return {width, sidewalk: cm(Math.min(6, Math.max(1, outer - width / 2)))};
}

// 跨橋時 OSM 可能改用橋名，或對向兩幅在不同位置換段。僅接受同名道路的
// 相鄰段、同一詞幹的編號橋。須另外通過雙向配對、平行度、路緣及多站檢查。
export function sameBoulevard(name: string, reference: string) {
  if (name === reference) return true;
  const stem = reference.match(/^(.{2,}?)(路|街|大道)([一二三四五六七八九十])段$/);
  if (!stem) return false;
  const bridge = name.match(/^(.{2,}?)[一二三四五六七八九十]+號橋$/);
  if (bridge) return bridge[1] === stem[1];
  const sections = '一二三四五六七八九十';
  return name.slice(0, -2) === stem[1] + stem[2] && name.endsWith('段') && sections.includes(name.at(-2)!) &&
    Math.abs(sections.indexOf(stem[3]) - sections.indexOf(name.at(-2)!)) === 1;
}

/** 寬路的外側步道與緩衝空間。先補足明顯不足的車道寬，再匹配外緣，不跨越對向中心。 */
export function fitBoulevard(road: Pick<WorldRoad, 'lanes' | 'width'>, outer: number, inner: number,
                             initial: { width: number; sidewalk: number }) {
  const lanes = road.lanes ?? 0;
  const room = Math.min(2 * (outer - 1.5), 2 * inner);
  const width = lanes >= 2 && initial.width < lanes * 2.8 && room >= lanes * 2.8
    ? cm(Math.min(room, lanes * 3.3 + 0.4)) : initial.width;
  return { width, sidewalk: cm(Math.min(8.5, Math.max(1, outer - width / 2))) };
}

type Observation = { span: number; id: number; at: number; outer: number; inner: number; outside: boolean; lanes?: number };
export function calibrateCorridors(roads: WorldRoad[], gov: string, origin: Origin, rect: Rect,
  observe?: (osmId: number, count: number, iqr: number) => void) {
  const surface = join(gov, 'shp/surface/114期末_R0003_1106.shp');
  const csv = join(gov, 'centerline-114.csv');
  const center = join(gov, 'shp/centerline/114期末_R0002_1226.shp');
  if (!existsSync(surface) || !existsSync(csv) || !existsSync(center)) {
    console.warn('缺少 R0002 或 R0003，保留原始斷面');
    return [];
  }
  const segments: Segment[] = [];
  for (const road of roads) {
    if (!road.oneway || !road.name || road.layer || road.elev || !road.sidewalk ||
        !['primary', 'secondary', 'tertiary', 'unclassified', 'residential'].includes(road.highway)) continue;
    const p = road.pts;
    for (let i = 2; i < p.length; i += 2) {
      segments.push({ road, x: p[i - 2] / QUANT, z: p[i - 1] / QUANT,
        dx: (p[i] - p[i - 2]) / QUANT, dz: (p[i + 1] - p[i - 1]) / QUANT });
    }
  }
  if (!segments.length) return [];
  const waysAt = spatialIndex(segments);
  const edgesAt = spatialIndex(surfaceEdges(surface, origin, rect));
  const samples = new Map<WorldRoad, Observation[]>();
  const wide = new Map<WorldRoad, Observation[]>();
  const d = readFileSync(center);
  const db = readFileSync(center.replace(/\.shp$/, '.dbf'));
  const rowSize = db.readUInt16LE(10);
  let dbRow = db.readUInt16LE(8);
  let offsetBytes = 100;
  for (const row of readFileSync(csv, 'utf8').split(/\r?\n/).slice(1)) {
    if (!row) continue;
    const rec = offsetBytes + 8;
    offsetBytes = rec + 2 * d.readInt32BE(offsetBytes + 4);
    const cols = row.split(',');
    if (+db.toString('ascii', dbRow + 1, dbRow + 9) !== +cols[0]) throw new Error('R0002 來源 ID 不相符');
    dbRow += rowSize;
    const width = Number(cols[7]);
    if (cols.length !== 19 || !cols[2] || cols[4] || cols[5] || !(width >= 20 && width <= 90) || cols[14] !== '平面路段') continue;
    if (d.readInt32LE(rec + 36) !== 1) continue;
    const p = rec + 48;
    if (Math.abs(d.readDoubleLE(p) - +cols[10]) > 0.02 || Math.abs(d.readDoubleLE(p + 8) - +cols[11]) > 0.02)
      continue; // 屬性起點與幾何不符，略過此筆
    const count = d.readInt32LE(rec + 40);
    const arc = [0];
    const xp = (i: number) => d.readDoubleLE(p + i * 16) - origin.e;
    const zp = (i: number) => origin.n - d.readDoubleLE(p + i * 16 + 8);
    for (let i = 1; i < count; i++) arc.push(arc[i - 1] + Math.hypot(xp(i) - xp(i - 1), zp(i) - zp(i - 1)));
    const len = arc[count - 1];
    if (len < 32) continue;
    const point = (at: number) => {
      let j = 1;
      while (arc[j] < at) j++;
      const t = (at - arc[j - 1]) / (arc[j] - arc[j - 1]);
      return [xp(j - 1) * (1 - t) + xp(j) * t, zp(j - 1) * (1 - t) + zp(j) * t];
    };
    const steps = Math.floor((len / 2 - 10) / 8);
    for (let i = -steps; i <= steps; i++) {
      const s = len / 2 + i * 8, [x, z] = point(s);
      const [ax, az] = point(s - 8), [bx, bz] = point(s + 8);
      const span = Math.hypot(bx - ax, bz - az);
      if (span < 15.95) continue;
      const ux = (bx - ax) / span, uz = (bz - az) / span;
      if (x < rect.minX || x > rect.maxX || z < rect.minZ || z > rect.maxZ) continue;
      const near = waysAt(x, z, ux, uz, width * 0.55, 0.97);
      let candidates = near.filter(h => h.road?.name === cols[2]);
      if (width >= 40 && cols[17] === '雙' && candidates.length < 2) {
        const paired = near.filter(h => sameBoulevard(h.road!.name, cols[2]));
        if (paired.some(h => h.road!.name === cols[2]) || paired.every(h => h.road!.name === paired[0].road!.name))
          candidates = paired;
      }
      // 分開取樣。部分巷道與幹道同名，不能挪用已配對的幹道外緣或改變快慢車道分配。
      const main = candidates.filter(h => h.road!.highway !== 'residential');
      const locals = candidates.filter(h => h.road!.highway === 'residential');
      for (const hits of [main, locals]) {
        if (hits.length < 2 || hits[0].dir !== -1 || hits.at(-1)!.dir !== 1) continue;
        const edges = edgesAt(x, z, ux, uz, width * 0.66, 0.8);
        if (edges.length < 2) continue;
        const lo = edges[0].offset, hi = edges.at(-1)!.offset;
        if (Math.abs(hi - lo - width) > 0.12 * width || Math.abs(hi + lo) > width * 0.2) continue;
        if (hits[0].offset < lo + 2 || hits.at(-1)!.offset > hi - 2) continue;
        for (let j = 0; j < hits.length; j++) {
          const { road, offset, dir } = hits[j];
          if (!road || road.widthFrom === 'override') continue;
          // 部分市府寬路在 OSM 標為 residential。只處理寬幅分向主路，巷道不套用。
          const oversized = width >= 40 && road.lanes === 1 && road.width >= 12 && hits.length === 2;
          if (road.highway === 'residential' && (width < 30 || (!oversized && (road.lanes ?? 0) < 2) || cols[17] !== '雙')) continue;
          const next = hits[j + dir], prev = hits[j - dir];
          if (!prev || (next && next.dir !== dir)) continue;
          // 無獨立斷面資料的橋名只用來對齊外側，維持橋上快車道淨寬。
          if (next && road.name !== cols[2] && road.name.endsWith('橋')) continue;
          const inner = Math.abs(offset - prev.offset) / 2;
          const outer = next ? Math.abs(next.offset - offset) / 2 : dir > 0 ? hi - offset : offset - lo;
          if (inner < 1.5 || outer < 2 || outer > road.width / 2 + (width >= 35 ? 13 : 8)) continue;
          const source = outer > road.width / 2 + 8 ? wide : samples;
          const observations = source.get(road) ?? [];
          const total = Math.max(+cols[15], +cols[16]);
          const group = hits.filter(h => h.dir === dir);
          let lanes: number | undefined;
          if (group.length === 2 && total >= 2 && group.every(h => h.road?.lanes === total)) {
            const [inside, outside] = dir > 0 ? group : [...group].reverse();
            const split = splitDirectionalLanes(total, inside.road!.width, outside.road!.width);
            lanes = split[inside.road === road ? 0 : 1];
          }
          observations.push({ span: width, lanes, id: +cols[0], at: cm(s), inner: cm(inner), outer: cm(outer), outside: !next });
          source.set(road, observations);
        }
      }
    }
  }
  if (offsetBytes !== d.length) throw new Error('R0002 筆數不符');
  // 外緣很遠的特殊斷面只作補充，不能讓已穩定的近距取樣失效。
  for (const [road, extra] of wide) {
    const normal = samples.get(road) ?? [];
    if (normal.length < 3) samples.set(road, normal.concat(extra));
  }
  const audit = [];
  for (const [road, stations] of samples) {
    const outside = stations.filter(p => p.outside);
    const use = outside.length * 2 >= stations.length ? outside : stations.filter(p => !p.outside);
    const values = use.map(p => p.outer).sort((a, b) => a - b);
    const n = values.length;
    const iqr = values[Math.floor(0.75 * n)] - values[Math.floor(0.25 * n)];
    observe?.(road.osmId, n, iqr);
    if (n < 3 || iqr > 2.5) continue;
    const inner = median(use.map(p => p.inner).sort((a, b) => a - b));
    const outer = median(values);
    const before = { width: road.width, sidewalk: road.sidewalk };
    const initial = road.highway === 'residential'
      ? fitLocalCarriageway(road, outer, inner) : fitSection(road, outer, inner);
    const boulevard = use.every(p => p.outside && p.span >= 40);
    const split = use.flatMap(p => p.lanes ?? []).sort((a, b) => a - b);
    const lanes = split.length * 2 > n ? Math.floor(median(split)) : road.lanes;
    const after = boulevard ? fitBoulevard({ width: road.width, lanes }, outer, inner, initial) : initial;
    if (Math.abs(outer - after.width / 2 - after.sidewalk) > Math.abs(outer - road.width / 2 - road.sidewalk) + 0.1) continue;
    audit.push({ lanesBefore: road.lanes, lanesAfter: lanes, osmId: road.osmId, name: road.name, before, after, inner, outer, stations: use });
    Object.assign(road, after);
    if (lanes) road.lanes = lanes;
  }
  return audit;
}
