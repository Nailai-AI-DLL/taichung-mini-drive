import { beforeAll, expect, it } from 'vitest';
import { playableRoads } from '../../src/map/elevated';
import { rampChains } from '../../src/map/ramp-plans';
import { conditionRamps } from '../../src/map/ramp-geometry';
import { RoadIndex } from '../../src/map/road-index';
import { roadWayOf, type RoadWay } from '../../src/map/types';
import { readMapJson } from '../helpers/load-map';

const all = readMapJson('range-a', 'index.json').roads;
const watched = new Set(rampChains.flatMap((c) => [c.from, ...c.ids, c.to]));
const used = playableRoads(all).filter((r) => watched.has(r.osmId) || r.highway === 'trunk');
const original = new Map(used.map((r) => [r.osmId, roadWayOf(r)]));
const game = new Map(used.map((r) => [r.osmId, roadWayOf(r)]));
const point = (r: RoadWay, end = false) =>
  end ? [...r.points.slice(-2), r.elev!.at(-1)] : [...r.points.slice(0, 2), r.elev![0]];

beforeAll(() => conditionRamps([...game.values()]));

it.each(rampChains)('$name 從 $from 到 $to 保留兩端與接縫，無短折返或脫離走廊', ({ ids }) => {
  const rows = ids.map((id) => game.get(id)!);
  const ref = new RoadIndex(ids.map((id) => original.get(id)!));
  expect(point(rows[0])).toEqual(point(original.get(ids[0])!));
  expect(point(rows.at(-1)!, true)).toEqual(point(original.get(ids.at(-1)!)!, true));
  rows.slice(1).forEach((r, i) => expect(point(rows[i], true)).toEqual(point(r)));
  const pts = rows.flatMap((r, part) => {
    expect(r.elev!.length * 2).toBe(r.points.length);
    expect(Math.max(...r.elev!)).toBeGreaterThan(0.05);
    return r.elev!.map((y, i) => [r.points[2 * i], r.points[2 * i + 1], y]).slice(part ? 1 : 0);
  });
  let angle = 0,
    gap = 0,
    shortest = Infinity;
  for (const [i, [x, z, y]] of pts.entries()) {
    expect(Number.isFinite(x + z + y) && y >= 0).toBe(true);
    gap = Math.max(gap, Math.min(...ref.near(x, z).map((q) => q.distance)));
    if (!i) continue;
    const dx = x - pts[i - 1][0],
      dz = z - pts[i - 1][1];
    shortest = Math.min(shortest, Math.hypot(dx, dz));
    if (i + 1 === pts.length) continue;
    const vx = pts[i + 1][0] - x,
      vz = pts[i + 1][1] - z;
    angle = Math.max(angle, Math.abs(Math.atan2(dx * vz - dz * vx, dx * vx + dz * vz)));
  }
  expect(shortest).toBeGreaterThan(1);
  expect((angle * 180) / Math.PI).toBeLessThan(32);
  expect(gap).toBeLessThan(7.3);
});

it('崇德上匝道只在末端加密，不改原圖或未列入驗收的車道', () => {
  const id = 232340444;
  expect(game.get(id)!.points.length).toBeGreaterThan(original.get(id)!.points.length);
  expect(roadWayOf(all.find((r) => r.osmId === id)!)).toEqual(original.get(id));
  const links = new Set(rampChains.flatMap((c) => c.ids));
  for (const [way, r] of original) if (!links.has(way)) expect(game.get(way)).toEqual(r);
});

it('南屯五權西路平面迴轉須完整保留承接道與零高程', () => {
  const ids = [283891716, 617530099, 617530100];
  const roads = ids.map(id => all.find(r => r.osmId === id)!);
  const link = roads[1];
  expect(link.elev).toEqual([0, 0, 0]);
  expect(playableRoads(roads)).toContain(link);
  expect(playableRoads(roads.slice(1))).not.toContain(link);
  expect(playableRoads(roads.slice(0, 2))).not.toContain(link);
  expect(playableRoads([...roads, link])).not.toContain(link);
  expect(playableRoads([roads[0], {...link, elev: [0, 1, 0]}, roads[2]])).toHaveLength(2);
});
