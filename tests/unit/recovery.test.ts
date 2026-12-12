import { beforeAll, describe, expect, it } from 'vitest';
import R from '@dimforge/rapier3d-compat';
import { createPhysicsWorld, FIXED_DT } from '../../src/physics/world';
import { Vehicle, NO_INPUT } from '../../src/vehicle/vehicle';
import { RoadIndex, nearestGroundHit } from '../../src/map/road-index';
import { roadWayOf, type RoadWay } from '../../src/map/types';
import { WorldSurface, snapToRoad, type ElevationSampler } from '../../src/world/surface';
import { PickupGame, pickSpot } from '../../src/game/pickup';
import { PICKUP } from '../../src/config/pickup';
import { isInterchangeRampEnabled } from '../../src/map/elevated';
import { readMapJson } from '../helpers/load-map';

function way(osmId: number, z: number, y = 0): RoadWay {
  return {
    osmId, name: '路段' + osmId, nameEn: '', highway: 'residential', width: 12, oneway: false,
    points: [-1000, z, 1000, z], elev: [y, y], layer: y ? 1 : 0,
  };
}

describe('大地圖、路層與道路重置', () => {
  it('外圈同層道路可優於內圈高架，距離上限包含最後一段非倍數半徑', () => {
    const index = new RoadIndex([way(1, 0, 10), way(2, 24)]);
    expect(index.nearest(0, 0, 25, 0)?.way.osmId).toBe(2);
    expect(index.nearest(0, 0, 22, 0)?.way.osmId).toBe(1);
    expect(index.nearest(0, 0, 0, 10)?.way.osmId).toBe(1);
    expect(index.nearest(0, 11, 5)).toBeNull();
    expect(new RoadIndex([way(8, 352)]).nearest(0, 0)?.way.osmId).toBe(8);
  });

  it('地面優先天花板為真正最短距離加 20 m，平手選穩定 ID', () => {
    for (const rows of [[way(7, 180), way(2, -20), way(1, 20), way(6, 0, 8.5)], [way(6, 0, 8.5), way(1, 20), way(2, -20), way(7, 180)]]) {
      const idx = new RoadIndex(rows);
      const hits = idx.near(0, 0, 300);
      expect(nearestGroundHit(hits)?.way.osmId).toBe(1);
      expect(nearestGroundHit(hits.reverse())?.way.osmId).toBe(1);
      expect(nearestGroundHit(hits, 19.9)?.way.osmId).toBe(6);
    }
    expect(nearestGroundHit([])).toBeNull();
  });

  it('全體景點同一停止點正序、反序與獨立排序結果相同', () => {
    const world = readMapJson('range-a');
    const roadIndex = new RoadIndex(world.roads.filter((r) => isInterchangeRampEnabled(r.highway, r.name)).map(roadWayOf));
    expect(world.places?.length).toBeGreaterThanOrEqual(82);
    for (const p of world.places ?? []) {
      const hits = roadIndex.near(p.px, p.pz, 120);
      const sorted = [...hits].sort((a, b) => a.distance - b.distance || a.way.osmId - b.way.osmId);
      const expected = sorted.find((h) => Math.abs(h.y) <= 0.1 && h.distance <= sorted[0].distance + 20) ?? sorted[0];
      expect(nearestGroundHit(hits)?.way.osmId, p.name).toBe(expected?.way.osmId);
      expect(nearestGroundHit(hits.reverse())?.way.osmId, p.name).toBe(expected?.way.osmId);
    }
  });

  it('橋下重置、顯式上橋及橫坡共構橋使用各自世界高度', () => {
    const sample: ElevationSampler = { sampleY: (x, z) => -23 + x * 0.01 + z * 0.15, sampleNormal: () => [0, 1, 0] };
    const upper = way(1, 0, 8.5);
    upper.bridge = [{ anchor: [-1000, 5], innerHalfWidth: 6 }, { anchor: [1000, 5], innerHalfWidth: 6 }];
    const idx = new RoadIndex([upper, way(2, 0)]);
    const spawn = { x: 0, z: 0, headingDeg: 0 };
    const surface = new WorldSurface({ json: { spawn } } as WorldSurface['world'], idx, sample);
    expect(surface.landingY(0, 0)).toBe(-23);
    expect(snapToRoad(idx, spawn, { x: 0, y: 0, z: 0 }, [1, 0], sample).y).toBeCloseTo(-23);
    expect(surface.snapToRoad({ x: 0, z: 0, y: 8.5 }, [1, 0]).y).toBeCloseTo(-23 + 0.75 + 8.5);
  });
});

describe('翻覆救援', () => {
  beforeAll(async () => { await R.init(); });
  it.each([-23.49, 0, 8.5, 40])('固定平台 y=%f，倒扣後扶正並回到原支撐面', (y) => {
    const pw = createPhysicsWorld(R, undefined, true);
    const platform = (h: number) => pw.world.createCollider(R.ColliderDesc.cuboid(100, 0.5, 100).setTranslation(0, h - 0.5, 0));
    platform(y);
    platform(y === 8.5 ? 0 : y + 8.5);
    const car = new Vehicle(pw, 0, 0, 90, undefined, y);
    car.body.setRotation({ x: 1, y: 0, z: 0, w: 0 }, true);
    let step = 0;
    for (; step < 240 && !car.autoRightCount; step++) {
      car.update(NO_INPUT, FIXED_DT);
      pw.world.step();
    }
    expect(car.autoRightCount).toBe(1);
    expect(car.position().y).toBeCloseTo(y + 0.9, 1);
    expect(car.upY()).toBeGreaterThan(0.98);
    for (let i = 0; i < 90; i++) {
      car.update(NO_INPUT, FIXED_DT);
      pw.world.step();
    }
    expect(car.contactY(4)).toBeCloseTo(y, 1);
    car.reset(0, 0, 90, y + 1);
    expect(car.contactY()).toBeUndefined();
    expect(car.supportY()).toBeCloseTo(y + 1);
    car.dispose();
    pw.world.free();
  });
});

describe('立體接送', () => {
  it('橋下乘客不能被橋上、離地或另一層的車接走，接人與送達都驗證', () => {
    const target = { x: 5, z: 0, label: '橋下', layer: 0, surfaceY: -23.49 };
    const game = new PickupGame(() => ({ ...target }));
    const pos = { ...target, speedKmh: 0 };
    game.start({ x: -500, z: 0 });
    for (const phase of ['pickup', 'dropoff']) {
      for (const player of [{ ...pos, surfaceY: pos.surfaceY + 8.5 }, { ...pos, layer: 1 }, { ...pos, surfaceY: undefined }]) {
        game.update(FIXED_DT, player);
        expect(game.phase).toBe(phase);
      }
      game.update(FIXED_DT, { ...pos, surfaceY: pos.surfaceY + 0.5 });
    }
    expect(game.phase).toBe('success');
    expect(game.respect).toBe(1);
  });

  it('一般路邊抽點排除高架與爬坡段，重置維持原懲罰，換局清除撞擊冷卻', () => {
    const uphill = { ...way(3, 0), elev: [0, 5] };
    expect(pickSpot([way(2, 0, 8.5), uphill], { x: 0, z: 0 }, () => 0.7)).toBeNull();
    const game = new PickupGame(() => ({ x: 500, z: 0, label: '甲' }));
    game.start({ x: 0, z: 0 });
    game.hit('reset');
    expect(game.impatience).toBe(PICKUP.resetPenalty);
    game.hit('car');
    game.start({ x: 0, z: 0 });
    game.hit('car');
    expect(game.impatience).toBe(PICKUP.hitCar);
  });
});
