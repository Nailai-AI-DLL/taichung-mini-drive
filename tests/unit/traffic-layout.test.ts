import { describe, expect, it } from 'vitest';
import { TRAFFIC } from '../../src/config/traffic';
import { EDGE_INSET, LINE_W, DOUBLE_GAP, STOP_W } from '../../src/config/street';
import { markedLanes } from '../../src/map/lane-layout';
import type { RoadWay } from '../../src/map/types';
import { Traffic, mulberry32, type TrafficCar } from '../../src/traffic/traffic';
import { generateStreet, lanePlan, type StreetWay } from '../../tools/map-build/lib/street';

function way(width: number, overrides: Partial<RoadWay> = {}): RoadWay {
  return {
    osmId: 1, name: '測試道路', nameEn: '', highway: 'tertiary', oneway: false,
    points: [-400, 0, 400, 0], width, ...overrides,
  };
}

function sample(w: RoadWay) {
  // 只有一個 100 m 候選網格，縮小抽樣半徑，讓固定亂數覆蓋每條車道。
  const t = new Traffic([w], mulberry32(31), { ...TRAFFIC, spawnMin: 80, spawnMax: 80, busShare: 1, count: 0 });
  const centers = new Set<number>(), kinds = new Set<string>();
  for (let i = 0; i < 60; i++) {
    const c = t.spawn(0, 0);
    if (!c) continue;
    centers.add(+c.lane.toFixed(3));
    kinds.add(c.kind);
    t.clear();
  }
  return { centers: [...centers].sort((a, b) => a - b), kinds: [...kinds] };
}

describe('斷面、車道線與車身寬度', () => {
  it('未標車道數時，大興路 10 m 每向一車道，12 m 外側慢車道不排入一般車', () => {
    for (const width of [10, 12]) {
      const w = way(width);
      const marks = lanePlan({ ...w, sidewalk: 2 });
      expect(marks.filter(m => !m.c && m.d)).toHaveLength(0);
      expect(marks.filter(m => !m.c && !m.d).map(m => m.o)).toEqual(width === 12 ? [3.3, -3.3] : []);
      expect(sample(w).centers).toEqual([1.65]);
    }
  });

  it('單行道按左邊線排車，緊貼對向時依雙黃線起點，汽車不進入外側慢車道', () => {
    for (const shared of [undefined, 4.6]) {
      const ls = shared === undefined ? undefined : -(shared - LINE_W - DOUBLE_GAP / 2);
      const w = way(11, { oneway: true, ls });
      const { start, count, width } = markedLanes(w);
      const stripes = lanePlan({ ...w, sidewalk: 1 }, shared).map(m => -m.o);
      expect(start).toBeCloseTo(ls ?? -5.5 + EDGE_INSET);
      expect(stripes[0]).toBeCloseTo(start + width);
      const actual = sample(w);
      expect(actual.centers).toHaveLength(count);
      for (const [i, x] of actual.centers.entries()) {
        expect(x).toBeCloseTo(start + width * (i + 0.5));
        expect(x + TRAFFIC.bus.size[2] / 2).toBeLessThanOrEqual(start + count * width);
      }
    }
    expect(sample(way(9, { oneway: true })).centers).toEqual([-2.55, 0.75]);
    expect(sample(way(3.3, { oneway: true })).centers).toEqual([0]);
  });

  it('10 m 單行道路口，兩車道公車都落在停止線之內及機慢車道分隔線左側', () => {
    const main: StreetWay = {
      id: 1, name: '主路', highway: 'secondary', oneway: true, width: 10, sidewalk: 0,
      nodes: [1, 2, 3], line: [[-100, 0], [0, 0], [100, 0]],
    };
    const cross: StreetWay = {
      ...main, id: 2, name: '支路', oneway: false, nodes: [4, 2, 5], line: [[0, -100], [0, 0], [0, 100]],
    };
    const strips = generateStreet([main, cross], []).strips.filter(s => s.way === main.id);
    const [a, b] = strips.find(s => s.m.length === 1 && s.m[0].w === STOP_W)!.pts;
    const slow = strips.flatMap(s => s.m).find(m => !m.c && !m.d && m.w === LINE_W)!;
    const { centers } = sample(way(10, { oneway: true }));
    expect(centers).toEqual([-3.05, 0.25]);
    for (const offset of centers) {
      expect(offset - TRAFFIC.bus.size[2] / 2).toBeGreaterThan(a[1]);
      expect(offset + TRAFFIC.bus.size[2] / 2).toBeLessThan(Math.min(b[1], -slow.o));
    }
  });

  it.each(['unclassified', 'living_street', 'tertiary', 'residential'])('雙向窄巷 %s 不生成、不轉入，單行仍可通車', highway => {
    expect(sample(way(3, { highway, lanes: 1 })).centers).toHaveLength(0);
    expect(sample(way(3, { highway, oneway: true })).centers).toEqual([0]);
    expect(turnInto(way(4, { highway }), 'car')).toBe(0);
  });

  it('昌平路二段 5 m 雙向僅容一般車，公車不生成也不轉入，6 m 保留公車', () => {
    const narrow = way(5, { lanes: 1 });
    expect(sample(narrow)).toEqual({ centers: [1.1], kinds: ['car'] });
    expect(turnInto(narrow, 'bus')).toBe(0);
    expect(turnInto(narrow, 'car')).toBe(1);
    const wide = way(6, { lanes: 1 });
    expect(sample(wide).kinds).toEqual(['bus']);
    expect(turnInto(wide, 'bus')).toBe(1);
  });

  it('龍門路短單行段從共同分界起算，公車寬度不足時保留一般車', () => {
    const w = way(5.31, { oneway: true, lanes: 1, ls: 0.13 });
    expect(sample(w).kinds).toEqual(['car']);
    expect(turnInto(w, 'bus')).toBe(0);
  });
});

function turnInto(w: RoadWay, kind: TrafficCar['kind']) {
  const t = new Traffic([
    way(8, { points: [-60, 0, 0, 0, 60, 0] }),
    { ...w, osmId: 2, points: [0, 0, 0, 60] },
  ], mulberry32(17), { ...TRAFFIC, count: 0, straight: 0 });
  const car: TrafficCar = {
    id: 1, way: 0, from: 0, dir: 1, s: 40, x: -20, z: 1.65, lane: 1.65,
    speed: 10, cruise: 10, pace: 1, heading: 0, color: 0, stuck: 0, kind,
  };
  t.cars.push(car);
  for (let k = 0; k < 180; k++) t.update(1 / 60, { x: 0, z: -90 });
  return car.way;
}
