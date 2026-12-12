import { expect, it } from 'vitest';
import type { WorldJson, WorldRoad } from '../../src/map/types';
import { fitBoulevard, sameBoulevard, fitLocalCarriageway, fitSection, splitDirectionalLanes } from '../../tools/map-build/lib/corridors';
import { preserveMedianCanals } from '../../tools/map-build/lib/canal-banks';
import { generateStreet, type StreetWay } from '../../tools/map-build/lib/street';
import { cleanElevatedGroundStreet, isInterchangeRampEnabled, isInterchangeRampWay } from '../../src/map/elevated';

it('同名道路各幅用自己的外緣，保留中心線及車道的最低可用寬度', () => {
  const road = { width: 16, sidewalk: 4, lanes: 3 };
  expect(fitSection(road, 8.5, 10)).toEqual({ width: 14, sidewalk: 1.5 });
  expect(fitSection(road, 12, 10)).toEqual({ width: 16, sidewalk: 4 });
  expect(fitSection(road, 2, 2).width).toBeGreaterThanOrEqual(3 * 2.8 + 0.4);
  expect(fitSection(road, 20, 10).sidewalk).toBe(6);
});

it('市區轉向道與快速道路交流道分開管理', () => {
  for (const type of ['primary_link', 'secondary_link', 'tertiary_link']) {
    expect(isInterchangeRampWay(type)).toBe(false);
    expect(isInterchangeRampEnabled(type)).toBe(true);
  }
  expect(isInterchangeRampEnabled('trunk_link', '太原交流道')).toBe(true);
  expect(isInterchangeRampEnabled('motorway_link', '')).toBe(false);
  expect(isInterchangeRampEnabled('trunk', '太平交流道')).toBe(false);
});

it('快慢兩幅按寬分配且維持每向車道總數', () => {
  expect(splitDirectionalLanes(5, 26, 13.7)).toEqual([3, 2]);
  expect(splitDirectionalLanes(5, 17.56, 4.26)).toEqual([4, 1]);
  expect(splitDirectionalLanes(3, 18, 3)).toEqual([2, 1]);
});

it('寬幅住宅道路依可用外緣及車道數校正，退縮不足時不擴寬', () => {
  const r = { width: 4.5, sidewalk: 2.5, lanes: 2 };
  expect(fitLocalCarriageway(r, 9, 10)).toEqual({ width: 7.2, sidewalk: 5.4 });
  expect(fitLocalCarriageway(r, 3, 4).width).toBe(4.5);
  expect(fitLocalCarriageway({ ...r, width: 21 }, 6, 12)).toEqual({width: 12.6, sidewalk: 1});
  expect(fitLocalCarriageway({ ...r, width: 21 }, 10, 12)).toEqual({width: 17, sidewalk: 1.5});
});

it('同向快慢分隔帶須有斷面證據與足夠淨寬，保留穿越道路', () => {
  const way = (id: number, z: number): StreetWay => ({
    id, name: '測試大道', oneway: true, line: [[0, z], [100, z]],
    nodes: [id*2, id*2+1], width: 8, sidewalk: 2, highway: 'primary',
  });
  const fast = way(1, 0), slow = way(2, 10);
  expect(generateStreet([fast, slow], []).medians).toHaveLength(0);
  fast.innerCarriageway = true;
  expect(generateStreet([fast, way(2, 8.7)], []).medians).toHaveLength(0);
  expect(generateStreet([fast, way(2, 16)], []).medians).toHaveLength(0);
  const bands = generateStreet([fast, slow], []).medians;
  expect(bands).toHaveLength(1);
  expect(bands[0].ws[0]).toBeCloseTo(1.7);
  expect(bands[0].pts.every(([,z]) => z === 5)).toBe(true);
  const crossing = { ...way(3, 12), name: '支路', line: [[50, -10], [50, 30]] as StreetWay['line'] };
  const interrupted = generateStreet([fast, slow, crossing], []).medians;
  expect(interrupted).toHaveLength(2);
  expect(interrupted.every(s => s.pts.every(([x]) => Math.abs(x-50)>=4))).toBe(true);
});

it('橋名匹配僅接受同詞幹編號橋或相鄰路段', () => {
  expect(sameBoulevard('太原六號橋', '太原路三段')).toBe(true);
  expect(sameBoulevard('文心路一段', '文心路二段')).toBe(true);
  for (const name of ['文心街一段', '文心路四段', '文心南路二段', '文心路二段25巷', '文心橋', '太原二號橋'])
    expect(sameBoulevard(name, '文心路二段')).toBe(false);
});

