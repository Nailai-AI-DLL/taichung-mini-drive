// 先解出同一物理步所有車的可用距離，再一起移動。排隊與交叉讓行不能依陣列順序決定。
import type { TRAFFIC } from '../config/traffic';
import type { RoadWay } from '../map/types';
import type { TrafficSignals } from './signals';
import type { TrafficCar, TrafficPlayer } from './traffic';

interface Motion {
  x: number;
  z: number;
  y: number;
  hx: number;
  hz: number;
  slope: number;
  speed: number;
  half: number;
  width: number; // 半寬
}

interface Plan extends Motion {
  car: TrafficCar;
  signal: number;
  available: number;
  want: number;
  leader?: Plan;
  wait?: 'signal' | 'player' | 'crossing' | 'stuck';
}

// 直線外推只處理短時間內交叉的車道。兩車沿各自方向投影車身寬度，
// 算出車頭進入、車尾離開共同區域的時間。先到者優先，同時到達以固定 ID 打破平手。
function crossing(a: Plan, b: Motion | Plan, stop: number) {
  const cross = a.hx * b.hz - a.hz * b.hx;
  const sin = Math.abs(cross);
  if (sin < 0.6) return;
  const rx = b.x - a.x, rz = b.z - a.z;
  const limit = 24 + (a.speed + b.speed) * 3;
  if (Math.abs(rx) > limit || Math.abs(rz) > limit) return;
  const da = (rx * b.hz - rz * b.hx) / cross;
  const db = (rx * a.hz - rz * a.hx) / cross;
  if (da > 12 + a.speed * 3 || db > 12 + b.speed * 3) return;
  const cos = Math.abs(a.hx * b.hx + a.hz * b.hz);
  const spanA = a.half + (b.width + a.width * cos) / sin;
  const spanB = b.half + (a.width + b.width * cos) / sin;
  const entryA = da - spanA, entryB = db - spanB;
  const other = 'car' in b ? b : undefined;
  if (da < -spanA || db < -spanB || a.signal < entryA || (other && other.signal < entryB)) return;
  if (Math.abs(a.y + da * a.slope - b.y - db * b.slope) > 3.5) return;
  // 已在衝突區的車先淨空。尚未進入且已停止的車不佔優先權。
  if ((entryA > 0 && a.speed < 0.3) || (entryB > 0 && b.speed < 0.3)) return;
  const va = Math.max(0.3, a.speed), vb = Math.max(0.3, b.speed);
  const ta = Math.max(0, entryA) / va, tb = Math.max(0, entryB) / vb;
  if (ta > (db + spanB) / vb + 0.5 || tb > (da + spanA) / va + 0.5) return;
  // 玩家不受 AI 路權控制。若玩家正在橫越，AI 預留整個通過時間。
  const first = other && (ta < tb - 0.05 || (Math.abs(ta - tb) <= 0.05 && a.car.id < other.car.id));
  const yieldTo = first ? other : a;
  const gap = (first ? entryB : entryA) - stop;
  if (gap > -stop && gap < yieldTo.available) {
    yieldTo.available = Math.max(0, gap);
    yieldTo.wait = other ? 'crossing' : 'player';
  }
}

// 只保護有明確等待原因的隊伍。無原因的停車或相互等待的環仍會觸發原本的脫困計時。
function reason(p: Plan): Plan['wait'] {
  if (p.wait) return p.wait;
  p.wait = 'stuck';
  if (p.leader && p.leader.want < 0.5) p.wait = reason(p.leader);
  return p.wait;
}

