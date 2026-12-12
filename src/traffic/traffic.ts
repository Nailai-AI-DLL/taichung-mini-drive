import { approachY } from '../world/gen/elevated-road';
// 路上的其他車輛(decisions/0028):純邏輯,不依賴 three.js 與 Rapier(畫面在 src/render/traffic.ts、物理在 main.ts 接)。
// 每台車記「在哪條路、從第幾個折點往哪個方向、走了多遠」,沿中心線前進;實際位置是右側車道上的點(台灣靠右),
// 車身以固定速率追上去(轉彎才會圓)。到折點時,如果那裡接了別條路,依機率直走或轉彎。
// 前方有車或玩家就煞車;被卡太久就消失重生。
import type { RoadWay } from '../map/types';
import type { TrafficSignals } from './signals';
import { planTraffic } from './following';
import { occupied } from './clearance';
import { bridgeLaneOffset } from '../map/bridge-profile';
import { wayPointY } from '../map/road-index';
import { TRAFFIC } from '../config/traffic';
import { laneTurn, type TurnPath } from './lane-turn';
import { EDGE_INSET, LANE_MAX, LANE_MIN } from '../config/street';

/** 未給車速和車頭向量的定位預覽視為靜止的一般車。 */
export interface TrafficPlayer {
  x: number;
  y?: number;
  z: number;
  velocity?: { x: number; z: number };
  heading?: readonly [number, number];
  halfExtents?: readonly [number, number, number];
}

export interface TrafficCar {
  id: number;
  x: number;
  /** 所在路面高度(公尺,平路為 0;高架橋與地形坡度時隨路段高程插值) */
  y?: number;
  z: number;
  /** 車頭方向(弧度,atan2(z, x)) */
  heading: number;
  /** 車頭俯仰角(弧度,上坡為正,平路為 0) */
  pitch?: number;
  /** 目前車速、巡航車速(m/s) */
  speed: number;
  cruise: number;
  /** 這台車開速限的幾成(0046;換到別條路時用新路的速限重算巡航) */
  pace: number;
  /** 所在道路、線段起點折點、方向(+1 順折線、−1 逆)、在線段上走了多遠(公尺) */
  way: number;
  from: number;
  dir: 1 | -1;
  s: number;
  /** 車道往右偏的距離(公尺,相對中心線) */
  lane: number;
  color: number;
  /** car = 一般車(含計程車,看 color);bus = 公車(decisions/0037) */
  kind: 'car' | 'bus';
  stuck: number;
  /** 正在為燈號停等，包含排隊中的後車。 */
  waitingSignal?: boolean;
  /** 轉彎受阻期間暫停路徑，避免下一次能通行時突然跳到遠方。 */
  blocked?: boolean;
}

/** 車身長、寬(公尺) */
export function carSize(kind: TrafficCar['kind'], cfg = TRAFFIC): { len: number; width: number } {
  return kind === 'bus' ? { len: cfg.bus.size[0], width: cfg.bus.size[2] } : { len: cfg.body[0], width: cfg.body[2] };
}

/** 點 (x, z) 到車身外框(俯視矩形)的距離;在車身內 = 0。撞擊判定用(公車很長,用中心距離會把撞到車頭車尾算成撞牆) */
export function distToCar(c: Pick<TrafficCar, 'x' | 'z' | 'heading' | 'kind'>, x: number, z: number, cfg = TRAFFIC): number {
  const { len, width } = carSize(c.kind, cfg);
  const hx = Math.cos(c.heading), hz = Math.sin(c.heading);
  const rx = x - c.x, rz = z - c.z;
  const a = Math.max(0, Math.abs(rx * hx + rz * hz) - len / 2);
  const b = Math.max(0, Math.abs(-rx * hz + rz * hx) - width / 2);
  return Math.hypot(a, b);
}

/** 依權重抽一個顏色索引 */
export function pickColor(r: number, weights: readonly number[]): number {
  const sum = weights.reduce((a, b) => a + b, 0);
  let t = r * sum;
  for (let i = 0; i < weights.length; i++) if ((t -= weights[i]) < 0) return i;
  return weights.length - 1;
}

