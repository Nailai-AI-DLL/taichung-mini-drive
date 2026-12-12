// 世界圖層只提供桿位及懸臂。路口、方向群、週期和停止位置是遊戲推估，沒有真實號誌控制資料。
// 沿用建圖的右側立桿規則。3D 燈面及交通模擬共同讀取這一份固定時間步狀態。
import { SIGNAL_CURB, SIGNAL_SETBACK } from '../config/furniture';
import type { RoadIndex } from '../map/road-index';
import type { RoadWay } from '../map/types';
import { hash32, type Pt } from '../world/gen/geom';

export type SignalColor = 'red' | 'yellow' | 'green';
export interface SignalPole { p: Pt; a: number; arm: number }
export type SignalPainter = (i: number, color: SignalColor) => void;

export const SIGNAL_TIMING = { green: 16, yellow: 3, allRed: 2 } as const;
const SLOT = SIGNAL_TIMING.green + SIGNAL_TIMING.yellow + SIGNAL_TIMING.allRed;
const CELL = 64;
const cellKey = (x: number, z: number) => x * 65536 + z;
const parallel = Math.cos(Math.PI / 6);
const elevated = (way: RoadWay) => !!(way.bridge || way.layer || way.elev?.some((y) => Math.abs(y) > 0.1));

interface Head {
  pole: SignalPole;
  i: number;
  paint?: SignalPainter;
  // 路中心線的停止點與進入方向。找不到可信道路時仍顯示燈號，不設隱形障礙。
  x: number;
  z: number;
  dx: number;
  dz: number;
  way?: RoadWay;
  junction: string;
  axis: number;
  axes: number;
  offset: number;
  color?: SignalColor;
  remaining: number;
}

function matchPole(roads: RoadIndex, pole: SignalPole, i: number, paint?: SignalPainter): Head {
  const [x, z] = pole.p;
  const ux = Math.cos(pole.a), uz = Math.sin(pole.a);
  const head: Head = { pole, i, paint, x, z, dx: -uz, dz: ux, junction: '', axis: 0, axes: 2, offset: 0, remaining: 0 };
  let score = Infinity;
  for (const h of roads.near(x, z, 32, 0)) {
    if (elevated(h.way) || h.way.highway === 'service') continue;
    const alignment = -uz * h.dirX + ux * h.dirZ;
    if (Math.abs(alignment) < 0.9) continue;
    const width = h.way.width / 2;
    const lateral = (h.x - x) * ux + (h.z - z) * uz;
    const along = -(h.x - x) * uz + (h.z - z) * ux;
    // 只採同側路緣附近且方向相合的車道，剔除鄰街、路段遠端和高架橋。
    if (lateral <= 0 || Math.abs(lateral - width - SIGNAL_CURB) > 2.5 || Math.abs(along) > 4) continue;
    const cost = Math.abs(lateral - width - SIGNAL_CURB) + Math.abs(along) + 8 * (1 - Math.abs(alignment));
    if (cost >= score) continue;
    score = cost;
    head.way = h.way;
    // 單行道若桿位落在左側，依道路實際通行方向。雙向則依懸臂回推所服務的車向。
    const sign = h.way.oneway || alignment >= 0 ? 1 : -1;
    head.dx = h.dirX * sign;
    head.dz = h.dirZ * sign;
    head.x = h.x + head.dx * SIGNAL_SETBACK;
    head.z = h.z + head.dz * SIGNAL_SETBACK;
  }
  return head;
}

const dot = (a: Head, b: Head) => a.dx * b.dx + a.dz * b.dz;

