import { streetScale18 } from '../../tools/map-build/lib/street-scale-18';
import { streetScale19 } from '../../tools/map-build/lib/street-scale-19';
import { streetScale20 } from '../../tools/map-build/lib/street-scale-20';
import { expect, it } from 'vitest';
import { QUANT, type RoadWay, type WorldRoad } from '../../src/map/types';
import type { Pt } from '../../src/world/gen/geom';
import { applySectionProfiles, mixedStreets } from '../../tools/map-build/lib/section-profiles';
import { setbackProfiles } from '../../tools/map-build/lib/setback-profiles';
import { dividedProfiles } from '../../tools/map-build/lib/divided-profiles';
import { districtSections, jointSections } from '../../tools/map-build/lib/district-sections';
import { scaleProfiles } from '../../tools/map-build/lib/scale-profiles';
import { blockProfiles } from '../../tools/map-build/lib/block-profiles';
import { urbanProfiles } from '../../tools/map-build/lib/urban-profiles';
import { Traffic, mulberry32 } from '../../src/traffic/traffic';
import { lanePlan } from '../../tools/map-build/lib/street';
import { readMapJson } from '../helpers/load-map';

it.each([
  ['7A-1', urbanProfiles, 148, 177, 8],
  ['7A-2', dividedProfiles, 6, 6, 0],
  ['8A', blockProfiles, 30, 40, 0],
  ['9A', scaleProfiles, 65, 79, 4],
  ['20D', streetScale20, 4, 4, 0],
  ['19B', streetScale19, 5, 5, 0],
  ['18C', streetScale18, 8, 8, 0],
  ['11A', jointSections, 3, 3, 0],
  ['10A', districtSections, 155, 189, 3],
] as const)('%s 新斷面保留 6B 舊段，發布前後核對端點與路幅', (_, planned, count, sections, shared) => {
  const previous = new Set([...mixedStreets, ...setbackProfiles].map((p) => p.osmId));
  const ids = new Set(planned.map((p) => p.osmId));
  // 既有 OSM 道路可再校正相鄰路段，不能重寫同一起點。
  const allProfiles = [...mixedStreets, ...setbackProfiles, ...urbanProfiles, ...dividedProfiles, ...blockProfiles, ...scaleProfiles, ...districtSections, ...jointSections, ...streetScale18, ...streetScale19, ...streetScale20];
  if (planned !== scaleProfiles && planned !== districtSections) expect([...ids].some((id) => previous.has(id))).toBe(false);
  expect(new Set(allProfiles.map(p => [p.osmId, ...p.start].join('/'))).size).toBe(allProfiles.length);
  expect(planned.filter((p) => p.sharedLane)).toHaveLength(shared);
  const all = readMapJson('range-a', 'index.json').roads;
  expect(ids.size).toBe(count);
  expect(planned).toHaveLength(sections);
  const roads = all.filter((r) => ids.has(r.osmId));
  if (roads.length === ids.size) {
    let n = 0;
    const ways = roads.map((r) => ({
      id: r.osmId,
      pieces: [r],
      line: Array.from({ length: r.pts.length / 2 }, (_, i): Pt => [r.pts[i * 2] / QUANT, r.pts[i * 2 + 1] / QUANT]),
      nodes: Array.from({ length: r.pts.length / 2 }, () => ++n),
    }));
    const records = applySectionProfiles(roads, ways, [], planned);
    expect(records.flatMap((t) => t.rules)).toHaveLength(sections);
  }
  for (const p of planned) {
    const pieces = roads.filter((r) => r.osmId === p.osmId);
    const part = pieces.find((r) => r.pts[0] === p.start[0] && r.pts[1] === p.start[1]);
    if (planned === districtSections || planned === jointSections || planned === streetScale18 || planned === streetScale19 || planned === streetScale20) {
      expect(p.source).toBeDefined();
      expect(part?.highway).toBe(p.source!.highway);
      expect(part?.lanes ?? null).toBe(p.source!.lanes);
      if (!p.shift) expect(part?.pts).toEqual([...p.start, ...p.source!.via, ...p.end]);
    }
    if (p.oneway) {
      expect(part?.oneway).toBe(true);
      expect(part!.width / part!.lanes!).toBeGreaterThanOrEqual(3);
    }
    expect(part, p.name).toMatchObject({ width: p.after[0], sidewalk: p.after[1] });
    expect(part!.pts.slice(-2)).toEqual(p.end);
    for (let j = 1; j < pieces.length; j++) expect(pieces[j].pts.slice(0, 2)).toEqual(pieces[j - 1].pts.slice(-2));
  }
});

it('共用道例外不得套到幹道、單行道、已測量或多車道路段', () => {
  const p = urbanProfiles.find((r) => r.sharedLane)!;
  const original = readMapJson('range-a', 'index.json').roads.find((w) => w.osmId === p.osmId)!;
  function apply(change: Partial<WorldRoad>) {
    const r: WorldRoad = {
      ...original,
      widthFrom: 'default',
      width: p.before[0],
      sidewalk: p.before[1],
      pts: [...p.start, ...p.end],
      ...change,
    };
    const line = [p.start, p.end].map(([x, z]): Pt => [x / QUANT, z / QUANT]);
    return applySectionProfiles([r], [{ id: r.osmId, pieces: [r], line, nodes: [1, 2] }], [], [p]);
  }
  expect(apply({})).toHaveLength(1);
  expect(apply({ highway: 'primary' })).toHaveLength(0);
  expect(apply({ oneway: true })).toHaveLength(0);
  expect(apply({ widthFrom: 'gov' })).toHaveLength(0);
  expect(apply({ lanes: 2 })).toHaveLength(0);
  expect(lanePlan({ width: 4.25, sidewalk: 0, oneway: false })).toEqual([]);
});
it('雙向窄巷不容兩列 AI，單行仍可用', () => {
  const way: RoadWay = {
    osmId: 1,
    name: '巷',
    nameEn: '',
    highway: 'residential',
    width: 4,
    oneway: false,
    points: [-400, 0, 0, 0, 400, 0],
  };
  for (const oneway of [false, true]) {
    const traffic = new Traffic([{ ...way, oneway }], mulberry32(1));
    expect(Array.from({ length: 40 }, () => traffic.spawn(0, 0)).some(Boolean)).toBe(oneway);
  }
});
