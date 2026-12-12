import { describe, expect, it } from 'vitest';
import { KIND } from '../../src/config/buildings';
import { type WorldBuilding, type WorldRoad } from '../../src/map/types';
import { roundCorners } from '../../src/world/gen/extrude';
import { pointInPolygon, type Pt } from '../../src/world/gen/geom';
import { applyRoadClearance, BuildingAudit, buildingTop } from '../../tools/map-build/lib/building-audit';
import { indexBuildingRings } from '../../tools/map-build/lib/gov-buildings';
import { clearBuildingsOffRoads, netArea, validFootprint, type ClearRoad } from '../../tools/map-build/lib/building-footprint';

const box = (l: number, t: number, r: number, b: number): Pt[] => [[l, t], [r, t], [r, b], [l, b]];
const road: ClearRoad = { id: 12, pts: [[-40, 0], [40, 0]], highway: 'residential', width: 6 };
const quant = (ring: Pt[]) => ring.flatMap(([x, z]) => [x * 10, z * 10]);

describe('有限道路與建物拓撲', () => {
  it('巷道只擦到端帽時保留遠端兩翼，不會延伸成整面退縮', () => {
    const source = box(2.4, -25, 20, 25);
    const [r] = clearBuildingsOffRoads([source], [{ ...road, pts: [[-10, 0], [0, 0]] }]);
    expect(r.status).toBe('clipped');
    expect(netArea([r.ring])).toBeGreaterThan(netArea([source]) - 5);
    expect(pointInPolygon([2.5, 0], r.ring)).toBe(false);
    expect(pointInPolygon([2.5, -19], r.ring)).toBe(true);
    expect(pointInPolygon([2.5, 19], r.ring)).toBe(true);
    expect(r.roadIds).toEqual([12]);
  });

  it('切開的中庭留下凹口，內側中庭仍由正確的外框包覆', () => {
    const [r] = clearBuildingsOffRoads([box(0, 1, 24, 24)], [road], [[box(2, 2, 8, 8), box(12, 10, 18, 18)]]);
    expect(r.holes).toHaveLength(1);
    expect(pointInPolygon([5, 6], r.ring)).toBe(false);
    expect(validFootprint([r.ring, ...r.holes])).toBe(true);
    expect(netArea([r.ring, ...r.holes])).toBeCloseTo(24 * (24 - 3.3) - 6 * (8 - 3.3) - 6 * 8);
  });

  it('量化後越界的中庭即使不鄰路，也要修回開口並追蹤原因', () => {
    const outer = box(0, 0, 22, 20);
    const holes = [box(2, -1, 8, 8)];
    expect(validFootprint([outer, ...holes])).toBe(false);
    const [r] = clearBuildingsOffRoads([outer], [], [holes]);
    expect(r.reason).toBe('topology');
    expect(netArea([r.ring, ...r.holes])).toBe(392);
  });

  it('中庭內獨立道路離牆足夠時整棟保留', () => {
    const [r] = clearBuildingsOffRoads([box(-30, -30, 30, 30)], [{ ...road, pts: [[-5, 0], [5, 0]] }], [[box(-10, -10, 10, 10)]]);
    expect(r.status).toBe('ok');
  });

  it('凹形建物被人行道切成兩棟時保留每棟的中庭、來源、樓高和型態', () => {
    const source: Pt[] = [[0, 2], [30, 2], [30, 20], [20, 20], [20, 4], [12, 4], [12, 20], [0, 20]];
    const rings = [source, box(2, 7, 6, 13), box(23, 8, 27, 12)];
    const buildings: WorldBuilding[] = [{ id: 8_000_000_064, h: 96, g: 1, t: KIND.House, rings: rings.map(quant) }];
    const type = new Map([[buildings[0].id, '3']]);
    const worldRoad: WorldRoad = { ...road, name: '', nameEn: '', oneway: false, widthFrom: 'gov', osmId: 12, sidewalk: 1.5, pts: quant(road.pts) };
    const audit = new BuildingAudit();
    const events: unknown[] = [];
    audit.record = (...args) => events.push(args);
    applyRoadClearance(buildings, [worldRoad], type, audit, () => {});
    expect(buildings.map((b) => b.id)).toEqual([8_000_000_064, -(8_000_000_064 * 1024 + 1)]);
    for (const b of buildings) {
      expect(b.rings).toHaveLength(2);
      expect(b.h).toBe(96);
      expect(type.get(b.id)).toBe('3');
      expect(Math.min(...b.rings[0].filter((_, i) => i % 2))).toBe(48);
    }
    expect(events).toEqual([[buildings[0].id, 'clearance', expect.objectContaining({ roads: [12], children: [buildings[1].id] })]]);
  });

  it('高架淨空足夠才保留低樓，預留匝道或進入坡段仍須避讓且留來源', () => {
    const ring = box(-8, -5, 8, 5);
    const deck: ClearRoad = { ...road, elev: [8.5, 8.5], reserved: true };
    const top = buildingTop({ id: 11, h: 29, t: KIND.Low, rings: [quant(ring)] });
    const [low, high] = clearBuildingsOffRoads([ring, ring], [deck], [], [top, 8]);
    expect(low).toMatchObject({ status: 'ok', under: [12] });
    expect(high).toMatchObject({ status: 'removed', reserved: [12] });
    expect(clearBuildingsOffRoads([ring], [{ ...deck, elev: [8.5, 3] }], [], [top])[0].status).toBe('removed');
  });

  it('外環與中庭只共享一個頂點時挖小缺口，不留自交、也不填滿中庭', () => {
    const shell = box(-10, -10, 10, 10);
    const hole: Pt[] = [[0, -10], [6, 0], [0, 5], [-6, 0]];
    const [r] = clearBuildingsOffRoads([shell], [], [[hole]]);
    expect(validFootprint([r.ring, ...r.holes])).toBe(true);
    expect(netArea([r.ring, ...r.holes])).toBeCloseTo(netArea([shell, hole]), 0);
    expect(pointInPolygon([0, 0], r.ring)).toBe(false);
  });

  it('格網套疊保留跨原點、跨格與來源先後順序', () => {
    const rows = [1, 2].map((id) => ({ id, b: [-80, -10, 80, 10] as const, r: box(-80, -10, 80, 10) }));
    const find = indexBuildingRings(rows);
    for (const x of [-75, -50, 0, 50, 75]) expect(find([x, 0])?.id).toBe(1);
    expect(find([90, 0])).toBeUndefined();
  });

  it('道路形成的內凹角不會被美術圓角重新填入', () => {
    const concave: Pt[] = [[0, 0], [10, 0], [10, 10], [5, 10], [5, 5], [0, 5]];
    expect(roundCorners(concave)).toContainEqual([5, 5]);
  });
});

