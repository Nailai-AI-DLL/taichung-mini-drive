import { it, expect } from 'vitest';
import { NO_INPUT } from '../../src/vehicle/vehicle';
import { postedSpeed, motionLabel } from '../../src/ui/hud';
import type { RoadHit } from '../../src/map/road-index';

it('路名切換、離開路面或圖資未提供時不顯示速限', () => {
  const hit = { way: { name: '惠來路二段', width: 24, spd: 40 }, distance: 11 } as RoadHit;
  expect(postedSpeed(hit, hit.way.name)).toBe(40);
  expect(postedSpeed(hit, '市政路')).toBeUndefined();
  expect(postedSpeed({ ...hit, distance: 13 }, hit.way.name)).toBeUndefined();
  expect(postedSpeed(null, '')).toBeUndefined();
  for (const spd of [undefined, 0, NaN, -20, Infinity]) {
    expect(postedSpeed({ ...hit, way: { ...hit.way, spd } }, hit.way.name)).toBeUndefined();
  }
});

it('分辨倒車、換向減速、同按煞車、手煞車及靜止漂移', () => {
  expect(motionLabel(-0.23, NO_INPUT)).toBe('停止');
  expect(motionLabel(-6, { ...NO_INPUT, brake: 1 })).toBe('倒車');
  expect(motionLabel(-6, { ...NO_INPUT, throttle: 1 })).toBe('煞車');
  expect(motionLabel(20, { ...NO_INPUT, throttle: 1 })).toBe('前進');
  expect(motionLabel(20, { ...NO_INPUT, brake: 1 })).toBe('煞車');
  expect(motionLabel(0, { ...NO_INPUT, throttle: 1, brake: 1 })).toBe('煞車');
  expect(motionLabel(60, { ...NO_INPUT, handbrake: true })).toBe('手煞車');
});
