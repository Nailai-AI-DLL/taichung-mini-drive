import { expect, it } from 'vitest';
import { QUANT, type WorldRoad } from '../../src/map/types';
import type { Pt } from '../../src/world/gen/geom';
import { applySectionProfiles, mixedStreets } from '../../tools/map-build/lib/section-profiles';
import { setbackProfiles } from '../../tools/map-build/lib/setback-profiles';
import { lanePlan } from '../../tools/map-build/lib/street';
import { readMapJson } from '../helpers/load-map';

const rule = mixedStreets[0];
function fixture() {
  const road: WorldRoad = {
    name: rule.name,
    nameEn: 'Section 1, Xiangshang South Road',
    osmId: rule.osmId,
    width: 12,
    sidewalk: 4,
    widthFrom: 'gov',
    highway: 'residential',
    lanes: 1,
    oneway: false,
    spd: 40,
    pts: [-3233, 23289, -3338, 23297, -3973, 23282, -4463, 23282, -5012, 23286, -6178, 23288, -7151, 23274],
  };
  const line: Pt[] = Array.from({ length: 7 }, (_, i) => [road.pts[2 * i] / QUANT, road.pts[2 * i + 1] / QUANT]);
  return { ways: [{ id: road.osmId, line, nodes: [10, 11, 12, 13, 14, 15, 16], pieces: [road] }], roads: [road] };
}
it('向上南路只調中間三個街廓，保留兩端、接點、車道與來源', () => {
  const { roads, ways } = fixture();
  const original = structuredClone(roads[0]);
  const audit = applySectionProfiles(roads, ways, [], [rule]);
  expect(audit[0].before).toEqual(original);
  expect(roads.map((r) => r.width + r.sidewalk * 2)).toEqual([20, 10, 20]);
  expect(ways.map((w) => w.nodes)).toEqual([
    [10, 11],
    [11, 12, 13, 14],
    [14, 15, 16],
  ]);
  expect(roads.flatMap((r, i) => r.pts.slice(i ? 2 : 0))).toEqual(original.pts);
  for (const [i, r] of roads.entries()) {
    expect(r).toMatchObject({ osmId: rule.osmId, spd: 40, lanes: 1 });
    expect(ways[i].pieces[0]).toBe(r);
    expect(lanePlan(r).every((m) => Math.abs(m.o) + m.w / 2 <= r.width / 2)).toBe(true);
  }
  expect(applySectionProfiles(roads, ways, [], [rule])).toHaveLength(0);
});
it('不覆蓋原始路幅已變、手動覆寫、橋面、裁切、重疊或不完整的路段', () => {
  for (const patch of [
    { width: 11 },
    { widthFrom: 'override' as const },
    { elev: [0, 8] },
    { layer: 1 },
    { pts: [0, 1, 2, 3] },
  ]) {
    const { roads, ways } = fixture();
    Object.assign(roads[0], patch);
    expect(applySectionProfiles(roads, ways, [], [rule])).toHaveLength(0);
  }
  const { roads, ways } = fixture();
  expect(applySectionProfiles(roads, ways, [], [rule, rule])).toHaveLength(0);
  expect(applySectionProfiles(roads, ways, [], [rule], new Set([rule.osmId]))).toHaveLength(0);
  expect(roads).toHaveLength(1);
});
it('套用軸移時鎖住行穿線節點，產生的新點不占用既有節點', () => {
  const { roads, ways } = fixture();
  applySectionProfiles(roads, ways, [{ nodes: [12, -1] }], [{ ...rule, shift: 2 }]);
  expect(ways[1].line[ways[1].nodes.indexOf(12)]).toEqual([-397.3, 2328.2]);
  expect(ways[1].nodes).not.toContain(-1);
  expect(ways[1].nodes.some((n) => n < -1)).toBe(true);
});
it('真實圖資的寬窄段與量化接點可重播', () => {
  const actual = readMapJson('range-a', 'index.json').roads.filter((r) => r.osmId === rule.osmId);
  const { roads, ways } = fixture();
  const raw = structuredClone(roads);
  applySectionProfiles(roads, ways, [], [rule]);
  expect(actual).toEqual(actual.length === 1 ? raw : roads);
});

it('同步退縮處理的 47 段均可由原軸套用，發布後能對回量化路段', () => {
  const planned = [...mixedStreets, ...setbackProfiles];
  const all = readMapJson('range-a', 'index.json').roads;
  const ids = new Set(planned.map((p) => p.osmId));
  expect(ids.size).toBe(43);
  expect(planned).toHaveLength(47);
  const roads = all.filter((r) => ids.has(r.osmId));
  if (roads.length === ids.size && roads.find((r) => r.osmId === rule.osmId)!.pts.length === 14) {
    let n = 0;
    const ways = roads.map((r) => ({
      id: r.osmId,
      pieces: [r],
      line: Array.from({ length: r.pts.length / 2 }, (_, i): Pt => [r.pts[i * 2] / QUANT, r.pts[i * 2 + 1] / QUANT]),
      nodes: Array.from({ length: r.pts.length / 2 }, () => ++n),
    }));
    const records = applySectionProfiles(roads, ways, [], planned);
    expect(records.flatMap((t) => t.rules)).toHaveLength(47);
  }
  for (const p of planned) {
    const pieces = roads.filter((r) => r.osmId === p.osmId);
    const part = pieces.find((r) => r.pts[0] === p.start[0] && r.pts[1] === p.start[1]);
    expect(part, p.name).toMatchObject({ width: p.after[0], sidewalk: p.after[1] });
    expect(part!.pts.slice(-2)).toEqual(p.end);
    for (let j = 1; j < pieces.length; j++) expect(pieces[j].pts.slice(0, 2)).toEqual(pieces[j - 1].pts.slice(-2));
  }
});

it('形狀配對要精確符合原始折點、車道、路種與寬度來源，舊資料不得沿用到新路線', () => {
  const source = { highway: 'residential', lanes: 1, widthFrom: 'gov' as const, via: [-3973, 23282, -4463, 23282] };
  const current = fixture();
  expect(applySectionProfiles(current.roads, current.ways, [], [{ ...rule, source }])).toHaveLength(1);
  for (const change of [
    { via: [] },
    { via: [...source.via, -4788, 23281] },
    { via: [-3973, 23283, -4463, 23282] },
    { lanes: null },
    { highway: 'service' },
    { widthFrom: 'default' as const },
  ]) {
    const { roads, ways } = fixture();
    const before = structuredClone({ roads, ways });
    const stale = { ...rule, source: { ...source, ...change } };
    expect(applySectionProfiles(roads, ways, [], [stale])).toHaveLength(0);
    expect({ roads, ways }).toEqual(before);
  }
});
