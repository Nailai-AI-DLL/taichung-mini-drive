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

it('往地圖外的單行道可到達但無法接續下一單，不從隔壁反向道路或橋下偷接', () => {
  const roads = new DirectedRoutes(new RoadIndex([
    way(1, [0, 0, 300, 0]),
    way(2, [300, 0, 380, 0, 400, 0], true),
    way(3, [400, 12, 300, 0], true),
    way(4, [400, 0, 300, 0], true, 1),
    way(5, [300, 0, 300, -50]),
  ]));
  const home = { x: 20, z: 0 };
  const outbound = roads.from(home), returns = roads.canReach(home);
  const stop = { x: 330, z: -4 };
  expect(outbound(stop)).toBe(310);
  expect(returns(stop)).toBe(false);
  expect(returns({ x: 380, z: 0 })).toBe(false);
  expect(returns({ x: 350, z: 6 })).toBe(true);
  expect(returns({ x: 300, z: -49 })).toBe(true);
  expect(returns({ x: 300, z: 0 })).toBe(true);
  expect(returns({ x: 800, z: 0 })).toBe(false);
});

it('回程允許循單行環路繞回，單行段中間的目的地只接受前方可到的起點', () => {
  const roads = new DirectedRoutes(new RoadIndex([
    way(1, [0, 0, 100, 0], true),
    way(2, [100, 0, 100, 100, 150, 100, 100, 0], true),
  ]));
  const inner = roads.canReach({ x: 50, z: 0 });
  expect(inner({ x: 20, z: 0 })).toBe(true);
  expect(inner({ x: 80, z: 0 })).toBe(false);
  const loop = roads.canReach({ x: 100, z: 40 });
  expect(loop({ x: 100, z: 90 })).toBe(true);
  expect(loop({ x: 80, z: 0 })).toBe(true);
  expect(roads.canReach({ x: 1000, z: 0 })({ x: 20, z: 0 })).toBe(false);
});
