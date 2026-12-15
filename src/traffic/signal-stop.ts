// 建圖時停止線從路內側畫向右路緣，號誌桿另向右、向後退。反推外端後只接受同一橫斷面。
// 道路與標線量化至 0.1 m，兩端獨立取整，最大平面差約 0.142 m。
import { SIGNAL_CURB, SIGNAL_SETBACK } from '../config/furniture';
import { EDGE_INSET, STOP_W } from '../config/street';
import type { RoadIndex } from '../map/road-index';
import type { RoadWay } from '../map/types';
import type { World, ChunkSrc } from '../world/chunks';
import type { Pt } from '../world/gen/geom';
import type { SignalPole } from './signals';

export type SignalWorld = Pick<World, 'chunks' | 'chunkSize'>;
export type StopLine = [Pt, Pt];
type Strips = ChunkSrc['street']['strips'];
const byStrips = new WeakMap<Strips, StopLine[]>();
const empty: StopLine[] = [];

export function stopCell(world: SignalWorld, { p, a }: SignalPole) {
  const inward = SIGNAL_CURB + EDGE_INSET;
  const x = p[0] + Math.cos(a) * inward - Math.sin(a) * SIGNAL_SETBACK;
  const z = p[1] + Math.sin(a) * inward + Math.cos(a) * SIGNAL_SETBACK;
  return Math.floor(x / world.chunkSize) + ',' + Math.floor(z / world.chunkSize);
}

// 每次套磚或卸載都會換掉 strips。索引只活到該份資料釋放，鄰格到達時重新配對。
export function stopsIn(world: SignalWorld, key: string) {
  const strips = world.chunks.get(key)?.street.strips;
  if (!strips?.length) return empty;
  let rows = byStrips.get(strips);
  if (!rows) {
    rows = [];
    for (const { line, m } of strips) {
      if (line.length === 2 && m.length === 1 && !m[0].c && !m[0].d && !m[0].o && m[0].w === STOP_W * 100)
        rows.push([line[0], line[1]]);
    }
    byStrips.set(strips, rows);
  }
  return rows;
}

type Approach = { x: number; z: number; dx: number; dz: number; way: RoadWay; stopLine: StopLine };

export function matchedStop(roads: RoadIndex, pole: SignalPole, lines: StopLine[]): Approach | undefined {
  const ux = Math.cos(pole.a),
    uz = Math.sin(pole.a);
  const px = pole.p[0] + ux * (SIGNAL_CURB + EDGE_INSET) - uz * SIGNAL_SETBACK;
  const pz = pole.p[1] + uz * (SIGNAL_CURB + EDGE_INSET) + ux * SIGNAL_SETBACK;
  let best: Approach | undefined,
    score = Infinity;
  for (const stopLine of lines) {
    const [a, b] = stopLine;
    if (Math.abs(b[0] - px) > 0.16 || Math.abs(b[1] - pz) > 0.16) continue;
    const err = Math.hypot(b[0] - px, b[1] - pz);
    if (err > 0.16) continue;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (length < 1) continue;
    const dx = (b[1] - a[1]) / length,
      dz = (a[0] - b[0]) / length;
    if (-uz * dx + ux * dz < 0.995) continue;
    // 雙向道起點是中線，單向道跨整幅。共用分隔線的單行道內端有時退縮，改由道路寬度還原。
    for (const h of roads.near((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, length / 2 + 1, 0, true)) {
      const way = h.way;
      if (way.bridge || way.layer || way.highway === 'service' || way.elev?.some((y) => Math.abs(y) > 0.1)) continue;
      const align = dx * h.dirX + dz * h.dirZ;
      if ((way.oneway ? align : Math.abs(align)) < 0.985) continue;
      const reach = way.width / 2 - EDGE_INSET;
      if (reach <= 0 || (way.oneway ? length > reach * 2 + 0.2 : Math.abs(length - reach) > 0.2)) continue;
      const x = b[0] + dz * reach,
        z = b[1] - dx * reach;
      const delta = Math.abs((x - h.x) * h.dirZ - (z - h.z) * h.dirX);
      const over = Math.abs((x - h.x) * h.dirX + (z - h.z) * h.dirZ);
      if (delta > 0.24 || over > 0.6) continue;
      const cost = delta + err + (1 - Math.abs(align)) * 10;
      if (cost > score || (cost === score && best && way.osmId >= best.way.osmId)) continue;
      score = cost;
      best = { x, z, dx, dz, way, stopLine };
    }
  }
  return best;
}
