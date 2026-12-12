import { expect, it } from 'vitest';
import { RoadIndex } from '../../src/map/road-index';
import { TrafficSignals, type SignalPole } from '../../src/traffic/signals';
import { applyWorldTile, unloadWorldTile, type WorldTileJson } from '../../src/map/tiles';
import { decodeWorld } from '../../src/world/chunks';

const pole: SignalPole = { p: [-0.96, 4.72], a: -Math.PI / 2, arm: 2.8 };
const fixture = () =>
  decodeWorld({
    version: 2,
    meta: {
      area: 'test',
      chunkSize: 250,
      bounds: [-1000, -1000, 1000, 1000],
      origin: { e: 0, n: 0 },
      originLonLat: [0, 0],
      osmTimestamp: '',
      builtAt: '',
      stats: {},
    },
    spawn: { x: 0, z: 0, headingDeg: 0, label: '' },
    roads: [
      {
        osmId: 31,
        name: '甲路',
        nameEn: '',
        highway: 'primary',
        oneway: false,
        width: 8,
        sidewalk: 1,
        widthFrom: 'default',
        pts: [-1000, 0, 1000, 0],
      },
    ],
    buildings: [],
    areas: [],
    waterways: [],
    landmarks: [],
  });
function tile(pts = [1, 0, 1, 37], width = 40): WorldTileJson {
  return {
    tx: 0,
    tz: 0,
    buildings: [],
    street: {
      strips: [{ pts, m: [{ c: 0, d: 0, o: 0, w: width }] }],
      crosswalks: [],
      medians: [],
    },
  };
}

it('跨磚白線到達、卸載、重載後重選停止位置，燈色與倒數不中斷', () => {
  const world = fixture();
  const s = new TrafficSignals(new RoadIndex(world.roads), world);
  s.setChunk('-1,0', [pole]);
  const head = () => s.snapshot()[0];
  for (let i = 0; i < 3 && head().color !== 'red'; i++) s.step(head().remaining);
  expect(head().color).toBe('red');
  const before = head();
  expect(before.stopLineMatched).toBe(false);
  expect(before.x).toBeCloseTo(0.04);
  const room = (x: number, z: number) => s.room(world.roads[0], x, z, 1, 0, 2, 1, 45, 8, 9, 0.25);
  expect(room(-10, 2)).toBeCloseTo(7.19);
  for (let i = 0; i < 2; i++) {
    applyWorldTile(world, tile());
    expect(head()).toMatchObject({
      stopLineMatched: true,
      stopLine: [
        [0.1, 0],
        [0.1, 3.7],
      ],
      remaining: before.remaining,
      color: 'red',
    });
    expect(head().stopLineShift).toBeCloseTo(0.06);
    expect(room(-10, 2)).toBeCloseTo(7.05);
    expect(room(-10, -2)).toBe(Infinity);
    expect(room(-1, 2)).toBe(Infinity);
    unloadWorldTile(world, 0, 0);
    expect(head()).toEqual(before);
  }
  s.setChunk('-1,0');
  expect(s.snapshot()).toEqual([]);
});

it('不配對對向、過遠、平行、非停止線與高架層，單行道可使用全幅白線', () => {
  const world = fixture();
  const s = new TrafficSignals(new RoadIndex(world.roads), world);
  s.setChunk('-1,0', [pole]);
  for (const row of [tile([1, 37, 1, 0]), tile([15, 0, 15, 37]), tile([-25, 37, 1, 37]), tile(undefined, 15)]) {
    applyWorldTile(world, row);
    expect(s.snapshot()[0].stopLineMatched).toBe(false);
  }
  applyWorldTile(world, tile([1, -37, 1, 37]));
  const oneway = { ...world.roads[0], oneway: true };
  for (const layer of [0, 1]) {
    const signals = new TrafficSignals(new RoadIndex([{ ...oneway, layer }]), world);
    signals.setChunk('-1,0', [pole]);
    expect(signals.snapshot()[0].stopLineMatched).toBe(!layer);
    if (layer) expect(signals.snapshot()[0].way).toBeUndefined();
  }
});

it('兩條同向停止線不會透過對向燈串成同一路口，左右平行車道仍共用相位', () => {
  const world = fixture();
  const roads = new RoadIndex([world.roads[0], { ...world.roads[0], osmId: 32, points: [-100, 10, 100, 10] }]);
  const s = new TrafficSignals(roads);
  s.setChunk('a', [
    { ...pole, p: [-11, 4.7] },
    { ...pole, p: [29, 4.7] },
    { ...pole, p: [29, 14.7] },
    { ...pole, p: [51, -4.7], a: Math.PI / 2 },
  ]);
  const row = (x: number, z: number) => s.snapshot().find((h) => h.p[0] === x && h.p[1] === z)!;
  expect(row(-11, 4.7).junction).not.toBe(row(29, 4.7).junction);
  expect(row(29, 4.7).junction).toBe(row(29, 14.7).junction);
  expect(row(29, 4.7).junction).toBe(row(51, -4.7).junction);
});
