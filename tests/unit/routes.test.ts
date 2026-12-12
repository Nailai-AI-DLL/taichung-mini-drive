import { expect, it } from 'vitest';
import { DirectedRoutes } from '../../src/game/routes';
import { RoadIndex } from '../../src/map/road-index';
import type { RoadWay } from '../../src/map/types';

function way(osmId: number, points: number[], oneway = false, layer = 0): RoadWay {
  return { osmId, points, name: '', nameEn: '', highway: 'primary', width: 8, oneway, layer };
}

it('路段內的接送點不必繞到端點，尊重單行和通往路口的實際長度', () => {
  const roads = new DirectedRoutes(new RoadIndex([
    way(1, [0, 0, 100, 0], true), way(2, [100, 0, 100, 100]),
  ]));
  const reach = roads.from({ x: 20, z: 0 });
  expect(reach({ x: 60, z: 0 })).toBe(40);
  expect(reach({ x: 10, z: 0 })).toBe(Infinity);
  expect(reach({ x: 100, z: 60 })).toBe(140);
  expect(roads.from({ x: 100, z: 60 })({ x: 100, z: 10 })).toBe(50);
});

it('相同投影的橋下道路不能當成匝道，斷路或路網外不選取', () => {
  const roads = new DirectedRoutes(new RoadIndex([
    way(1, [0, 0, 100, 0]), way(2, [100, 0, 100, 100], false, 1), way(3, [400, 0, 500, 0]),
  ]));
  const reach = roads.from({ x: 50, z: 0 });
  expect(reach({ x: 100, z: 60, relativeY: 8 })).toBe(Infinity);
  expect(reach({ x: 480, z: 0 })).toBe(Infinity);
  expect(reach({ x: 200, z: 400 })).toBe(Infinity);
});