/** 用進入路口的射線判斷，而非把同格或同一個羅盤象限當成同一路口。 */
function sameJunction(a: Head, b: Head): boolean {
  const x = b.x - a.x, z = b.z - a.z;
  const dist2 = x * x + z * z;
  if (dist2 > 70 * 70) return false;
  const d = dot(a, b);
  if (d > parallel) return dist2 <= 18 * 18; // 同向快慢車道
  if (d < -parallel) {
    return x * a.dx + z * a.dz >= -3 && x * b.dx + z * b.dz <= 3 &&
      Math.abs(x * a.dz - z * a.dx) <= 22 && Math.abs(x * b.dz - z * b.dx) <= 22;
  }
  const cross = a.dx * b.dz - a.dz * b.dx;
  const u = (x * b.dz - z * b.dx) / cross, v = (x * a.dz - z * a.dx) / cross;
  return u >= -5 && u <= 40 && v >= -5 && v <= 40 && Math.abs(u - v) <= 28;
}

/** 路口內相向車共用一個綠燈，交叉方向依序取得通行權。斜交、多岔路可有第三時相。 */
function coordinate(group: Head[], seconds: number) {
  group.sort((a, b) => a.x - b.x || a.z - b.z || a.dx - b.dx || a.dz - b.dz);
  const { x, z } = group[0];
  const id = Math.round(x * 10) + ',' + Math.round(z * 10);
  // 號誌有可能分兩幀才從不同分區加入。沿用在場燈組的相位，補上另一側時不重開倒數。
  const live = group.find((h) => h.junction);
  const previous = live && local(live, seconds);
  const axes: Head[][] = [];
  for (const h of group) {
    let index = axes.findIndex((line) => line.every((other) => Math.abs(dot(h, other)) >= parallel));
    if (index < 0) index = axes.push([]) - 1;
    axes[index].push(h);
    h.axis = index;
    h.junction = id;
  }
  // 單獨一組（含行人穿越道）也保留另一個紅燈時段。
  const count = Math.max(2, axes.length);
  const cycle = count * SLOT;
  const offset = live && previous !== undefined
    ? (previous + live.axis * SLOT + cycle - seconds % cycle) % cycle
    : hash32(Math.round(x * 10) * 65537 + Math.round(z * 10)) % cycle;
  for (const h of group) {
    h.axes = count;
    h.offset = offset;
  }
}

function local(head: Head, time: number) {
  const cycle = head.axes * SLOT;
  return (time + head.offset + cycle - head.axis * SLOT) % cycle;
}

export class TrafficSignals {
  private chunks = new Map<string, Head[]>();
  private cells = new Map<number, Head[]>();
  private heads: Head[] = [];
  private dirty = false;
  private seconds = 0;

  constructor(private readonly roads: RoadIndex) {}

  /** 只在有燈面的格子啟用，同一格重載時取代舊畫面。卸載時連同繪圖參照釋放。 */
  setChunk(key: string, poles?: readonly SignalPole[], paint?: SignalPainter) {
    if (!poles?.length) {
      if (this.chunks.delete(key)) {
        this.dirty = true;
        this.heads = [];
        this.cells.clear();
      }
      return;
    }
    this.chunks.set(key, poles.map((s, i) => matchPole(this.roads, s, i, paint)));
    this.dirty = true;
  }

  private rebuild() {
    const heads = [...this.chunks.values()].flat();
    // 排序後才分組。跨格路口不依下載先後決定主方向，卸載再載入也不重開計時器。
    heads.sort((a, b) => a.x - b.x || a.z - b.z || a.dx - b.dx || a.dz - b.dz);
    this.cells.clear();
    this.heads = heads;
    const groups = new Map<Head, Head[]>();
    const pairs: { a: Head; b: Head; distance: number }[] = [];
    for (const h of heads) {
      const x = Math.floor(h.x / CELL), z = Math.floor(h.z / CELL);
      groups.set(h, [h]);
      for (let cx = x - 2; cx <= x + 2; cx++) for (let cz = z - 2; cz <= z + 2; cz++) {
        const near = this.cells.get(cellKey(cx, cz));
        if (!near) continue;
        for (const other of near) {
          if (!sameJunction(h, other)) continue;
          pairs.push({ a: h, b: other, distance: Math.hypot(h.x - other.x, h.z - other.z) });
        }
      }
      const key = cellKey(x, z);
      let cell = this.cells.get(key);
      if (!cell) this.cells.set(key, (cell = []));
      cell.push(h);
    }
    // 先連最接近的相向車道，再合併互相交叉的群。限制整群直徑，避免串到下一個路口。
    for (const { a, b } of pairs.sort((l, r) => l.distance - r.distance)) {
      const left = groups.get(a)!, right = groups.get(b)!;
      if (left === right || left.some((g) => right.some((h) => Math.hypot(h.x - g.x, h.z - g.z) > 76))) continue;
      for (const h of right) {
        groups.set(h, left);
        left.push(h);
      }
    }
    for (const group of new Set(groups.values())) coordinate(group, this.seconds);
    this.dirty = false;
  }