export function planTraffic(cars: TrafficCar[], ways: RoadWay[], player: TrafficPlayer, cfg: typeof TRAFFIC,
  signals: TrafficSignals | undefined, dt: number): Plan[] {
  const stop = Math.max(0, cfg.stopGap - cfg.body[0]);
  const delay = dt + 1 / cfg.follow;
  const decel = Math.min(cfg.brake, 4.5);

  const plans = cars.map((car): Plan => {
    const hx = Math.cos(car.heading), hz = Math.sin(car.heading);
    const size = car.kind === 'bus' ? cfg.bus.size : cfg.body;
    const half = size[0] / 2, width = size[2] / 2;
    const v = Math.max(car.speed, car.cruise);
    const braking = Math.max(cfg.lookAhead, 2 + v * delay + v * v / (2 * decel));
    const signal = signals?.room(ways[car.way], car.x, car.z, hx, hz, half, width, braking, car.speed, cfg.brake, delay) ?? Infinity;
    return { car, x: car.x, y: car.y ?? 0, z: car.z, speed: car.speed, hx, hz, slope: Math.tan(car.pitch ?? 0),
      half, width, signal, available: signal, want: car.cruise, wait: signal < Infinity ? 'signal' : undefined };
  });
  const vx = player.velocity?.x ?? 0, vz = player.velocity?.z ?? 0;
  const speed = Math.hypot(vx, vz);
  const human: Motion = { x: player.x, y: player.y ?? 0, z: player.z, slope: 0, speed,
    hx: player.heading?.[0] ?? 1, hz: player.heading?.[1] ?? 0,
    half: player.halfExtents?.[0] ?? cfg.body[0] / 2, width: player.halfExtents?.[2] ?? cfg.body[2] / 2 };
  const movingPlayer = speed > 0.5 ? { ...human, hx: vx / speed, hz: vz / speed } : undefined;
  for (let i = 0; i < plans.length; i++) {
    const a = plans[i];
    for (let j = 0; j < i; j++) crossing(a, plans[j], stop);
    if (movingPlayer) crossing(a, movingPlayer, stop);
  }
  for (const p of plans) {
    const v = Math.max(p.speed, p.car.cruise);
    const horizon = Math.max(cfg.lookAhead, stop + v * (cfg.headway + delay) + v * v / (2 * decel));
    function look(o: Motion | Plan) {
      const rx = o.x - p.x, rz = o.z - p.z;
      const ahead = rx * p.hx + rz * p.hz;
      if (ahead <= 0.5 || ahead > horizon + p.half + cfg.bus.size[0]) return;
      const side = Math.abs(-rx * p.hz + rz * p.hx);
      if (side > cfg.bus.size[0] || Math.abs(o.y - (p.y + ahead * p.slope)) > 3.5) return;
      const leader = 'car' in o ? o : undefined;
      const aligned = !leader && !player.heading;
      const cos = aligned ? 1 : p.hx * o.hx + p.hz * o.hz;
      const sin = aligned ? 0 : Math.abs(-p.hz * o.hx + p.hx * o.hz);
      if (side >= Math.max(cfg.lookSide, p.width + o.width * Math.abs(cos) + o.half * sin)) return;
      const room = ahead - p.half - o.half * Math.abs(cos) - o.width * sin - stop;
      if (room > horizon) return;
      if (room < p.available) {
        p.available = Math.max(0, room);
        p.leader = cos > 0.8 ? leader : undefined;
        p.wait = !leader ? 'player' : undefined;
      }
      const lead = Math.max(0, leader ? o.speed * cos : vx * p.hx + vz * p.hz);
      const free = room - Math.min(p.speed, lead) * cfg.headway;
      // 相對煞停距離包含平滑與離散延遲。接近前車時逐步收斂相對速度，避免跟車忽快忽慢。
      // A stationary player has no forward escape distance. Begin coasting
      // earlier, retaining the full emergency brake for sudden cut-ins.
      const brakingRate = !leader && speed < 0.3 ? decel : cfg.brake;
      const brakeDelay = brakingRate * delay;
      const safe = free > 0
        ? lead + Math.sqrt(brakeDelay ** 2 + 2 * brakingRate * free) - brakeDelay
        : Math.max(0, lead + free / cfg.headway);
      p.want = Math.min(p.want, safe);
      if (leader && cos > 0.8 && lead > 0.5) {
        p.want = Math.min(p.want, Math.max(0, lead + (room - lead * cfg.headway) / (cfg.headway + delay)));
      }
    }
    // 停止線與交叉讓行採舒適減速度，最後位移同時受硬車距限制。
    if (p.available < Infinity) p.want = Math.min(p.want, Math.sqrt((decel * delay) ** 2 + 2 * decel * p.available) - decel * delay);
    look(human);
    for (const o of plans) if (o !== p) look(o);
    if (p.signal < Infinity && p.want < 0.5) p.wait = 'signal';
  }
  for (const p of plans) if (p.want < 0.5) reason(p);
  return plans;
}
