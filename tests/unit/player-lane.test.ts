import { expect, it } from 'vitest';
import { RoadIndex } from '../../src/map/road-index';
import { playerLane } from '../../src/map/player-lane';

const road = {
  osmId: 1, name: '雙向', nameEn: '', highway: 'residential',
  points: [-40, 0, 40, 0], width: 12, lanes: 2, oneway: false,
};
const point = { x: 0, z: 0, headingDeg: 90 };
const index = new RoadIndex([road]);

it('右側車道依實際前進方向與標線決定，重複回位不會一直偏移', () => {
  const east = playerLane(index, point);
  expect(east.z).toBeCloseTo(1.425);
  expect(playerLane(index, east)).toEqual(east);
  expect(playerLane(index, { ...point, headingDeg: 270 }).z).toBeCloseTo(-1.425);
});

it('短轉角、已被佔用、非道路方向、窄巷、單行道、橋板及缺值保留原位', () => {
  const end = { ...point, x: 39 };
  expect(playerLane(index, end)).toEqual(end);
  expect(playerLane(index, point, () => false)).toEqual(point);
  expect(playerLane(index, { ...point, headingDeg: 0 }).z).toBe(0);
  for (const fields of [{ width: 4 }, { lanes: undefined }, { oneway: true }, { layer: 1 }, { elev: [1, 0] }]) {
    expect(playerLane(new RoadIndex([{ ...road, ...fields }]), point)).toEqual(point);
  }
});