it('大路外側步道上限及四車道淨寬均受實際可用空間約束', () => {
  const road = { lanes: 4, width: 10.9 };
  const initial = { width: road.width, sidewalk: 6 };
  expect(fitBoulevard(road, 16, 10, initial)).toEqual({width: 13.6, sidewalk: 8.5});
  expect(fitBoulevard(road, 11, 5, initial).width).toBe(10.9);
  expect(fitBoulevard(road, 11, 6, initial)).toEqual({width: 12, sidewalk: 5});
});

function opposite(z: number): StreetWay[] {
  return [1, -1].map((sign, i) => ({
    id: i + 1, name: '測試路', oneway: true, highway: 'primary', width: 7.2, sidewalk: 2,
    nodes: [10 + i, 20 + i, 30 + i], line: [[50 - sign * 50, sign*z], [50, sign*z], [50 + sign * 50, sign*z]],
  }));
}

it('寬分隔島只在兩幅均確認的路段生成，過寬和方向不符時保留原狀', () => {
  const ways = opposite(11.5);
  ways[0].dividedBoulevard = true;
  expect(generateStreet(ways, []).medians).toHaveLength(0);
  ways[1].dividedBoulevard = true;
  expect(generateStreet(ways, []).medians.length).toBeGreaterThan(0);
  for (const z of [13, -11.5]) {
    const other = opposite(z).map(w => ({ ...w, dividedBoulevard: true }));
    expect(generateStreet(other, []).medians).toHaveLength(0);
  }
});

it('具名巷道實際穿越兩向才斷開標線，單側出入口保持連續', () => {
  const link: StreetWay = { id: 3, name: '測試路25巷', oneway: false, highway: 'service', width: 6, sidewalk: 0,
    nodes: [40, 20, 21, 41], line: [[50,18], [50,4], [50,-4], [50,-18]] };
  const spans = (side: StreetWay) => generateStreet([...opposite(4), side], []).strips.some(s => {
    const xs = s.pts.map(([x]) => x);
    return Math.min(...xs) < 47 && Math.max(...xs) > 53;
  });
  expect(spans(link)).toBe(false);
  expect(spans({ ...link, nodes: [40,20], line: link.line.slice(0,2) })).toBe(true);
  expect(spans({ ...link, name: '' })).toBe(true);
});

it('橋下保留有兩幅同名平面道路貼合的分隔島，仍清除懸空標線與單側殘影', () => {
  const surface: WorldRoad[] = opposite(10).map((w,i) => ({
    osmId: i, name: w.name, highway: w.highway, oneway: true, width: 8, sidewalk: 0,
    widthFrom: 'default', nameEn: '', pts: w.line.flat().map(v => v * 10),
  }));
  const pts = [0,0,1000,0];
  const deck = { ...surface[0], osmId: 4, layer: 1, elev: [85,85], pts };
  const run = (roads: WorldRoad[]) => {
    const world = { roads: [deck, ...roads], street: { strips: [{pts, m: []}], medians: [{pts, ws:[120,120]}] } } as unknown as WorldJson;
    cleanElevatedGroundStreet(world);
    expect(world.street!.strips).toHaveLength(0);
    return world.street!.medians.length;
  };
  expect(run(surface)).toBe(1);
  expect(run([surface[0]])).toBe(0);
  expect(run([surface[0], { ...surface[1], name:'其他道路' }])).toBe(0);
  expect(run([surface[0], { ...surface[1], width: 4 }])).toBe(0);
});

it('沿路水圳保留原來偏心與寬度，跨河橋面、局部穿越和窄島不變', () => {
  const island = { pts: [0,0, 500,0, 1000,0], ws: [160,160,160] };
  const banks = (pts: number[], w = 3) => {
    const world = { waterways: [{ pts,w }], street: { medians:[island] } } as unknown as WorldJson;
    preserveMedianCanals(world);
    return world.street!.medians;
  };
  const result = banks([-100,10, 1100,10]);
  expect(result.map(r => r.ws[0]).sort()).toEqual([55,75]);
  expect(result.map(r => r.pts[1]).sort((a,b) => a-b)).toEqual([-42,53]);
  for (const pts of [[500,-100,500,100], [0,0,600,0], [0,60,1000,60]]) expect(banks(pts)).toEqual([island]);
  expect(banks([0,0,1000,0],15)).toEqual([island]);
});

it('行穿線到雙黃線之間的狹縫補柏油，寬分隔島的開口不延伸到停止線外', () => {
  const crosswalk = (z: number) => ({
    id: 3, nodes: [40,20,21,41], line: [[50,18], [50,z], [50,-z], [50,-18]] as StreetWay['line'],
  });
  const paved = (z: number) => generateStreet(opposite(z), [crosswalk(z)]).junctions;
  const seams = paved(3.8);
  expect(seams.length).toBeGreaterThan(0);
  expect(seams.every(q => q.every(([x,z]) => Math.abs(x - 50) < 10 && Math.abs(z) < 1))).toBe(true);
  expect(paved(6)).toHaveLength(0);
});
