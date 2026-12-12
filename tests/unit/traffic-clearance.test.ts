import { it, expect } from 'vitest';
import { TRAFFIC } from '../../src/config/traffic';
import { occupied } from '../../src/traffic/clearance';
import type { TrafficCar } from '../../src/traffic/traffic';

it('轉彎只要車角切入即暫緩，忽略自己、不同層與相鄰車道', () => {
  const me = { x: 0, y: 0, z: 0, kind: 'bus', heading: 0 } as TrafficCar;
  const next = { x: 3, y: 0, z: 3.3, kind: 'car', heading: 0 } as TrafficCar;
  const check = (yaw: number, y = 0) => occupied([me, next], me, TRAFFIC, 0, y, 0, yaw);
  expect(check(0)).toBe(false);
  expect(check(Math.PI / 4)).toBe(true);
  expect(check(Math.PI / 4, 6)).toBe(false);
  expect(check(-Math.PI / 4)).toBe(false);
});