describe('市府建物擦角避讓', () => {
  const source = box(-10, -0.5, 10, 20);
  const courtyard = box(-2, 10, 2, 14);
  it('只保留實測建物的完整主體與內院，清出整個路幅及緩衝', () => {
    const [a,b] = clearBuildingsOffRoads([source, source], [{ ...road, sidewalk: 1 }],
      [[courtyard], [courtyard]], [], [true, false]);
    expect(a).toMatchObject({ status: 'clipped', recoveredCorner: true, reason: 'clearance', extra: [] });
    expect(validFootprint([a.ring, ...a.holes])).toBe(true);
    expect(a.holes).toHaveLength(1);
    expect(netArea([a.ring, ...a.holes])).toBeCloseTo(20 * (20 - 4.3) - 16);
    expect(b).toMatchObject({ status: 'removed', reason: 'centreline' });
  });

  it('不恢復穿越主體、預留匝道、橋面淨空不足或穿樓服務道的案例', () => {
    const crossing: ClearRoad = { ...road, pts: [[0,-20],[0,40]] };
    for (const roads of [[crossing], [{...road, reserved:true}], [{...road, elev:[3,3]}],
        [road, {...crossing, highway:'service'}]]) {
      expect(clearBuildingsOffRoads([source], roads, [], [10], [true])[0])
        .toMatchObject({status:'removed', reason:'centreline'});
    }
  });
});

it('分段校正的完整步道保留市府外牆與內院，量化後仍不侵入人行道', () => {
  const edge = { ...road, profiled: true, sidewalk: 1.5 };
  const ring = box(0,4,10,16), courtyard = box(2,6,8,12);
  const near = box(12,4.7,16,14);
  const [a,b,c,d] = clearBuildingsOffRoads([ring,ring,near,near],[edge],[[courtyard],[courtyard]],[],[true,false,true,false]);
  expect(Math.min(...a.ring.map(p=>p[1]))).toBeCloseTo(4.7);
  expect(netArea([a.ring,...a.holes])).toBeCloseTo(netArea([b.ring,...b.holes])+1);
  expect(a.holes).toHaveLength(1);
  expect(validFootprint([a.ring,...a.holes])).toBe(true);
  expect(c.status).toBe('ok');
  expect(d.status).toBe('clipped');
  for (const change of [{profiled:false},{bridge:true},{reserved:true},{highway:'service'},{sidewalk:1},{sidewalk:0}]) {
    const other={...edge,...change};
    const [r]=clearBuildingsOffRoads([box(0,2,10,14)],[other],[],[],[true]);
    expect(Math.min(...r.ring.map(p=>p[1]))).toBeCloseTo(3+other.sidewalk+0.3);
  }
});