  /** 固定模擬步長。暫停或看地圖時僅同步串流資料，禁止用牆鐘推移燈色。 */
  step(dt: number) {
    if (!dt && !this.dirty) return;
    if (this.dirty) this.rebuild();
    this.seconds += dt;
    for (const h of this.heads) {
      const t = local(h, this.seconds);
      const green = SIGNAL_TIMING.green, yellow = green + SIGNAL_TIMING.yellow;
      const color = t < green ? 'green' : t < yellow ? 'yellow' : 'red';
      h.remaining = (t < green ? green : t < yellow ? yellow : h.axes * SLOT) - t;
      if (color === h.color) continue;
      h.color = color;
      h.paint?.(h.i, color);
    }
  }

  reset() {
    this.seconds = 0;
    for (const heads of this.chunks.values()) for (const h of heads) h.junction = '';
    this.dirty = true;
    this.step(0);
  }

  /** 回傳車頭至最近應停線的可前進距離。以燈前的車道寬度裁切，沿途換 OSM way 仍有效。 */
  room(way: RoadWay, x: number, z: number, hx: number, hz: number, halfLength: number, halfWidth: number,
    horizon: number, speed: number, brake: number, delay: number): number {
    if (this.dirty) this.step(0);
    if (!this.heads.length || elevated(way)) return Infinity;
    const radius = horizon + halfLength + 24;
    let best = Infinity;
    for (let ix = Math.floor((x - radius) / CELL); ix <= Math.floor((x + radius) / CELL); ix++) {
      for (let iz = Math.floor((z - radius) / CELL); iz <= Math.floor((z + radius) / CELL); iz++) {
        const rows = this.cells.get(cellKey(ix, iz));
        if (!rows) continue;
        for (const h of rows) {
          if (!h.way || h.color === 'green') continue;
          const cos = h.dx * hx + h.dz * hz;
          if (cos < 0.88) continue;
          const rx = h.x - x, rz = h.z - z;
          const ahead = (rx * h.dx + rz * h.dz) / cos;
          if (ahead < 0 || ahead > horizon + halfLength + 1) continue;
          const sin = -h.dz * hx + h.dx * hz;
          const side = rx * h.dz - rz * h.dx + ahead * sin;
          const half = h.way.width / 2;
          if (side < (h.way.oneway ? -half : 0) - 0.3 || side > half + 0.3) continue;
          const gap = ahead - halfLength - Math.abs(sin / cos) * halfWidth;
          if (gap < -0.01) continue; // 車頭已越線就淨空路口，不在交叉車流中緊急停車
          const room = Math.max(0, gap - 0.85);
          // 黃燈兩難區：來不及平順煞停且能在轉紅前通過，才繼續前行。
          if (h.color === 'yellow' && room < speed * delay + speed * speed / (2 * Math.min(brake, 4.5))
            && gap < speed * h.remaining) continue;
          best = Math.min(best, room);
        }
      }
    }
    return best;
  }

  snapshot() {
    this.step(0);
    return this.heads.map((h) => ({
      p: h.pole.p, x: h.x, z: h.z, dx: h.dx, dz: h.dz, way: h.way?.osmId,
      junction: h.junction, axis: h.axis, axes: h.axes, color: h.color!, remaining: h.remaining,
    }));
  }
}
