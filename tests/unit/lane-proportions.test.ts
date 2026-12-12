import { existsSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { WorldRoad } from '../../src/map/types';
import { calibrateLaneProportions, fitNarrowLane, fitResidentialSidewalk } from '../../tools/map-build/lib/lane-proportions';
import { readMapJson } from '../helpers/load-map';

const road: WorldRoad = {
  osmId: 123, name: '臺灣大道二段777街1弄', nameEn: '', highway: 'residential',
  oneway: false, width: 7, sidewalk: 2.5, widthFrom: 'default', pts: [0, 0, 500, 0],
};
const ref = { id: 101802, name: '台灣大道二段777巷1弄', nominal: 5, span: 5.91, axisError: 0.5 };

it('臺灣大道巷／街異寫，按連續道路外緣取寬，移除誤配的兩側 2.5 m 步道', () => {
  expect(fitNarrowLane(road, [ref], 0.6)).toEqual({ width: 5.9, sidewalk: 0 });
  expect(fitNarrowLane(road, [ref, { ...ref, nominal: 6, span: 6.1 }], 1)).toEqual({ width: 6, sidewalk: 0 });
  expect(fitNarrowLane({ ...road, width: 5.9, sidewalk: 0 }, [ref], 1)).toBeUndefined();
});

it('只收明顯多出的路幅，不向現有建築擴張，也不因狹窄圖面取消基本通行空間', () => {
  const alley = { ...ref, nominal: 3, span: 3.1 };
  expect(fitNarrowLane(road, [alley], 1)?.width).toBe(5);
  expect(fitNarrowLane({ ...road, oneway: true }, [alley], 1)?.width).toBe(3.6);
  expect(fitNarrowLane({ ...road, width: 4.5 }, [ref], 1)).toEqual({ width: 4.5, sidewalk: 0.71 });
  expect(fitNarrowLane({ ...road, width: 4, sidewalk: 0 }, [ref], 1)).toBeUndefined();
});

it('排除主幹、分向多線、橋、人工指定、高架和跨寬度 way', () => {
  for (const change of [
    { highway: 'primary' }, { layer: -1 }, { elev: [0, 40] }, { widthFrom: 'override' as const },
    { name: '信義橋' }, { lanes: 2 }, { ls: 1 },
  ]) expect(fitNarrowLane({ ...road, ...change }, [ref], 1)).toBeUndefined();
  for (const change of [{ nominal: 8 }, { span: 8 }, { axisError: 1.1 }, { nominal: 3 }, { nominal: 7, span: 7 }])
    expect(fitNarrowLane(road, [ref, { ...ref, ...change }], 1)).toBeUndefined();
  expect(fitNarrowLane(road, [ref], 0.49)).toBeUndefined();
});

it('異名只允許幾何證據充分的預設步道，不覆蓋既有市府配對', () => {
  const other = { ...ref, name: '另一條巷' };
  expect(fitNarrowLane(road, [other], 0.6)).toBeUndefined();
  expect(fitNarrowLane(road, [other], 0.8)?.width).toBe(5.9);
  expect(fitNarrowLane(road, [{ ...other, axisError: 0.8 }], 1)).toBeUndefined();
  expect(fitNarrowLane({ ...road, widthFrom: 'gov' }, [other], 1)).toBeUndefined();
});

// 市府原始 SHP 非一般遊戲測試必要資料。建圖機可重放三條真實折線，避免只測數值公式。
const gov = 'data/gov/roads';
it.runIf(existsSync(gov + '/shp/surface/114期末_R0003_1106.shp'))('實圖重放 797 巷、777 巷 1 弄與排除清單', () => {
  const { roads, meta } = readMapJson('range-a', 'index.json');
  const [minX, minZ, maxX, maxZ] = meta.bounds;
  const selected = roads.filter(r => [628749179, 628749691, 628749886].includes(r.osmId));
  for (const r of selected) Object.assign(r, { width: 7, sidewalk: 2.5, widthFrom: 'default' });
  const before = selected.map(r => r.pts.slice());
  const replay = () => calibrateLaneProportions(selected, gov, meta.origin, { minX, minZ, maxX, maxZ }, new Set([628749886]));
  const audit = replay();
  expect(audit.map(r => r.refs[0].id)).toEqual([101793, 101802]);
  expect(audit.map(r => r.after)).toEqual([{ width: 6.4, sidewalk: 0 }, { width: 5.9, sidewalk: 0 }]);
  expect(selected.map(r => r.pts)).toEqual(before);
  expect(selected.find(r => r.osmId === 628749886)).toMatchObject({ width: 7, sidewalk: 2.5 });
  expect(replay()).toEqual([]);
});

it('裁切前查核沿街圖面，拒絕混合寬度、同一參照重複計數或跨街誤配', () => {
  const street = { ...road, name:'大墩十一街', width:12, sidewalk:4 };
  const a = { ...ref, id:1, name:street.name, nominal:12, span:12 };
  const b = { ...a, id:2 }, c = { ...a, id:3, nominal:20 };
  expect(fitResidentialSidewalk(street, [a,b,c], 0.75)).toEqual({ width:9, sidewalk:1.5 });
  expect(fitResidentialSidewalk(street, [a,a,c], 1)).toBeUndefined();
  expect(fitResidentialSidewalk(street, [a,b,{ ...c, span:20 }], 1)).toBeUndefined();
  expect(fitResidentialSidewalk(street, [a,b], 0.6)).toBeUndefined();
  expect(fitResidentialSidewalk(street, [a,{ ...b, name:'向上南路一段' }], 1)).toBeUndefined();
});
