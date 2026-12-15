// 受控單向車道，不補車。用實際車長和車寬檢查每一個 60 Hz 物理步。
import { describe, expect, it } from 'vitest';
import { TRAFFIC } from '../../src/config/traffic';
import type { RoadWay } from '../../src/map/types';
import { Traffic, carSize, type TrafficCar } from '../../src/traffic/traffic';

const dt = 1 / 60;
const away = { x: 0, z: 400 };
function makeTraffic(angle = 90, level = 0) {
  const roads = [0, angle * Math.PI / 180].map((a, i): RoadWay => ({
    osmId: i + 1, name: '', nameEn: '', oneway: true, highway: 'primary', width: 3.3,
    points: [-600 * Math.cos(a), -600 * Math.sin(a), 600 * Math.cos(a), 600 * Math.sin(a)],
    elev: [i * level, i * level],
  }));
  return new Traffic(roads, () => 0, { ...TRAFFIC, count: 0, despawn: 999 });
}

function insert(t: Traffic, way: number, distance: number, speed: number, kind: TrafficCar['kind'] = 'car') {
  const points = t.ways[way].points;
  const car: TrafficCar = {
    id: t.cars.length + 1, kind, dir: 1, from: 0, way, s: 600 - distance, lane: 0,
    x: 0, z: 0, heading: Math.atan2(points[3] - points[1], points[2] - points[0]),
    speed, cruise: speed, pace: 1, color: 0, stuck: 0,
  };
  Object.assign(car, t.target(car));
  t.cars.push(car);
  return car;
}

// 車身有向矩形在四個分離軸上的最大間隙，負數表示兩車重疊。
function separation(a: TrafficCar, b: TrafficCar) {
  const radius = (c: TrafficCar, angle: number) => {
    const { len, width } = carSize(c.kind);
    return (Math.abs(Math.cos(c.heading - angle)) * len + Math.abs(Math.sin(c.heading - angle)) * width) / 2;
  };
  let gap = -Infinity;
  for (const axis of [a.heading, b.heading, a.heading + Math.PI / 2, b.heading + Math.PI / 2]) {
    const d = Math.abs((a.x - b.x) * Math.cos(axis) + (a.z - b.z) * Math.sin(axis));
    gap = Math.max(gap, d - radius(a, axis) - radius(b, axis));
  }
  return gap;
}

describe('車隊與無號誌交叉口', () => {
  it('後車以 72 km/h 追上 36 km/h 的前車，平順收斂至設定的跟車間距', () => {
    const t = makeTraffic();
    const lead = insert(t, 0, 40, 10);
    const follower = insert(t, 0, 75, 20);
    let last = 0, changes = 0;
    for (let i = 0; i < 600; i++) {
      const speed = follower.speed;
      t.update(dt, away);
      const delta = follower.speed - speed;
      if (Math.abs(delta) > 0.0001) {
        if (delta * last < 0) changes++;
        last = delta;
      }
    }
    expect(changes).toBeLessThan(3);
    expect(follower.speed).toBeCloseTo(lead.speed, 2);
    expect(lead.x - follower.x).toBeCloseTo(TRAFFIC.stopGap + TRAFFIC.headway * lead.speed, 2);
  });

  it('玩家停等 16 秒，六輛混合車隊保留車距及原 ID，移開後依序起步', () => {
    function run(reverse: boolean) {
      const t = makeTraffic();
      const cars = Array.from({ length: 6 }, (_, i) => insert(t, 0, 40 + i * 21, 16, i % 2 ? 'car' : 'bus'));
      if (reverse) t.cars.reverse();
      let min = Infinity;
      for (let k = 0; k < 1500; k++) {
        t.update(dt, { x: 0, z: k < 960 ? 0 : 60 });
        for (let i = 1; i < cars.length; i++) min = Math.min(min, separation(cars[i - 1], cars[i]));
        if (k === 959) expect(cars.every(c => c.speed < 0.1 && !c.waitingSignal)).toBe(true);
      }
      expect(min).toBeGreaterThan(1.75);
      expect(t.cars).toHaveLength(6);
      expect(cars.every(c => c.speed > 5)).toBe(true);
      return cars.map(c => c.x);
    }
    expect(run(false)).toEqual(run(true));
  });

  it.each([45, 60, 90, 120, 135])('交角 %i° 同時抵達，以固定路權通過，反轉清單仍一致', angle => {
    function run(reverse: boolean, kind: TrafficCar['kind']) {
      const t = makeTraffic(angle);
      const a = insert(t, 0, 45, 15);
      const b = insert(t, 1, 45, 15, kind);
      if (reverse) t.cars.reverse();
      let min = Infinity;
      for (let i = 0; i < 600; i++) {
        t.update(dt, away);
        min = Math.min(min, separation(a, b));
      }
      expect(min).toBeGreaterThan(0.5);
      expect(t.cars).toHaveLength(2);
      expect(Math.min(a.s, b.s)).toBeGreaterThan(608);
      return [a.s, b.s];
    }
    for (const kind of ['car', 'bus'] as const) expect(run(true, kind)).toEqual(run(false, kind));
  });

  it('不同樓層或通過時間明顯錯開時不額外讓行', () => {
    for (const level of [0, 8]) {
      const t = makeTraffic(90, level);
      const a = insert(t, 0, 45, 15);
      const b = insert(t, 1, level ? 45 : 120, 15);
      let lowest = Infinity;
      for (let i = 0; i < 360; i++) {
        t.update(dt, away);
        lowest = Math.min(lowest, a.speed, b.speed);
      }
      expect(lowest).toBeCloseTo(15);
    }
  });

  it('玩家從側面橫越，車身進入車道前 AI 已開始減速', () => {
    const t = makeTraffic();
    const c = insert(t, 0, 36, 12);
    for (let i = 0; i < 90; i++) {
      t.update(dt, { x: 0, z: -36 + 12 * i * dt, velocity: { x: 0, z: 12 }, heading: [0, 1] });
    }
    expect(c.speed).toBeLessThan(12);
  });

  it('無等待原因的車仍按原脫困時間回收', () => {
    const t = makeTraffic();
    insert(t, 0, 45, 0);
    for (let i = 0; i < (TRAFFIC.stuckSeconds + 1) * 60; i++) t.update(dt, away);
    expect(t.cars).toHaveLength(0);
  });
});

it('停車玩家煞停矩陣涵蓋車型、方向與初速', () => {
  for (const kind of ['car','bus'] as const) for (const speed of [5,12,20]) {
    for (const angle of [0,Math.PI/4,Math.PI/2,Math.PI]) {
      const t = makeTraffic();
      const car = insert(t,0,75,speed,kind);
      const hx = Math.cos(angle), hz = Math.sin(angle);
      const extent = Math.abs(hx)*2 + Math.abs(hz);
      let gap = Infinity;
      for (let i=0;i<60*22;i++) {
        t.update(dt,{x:0,z:0,heading:[hx,hz],halfExtents:[2,0.8,1]});
        gap = Math.min(gap,-car.x-carSize(kind).len/2-extent);
      }
      expect(gap).toBeGreaterThan(1.7);
      expect(car.speed).toBeLessThan(0.1);
      expect(t.cars).toContain(car);
    }
  }
});
