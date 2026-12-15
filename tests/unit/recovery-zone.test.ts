import { expect, it } from 'vitest';
import { compatibleDeck, recoveryZone } from '../../src/vehicle/recovery';

it('keeps recovery poses inside tile bounds on four sides and corners', () => {
  const zone = (x: number, z: number) => recoveryZone([-10,-20,10,20], x, z);
  for (const [x,z] of [[-11,0],[10,0],[0,-21],[0,20],[NaN,0],[0,Infinity]])
    expect(zone(x,z)).toBe('outside');
  for (const x of [-10,9]) for (const z of [-20,19]) expect(zone(x,z)).toBe('edge');
  for (const x of [-7,7]) for (const z of [-17,17]) expect(zone(x,z)).toBe('safe');
});

it('rejects cross-deck resets including stacked bridges', () => {
  for (const [from,to] of [[0,8],[8,0],[7,12],[-4,0],[NaN,0]])
    expect(compatibleDeck(from,to,1.8)).toBe(false);
  expect(compatibleDeck(8,8.2,1.8)).toBe(true);
  expect(compatibleDeck(0.1,0,1.8)).toBe(true);
});
