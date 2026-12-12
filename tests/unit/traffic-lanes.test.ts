import { describe, expect, it } from 'vitest';
import { TRAFFIC } from '../../src/config/traffic';
import { bridgeLaneOffset } from '../../src/map/bridge-profile';
import type { RoadWay } from '../../src/map/types';
import { Traffic, type TrafficCar } from '../../src/traffic/traffic';

function street(id: number, points: number[], changes: Partial<RoadWay> = {}): RoadWay {
  return {
    osmId: id,
    name: 'r' + id,
    nameEn: '',
    highway: 'primary',
    width: 12,
    spd: 36,
    oneway: false,
    lanes: 2,
    points,
    ...changes,
  };
}
const approach = street(1, [-60, 0, 0, 0]);
const inner = 1.425,
  outer = 4.275;
function run(ways: RoadWay[], lane: number, straight = 1, kind: TrafficCar['kind'] = 'car', random = 0.95) {
  const t = new Traffic(ways, () => random, { ...TRAFFIC, count: 0, straight });
  const c: TrafficCar = {
    id: 1,
    kind,
    way: 0,
    dir: 1,
    from: 0,
    lane,
    x: -20,
    y: 0,
    z: lane,
    heading: 0,
    s: 40,
    cruise: 10,
    speed: 10,
    pace: 1,
    color: 0,
    stuck: 0,
  };
  t.cars.push(c);
  let prev = t.target(c),
    maxStep = 0,
    maxSpeed = 0;
  const trail = [];
  for (let i = 0; i < 240; i++) {
    const { x, z } = c;
    t.update(1 / 60, { x: 20, z: -50, y: -90 });
    if (!t.cars.length) break;
    const aim = t.target(c);
    maxStep = Math.max(maxStep, Math.hypot(aim.x - prev.x, aim.z - prev.z));
    maxSpeed = Math.max(maxSpeed, Math.hypot(c.x - x, c.z - z) * 60);
    trail.push([c.x, c.z]);
    prev = aim;
  }
  return { c, t, maxStep, maxSpeed, trail };
}
describe('路口車道及轉彎軌跡', () => {
  it.each([inner, outer])('同規格跨段保持車道 %s，不受切段 ID、折線反向或亂數影響', (lane) => {
    for (const id of [1, 9])
      for (const random of [0.03, 0.95]) {
        const { c, maxStep } = run([approach, street(id, [60, 0, 0, 0])], lane, 1, 'car', random);
        expect(c.way).toBe(1);
        expect(c.dir).toBe(-1);
        expect(c.lane).toBeCloseTo(lane);
        expect(maxStep).toBeLessThan(0.17);
      }
  });
  it('原折線在路口拐彎時優先選正前方，排除近反向出口及逆向單行道', () => {
    const bend = street(1, [-60, 0, 0, 0, 0, 60]);
    const ways = [
      bend,
      street(2, [0, 0, -55, 1]),
      street(3, [60, 0, 0, 0], { oneway: true }),
      street(4, [0, 0, 60, 1]),
    ];
    expect(run(ways, outer).c.way).toBe(3);
    expect(run(ways, outer, 0).c.way).toBe(0);
  });
  it('只在有剩餘車道時保持原序號，縮減車道平順收束', () => {
    const { c, maxStep } = run([approach, street(2, [0, 0, 60, 0], { width: 6, lanes: 1 })], outer);
    expect(c.lane).toBeCloseTo(1.35);
    expect(maxStep).toBeLessThan(0.19);
  });
  it.each([1, -1])('內道左轉、外道右轉，穿越路口不瞬移或切到路緣外 %i', (sign) => {
    const lane = sign > 0 ? outer : inner;
    const { c, maxStep, maxSpeed, trail } = run(
      [approach, street(2, [0, -60, 0, 0, 0, 60]), street(3, [0, 0, 60, 0])],
      lane,
      0,
    );
    expect(c.way).toBe(1);
    expect(c.dir).toBe(sign);
    expect(c.lane).toBeCloseTo(lane);
    expect(maxStep).toBeLessThan(0.18);
    expect(maxSpeed).toBeLessThan(10.3);
    expect(trail.every(([x, z]) => Math.abs(z) <= 6 || Math.abs(x) <= 6)).toBe(true);
  });
  it('雙向死巷迴轉，單向死巷移除，公車不進小路', () => {
    const { c, maxStep } = run([approach], inner);
    expect(c.dir).toBe(-1);
    expect(maxStep).toBeLessThan(0.18);
    expect(run([{ ...approach, oneway: true }], inner).t.cars).toHaveLength(0);
    const bus = run(
      [approach, street(2, [0, 0, 0, 60], { highway: 'residential' }), street(3, [0, 0, 60, 0])],
      outer,
      0,
      'bus',
    );
    expect(bus.c.way).toBe(2);
  });
  it('高架橋變寬時仍由橋板斷面保持原車道', () => {
    const bridge = [
      { anchor: [0, 0] as [number, number], innerHalfWidth: 5 },
      { anchor: [60, 0] as [number, number], innerHalfWidth: 5 },
    ];
    const a = { ...approach, oneway: true, bridge },
      b = street(2, [0, 0, 60, 0], { oneway: true, width: 14, bridge });
    const { c } = run([a, b], bridgeLaneOffset(a, 0.5));
    expect(c.lane).toBeCloseTo(bridgeLaneOffset(b, 0.5));
  });
});