export type Rand = () => number;
export function mulberry32(seed: number): Rand {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 路口連通節點 key:同 (x, z) 且高程差在同一個 2 m 桶內才視為相接(防高架橋車流半空轉進橋下平面道路,同時允許匝道兩端銜接不同高度) */
const key = (x: number, z: number, y = 0) => Math.round(x * 10) + ',' + Math.round(z * 10) + ',' + Math.round(y / 2);
const CELL = 100;

export class Traffic {
  readonly cars: TrafficCar[] = [];
  private nextId = 1;
  /** 折點 → 經過這個點的 (道路, 折點索引) */
  private nodes = new Map<string, { w: number; i: number }[]>();
  /** 生成用:格子 → 線段 (道路, 起點折點) */
  private cells = new Map<string, { w: number; i: number }[]>();
  private usable: boolean[];
  private busOk: boolean[];

  constructor(
    readonly ways: RoadWay[],
    private rand: Rand = Math.random,
    readonly cfg = TRAFFIC,
    private readonly terrainY?: (x: number, z: number) => number,
    readonly signals?: TrafficSignals,
  ) {
    // 雙向共用窄巷仍開放玩家通行。車流尚無會車讓道，兩側不足 2.5 m 時不生成或轉入。
    this.usable = ways.map((w) => !cfg.skipHighways.includes(w.highway) && w.points.length >= 4 &&
      (w.highway !== 'residential' || w.oneway || w.width >= 5));
    this.busOk = ways.map((w, i) => this.usable[i] && cfg.busRoads.includes(w.highway));
    ways.forEach((w, wi) => {
      if (!this.usable[wi]) return;
      const p = w.points;
      for (let i = 0; i < p.length / 2; i++) {
        const k = key(p[i * 2], p[i * 2 + 1], wayPointY(w, i));
        let l = this.nodes.get(k);
        if (!l) this.nodes.set(k, (l = []));
        l.push({ w: wi, i });
        if (i + 1 < p.length / 2) {
          const c = Math.floor((p[i * 2] + p[i * 2 + 2]) / 2 / CELL) + ',' + Math.floor((p[i * 2 + 1] + p[i * 2 + 3]) / 2 / CELL);
          let s = this.cells.get(c);
          if (!s) this.cells.set(c, (s = []));
          s.push({ w: wi, i });
        }
      }
    });
  }

  private pt(w: number, i: number): [number, number] {
    const p = this.ways[w].points;
    return [p[i * 2], p[i * 2 + 1]];
  }

  private ptY(w: number, i: number): number {
    const wy = wayPointY(this.ways[w], i);
    if (!this.terrainY) return wy;
    const [x, z] = this.ways[w].bridge?.[i].anchor ?? this.pt(w, i);
    return this.terrainY(x, z) + wy;
  }

  /** 線段(from → from + dir)的長度、高程與方向 */
  private seg(c: Pick<TrafficCar, 'way' | 'from' | 'dir'>) {
    const [ax, az] = this.pt(c.way, c.from);
    const [bx, bz] = this.pt(c.way, c.from + c.dir);
    const ay = this.ptY(c.way, c.from);
    const by = this.ptY(c.way, c.from + c.dir);
    const len = Math.hypot(bx - ax, bz - az) || 1e-6;
    const pitch = Math.atan2(by - ay, len);
    return { ax, ay, az, by, len, dx: (bx - ax) / len, dz: (bz - az) / len, pitch };
  }

  /** 車道上的目標點:中心線上的點往行車方向右側偏 lane 公尺(x 向右、z 向下的座標:右側 = (−dz, dx)) */
  target(c: Pick<TrafficCar, 'way' | 'from' | 'dir' | 's' | 'lane'>): { x: number; y: number; z: number; dx: number; dz: number; pitch: number } {
    const g = this.seg(c);
    const way = this.ways[c.way];
    const t = Math.max(0, Math.min(1, c.s / g.len));
    let lane = c.lane;
    if (way.bridge && way.oneway) {
      const a = way.bridge[c.from].innerHalfWidth, b = way.bridge[c.from + c.dir].innerHalfWidth;
      const start = bridgeLaneOffset(way, 0);
      const k = (lane - start) / (bridgeLaneOffset(way, 1) - start);
      lane = bridgeLaneOffset(way, k, a + (b - a) * t);
    }
    // 只有實際車輛才預選路線，保留純路段查詢與橋梁既有的高程、車道定位。
    const turn = 'kind' in c && !way.bridge && !way.elev && !way.layer
      ? this.turnPoint(c as TrafficCar, g) : undefined;
    const x = turn?.x ?? g.ax + g.dx * c.s - g.dz * lane;
    const z = turn?.z ?? g.az + g.dz * c.s + g.dx * lane;
    const dx = turn?.dx ?? g.dx, dz = turn?.dz ?? g.dz;
    let y = g.ay + (g.by - g.ay) * t;
    let pitch = g.pitch;
    if (this.terrainY && way.bridge) {
      y = approachY(way, Math.min(c.from, c.from + c.dir), x, z) ?? y;
    } else if (this.terrainY) {
      // 平面車道隨地面起伏。高架沿橋板兩端插值，避免外側車道再次取樣橋下地形。
      const rel0 = wayPointY(way, c.from);
      const rel1 = wayPointY(way, c.from + c.dir);
      const relY = rel0 + (rel1 - rel0) * t;
      y = this.terrainY(x, z) + relY;
      const yf = this.terrainY(x + dx * 2, z + dz * 2) + relY + ((rel1 - rel0) / g.len) * 2;
      const yb = this.terrainY(x - dx * 2, z - dz * 2) + relY - ((rel1 - rel0) / g.len) * 2;
      pitch = Math.atan2(yf - yb, 4);
    }
    return { x, y, z, dx, dz, pitch };
  }

  private lanes(w: number) {
    const way = this.ways[w];
    if (way.bridge && way.lanes) {
      const start = bridgeLaneOffset(way, 0);
      return { start, width: bridgeLaneOffset(way, 1) - start, count: way.lanes };
    }
    if (way.lanes) {
      // 與 street.ts lanePlan 相同，緊貼對向的單行道路從共用分界往右排。
      const start = way.oneway ? (way.ls ?? -way.width / 2 + EDGE_INSET) : 0;
      const room = way.width / 2 - EDGE_INSET - start;
      const count = Math.max(1, Math.min(way.lanes, Math.floor(room / LANE_MIN)));
      return { start, width: Math.min(LANE_MAX, room / count), count };
    }
    const start = way.oneway ? -way.width / 2 : 0;
    const room = way.width / 2 - start;
    const count = Math.max(1, Math.round(room / this.cfg.laneWidth));
    return { start, width: room / count, count };
  }

  private laneOf(w: number, u: number): number {
    const { start, width, count } = this.lanes(w);
    return start + (Math.min(count - 1, Math.floor(u * count)) + 0.5) * width;
  }

  private readonly planned = new WeakMap<TrafficCar, ReturnType<Traffic['chooseExit']>>();
  private readonly leaving = new WeakMap<TrafficCar, TurnPath>();

  private turnPoint(c: TrafficCar, g: ReturnType<Traffic['seg']>) {
    const arc = this.leaving.get(c);
    if (arc && c.s <= arc.exit) return arc.sample(c.s);
    const remaining = g.len - c.s;
    if (remaining > 16) return;
    if (!this.planned.has(c)) this.planned.set(c, this.chooseExit(c, g));
    const path = this.planned.get(c)?.path;
    if (path && remaining <= path.entry) return path.sample(-remaining);
  }

  /** 相接的折線即使換了 OSM 編號，直行仍由實際進出方向決定。 */
  private chooseExit(c: TrafficCar, g = this.seg(c)) {
    const at = c.from + c.dir, prev = this.ways[c.way];
    const [x, z] = this.pt(c.way, at);
    const layout = this.lanes(c.way);
    const index = Math.max(0, Math.min(layout.count - 1, Math.floor((c.lane - layout.start) / layout.width)));
    type Exit = { way: number; from: number; dir: 1 | -1; angle: number; score: number };
    const options: Exit[] = [];
    const add = (way: number, from: number, dir: 1 | -1) => {
      const to = this.ways[way], j = from + dir;
      if (j < 0 || j * 2 >= to.points.length || (dir === -1 && to.oneway)) return;
      const dx = to.points[j * 2] - x, dz = to.points[j * 2 + 1] - z;
      if (Math.hypot(dx, dz) < 0.01) return;
      const angle = Math.atan2(g.dx * dz - g.dz * dx, g.dx * dx + g.dz * dz);
      const continuation = prev.osmId === to.osmId || (prev.name && prev.name === to.name);
      const score = Math.abs(angle) - (continuation ? 0.12 : 0) - (prev.highway === to.highway ? 0.04 : 0);
      options.push({ way, from, dir, angle, score });
    };
    add(c.way, at, c.dir);
    for (const e of this.nodes.get(key(x, z, wayPointY(prev, at))) ?? []) {
      if (e.w === c.way || (c.kind === 'bus' && !this.busOk[e.w])) continue;
      add(e.w, e.i, 1);
      add(e.w, e.i, -1);
    }
    const exits = options.filter(o => Math.abs(o.angle) < 145 * Math.PI / 180);
    const forward = exits.filter(o => Math.abs(o.angle) <= 35 * Math.PI / 180).sort((a, b) => a.score - b.score)[0];
    const turns = exits.filter(o => o !== forward && (o.angle > 0 ? index === layout.count - 1 : index === 0));
    const choices = turns.length ? turns : exits.length ? exits : options;
    // 有直行出口時內道不橫切右轉、外道不搶左轉。丁字路口沒有同側出口才放寬。
    let next = forward && (!turns.length || this.rand() < this.cfg.straight) ? forward
      : choices.length < 2 ? choices[0] : choices[Math.min(choices.length - 1, Math.floor(this.rand() * choices.length))];
    if (!next) {
      if (prev.oneway) return;
      next = { way: c.way, from: at, dir: c.dir === 1 ? -1 : 1, angle: Math.PI, score: Math.PI };
    }
    const to = this.ways[next.way], out = this.lanes(next.way);
    const keep = next === forward || (prev.bridge && to.bridge && prev.highway === to.highway)
      || (next.way === c.way && next.dir === c.dir);
    const k = keep ? Math.min(index, out.count - 1)
      : next.angle > 0 && next.angle < 145 * Math.PI / 180 ? out.count - 1 : 0;
    const lane = out.start + (k + 0.5) * out.width;
    const path = prev.bridge || prev.elev || prev.layer || to.bridge || to.elev || to.layer ? undefined
      : laneTurn(x, z, g, this.seg(next), c.lane, lane);
    return { ...next, lane, path };
  }

  private advance(c: TrafficCar): boolean {
    const next = this.planned.has(c) ? this.planned.get(c) : this.chooseExit(c);
    this.planned.delete(c);
    this.leaving.delete(c);
    if (!next) return false;
    if (next.path) this.leaving.set(c, next.path);
    c.way = next.way;
    c.from = next.from;
    c.dir = next.dir;
    c.lane = next.lane;
    c.cruise = this.cruiseOf(c);
    return true;
  }

  /** 巡航速度(m/s):有速限 → 速限 × limitPace 範圍內的係數;沒有 → speedKmh 範圍(0046) */
  cruiseOf(c: Pick<TrafficCar, 'way' | 'pace'>): number {
    const cfg = this.cfg;
    const spd = this.ways[c.way].spd;
    const kmh = spd ? spd * (cfg.limitPace[0] + c.pace * (cfg.limitPace[1] - cfg.limitPace[0])) : cfg.speedKmh[0] + c.pace * (cfg.speedKmh[1] - cfg.speedKmh[0]);
    return kmh / 3.6;
  }

  /** 在玩家附近的路上生成一台;找不到合適位置回傳 null */
  spawn(px: number, pz: number): TrafficCar | null {
    const cfg = this.cfg;
    for (let tries = 0; tries < 12; tries++) {
      const a = this.rand() * Math.PI * 2, r = cfg.spawnMin + this.rand() * (cfg.spawnMax - cfg.spawnMin);
      const list = this.cells.get(Math.floor((px + Math.cos(a) * r) / CELL) + ',' + Math.floor((pz + Math.sin(a) * r) / CELL));
      if (!list?.length) continue;
      const e = list[Math.floor(this.rand() * list.length)];
      const way = this.ways[e.w];
      const dir: 1 | -1 = way.oneway || this.rand() < 0.5 ? 1 : -1;
      const c: TrafficCar = {
        id: this.nextId, x: 0, y: 0, z: 0, heading: 0, pitch: 0, speed: 0, cruise: 0, pace: 0,
        way: e.w, from: dir > 0 ? e.i : e.i + 1, dir, s: 0, lane: this.laneOf(e.w, this.rand()),
        color: pickColor(this.rand(), cfg.colorWeights), kind: 'car', stuck: 0,
      };
      if (this.busOk[e.w] && this.rand() < cfg.busShare) c.kind = 'bus';
      c.s = this.rand() * this.seg(c).len;
      const t = this.target(c);
      const d = Math.hypot(t.x - px, t.z - pz);
      if (d < cfg.spawnMin * 0.8 || d > cfg.despawn) continue;
      if (this.cars.some((o) => Math.abs((o.y ?? 0) - t.y) < 3.5 && Math.hypot(o.x - t.x, o.z - t.z) < cfg.spawnGap + (c.kind === 'bus' || o.kind === 'bus' ? cfg.bus.size[0] / 2 : 0))) continue;
      c.x = t.x;
      c.y = t.y;
      c.z = t.z;
      c.heading = Math.atan2(t.dz, t.dx);
      c.pitch = t.pitch;
      c.pace = this.rand();
      c.cruise = this.cruiseOf(c);
      c.speed = c.cruise;
      // 不在紅燈前的煞停距離內空降一輛全速車。
      const stopping = c.speed * (0.05 + 1 / cfg.follow) + c.speed * c.speed / (2 * cfg.brake);
      const size = carSize(c.kind, cfg);
      if (this.signals && this.signals.room(way, t.x, t.z, t.dx, t.dz, size.len / 2, size.width / 2,
        stopping, c.speed, cfg.brake, 1 / cfg.follow) <= stopping) continue;
      this.nextId++;
      this.cars.push(c);
      return c;
    }
    return null;
  }

  /**
   * 前進一步。player = 玩家車的位置(用來煞車讓路、決定生成與消失)。
   * 回傳這一步消失的車(id),給畫面 / 物理端移除。
   */
  update(dt: number, player: TrafficPlayer): number[] {
    this.signals?.step(dt);
    const cfg = this.cfg;
    const gone: number[] = [];
    const plans = planTraffic(this.cars, this.ways, player, cfg, this.signals, dt);
    for (const { car: c, hx, hz, want, available, wait } of plans) {
      c.waitingSignal = wait === 'signal' && want < 0.5;
      c.speed = want > c.speed ? Math.min(want, c.speed + cfg.accel * dt) : Math.max(want, c.speed - cfg.brake * dt);
      c.stuck = c.speed < 0.3 && (!wait || wait === 'stuck') ? c.stuck + dt : 0;

      // ---- 沿道路前進 ----
      let alive = true;
      // 路徑游標通常領先可見車身。停止時兩者都要守住車距，避免下一幀平滑把車推到前車裡。
      let move = c.blocked ? 0 : c.speed * dt;
      if (available < Infinity) {
        const aim = this.target(c);
        const lag = Math.max(0, (aim.x - c.x) * hx + (aim.z - c.z) * hz);
        move = Math.min(move, Math.max(0, available - lag));
      }
      c.s += move;
      for (let guard = 0; guard < 8; guard++) {
        const len = this.seg(c).len;
        if (c.s < len) break;
        c.s -= len;
        if (!this.advance(c)) {
          alive = false;
          break;
        }
      }
      if (alive) {
        const t = this.target(c);
        const forward = (t.x - c.x) * hx + (t.z - c.z) * hz;
        const distance = Math.hypot(t.x - c.x, t.z - c.z);
        const k = Math.min(1, cfg.follow * dt, forward > 0 ? available / forward : 1,
          distance > 0 ? (c.speed + 2) * dt / distance : 1);
        const nx = c.x + (t.x - c.x) * k, nz = c.z + (t.z - c.z) * k;
        let heading = c.heading;
        if (Math.hypot(nx - c.x, nz - c.z) > 1e-4 && c.speed > 0.5) {
          // 車頭轉向移動方向(限制轉速,不會瞬間轉頭)
          const aim = Math.atan2(nz - c.z, nx - c.x);
          let d = aim - c.heading;
          d = Math.atan2(Math.sin(d), Math.cos(d));
          heading += Math.max(-3 * dt, Math.min(3 * dt, d));
        }
        // 高度以實際車身進度插值，斜坡上不能先跳到路徑游標的高度。
        const ny = c.y === undefined ? t.y : c.y + (t.y - c.y) * k;
        c.blocked = k > 0 && occupied(this.cars, c, cfg, nx, ny, nz, heading);
        if (c.blocked) {
          c.speed = 0;
        } else {
          c.heading = heading;
          c.x = nx;
          c.y = ny;
          c.z = nz;
          c.pitch = c.pitch === undefined ? t.pitch : c.pitch + (t.pitch - c.pitch) * k;
        }
      }
      if (!alive || c.stuck > cfg.stuckSeconds || Math.hypot(c.x - player.x, c.z - player.z) > cfg.despawn) gone.push(c.id);
    }
    if (gone.length) for (let i = this.cars.length - 1; i >= 0; i--) if (gone.includes(this.cars[i].id)) this.cars.splice(i, 1);
    // 補到定額(一步最多補 2 台,分散負擔)
    for (let k = 0; k < 2 && this.cars.length < cfg.count; k++) if (!this.spawn(player.x, player.z)) break;
    return gone;
  }

  /** 清空所有街道車輛並回傳被移除的 ID 列表(供物理剛體同步移除) */
  clear(): number[] {
    const gone = this.cars.map((c) => c.id);
    this.cars.length = 0;
    return gone;
  }
}
