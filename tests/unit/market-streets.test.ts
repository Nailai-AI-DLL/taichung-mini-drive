import { expect, it } from 'vitest';
import { KIND } from '../../src/config/buildings';
import type { Pt } from '../../src/world/gen/geom';
import { MARKET_STREET_REACH, MARKET_STREETS, STALL_MAX_HEIGHT, buildingUse } from '../../src/world/gen/market-streets';

// 文華路南北向路段（x 約 -1356，z -1211 到 -1244）旁的方形建築
const box = (gap: number, half = 2.5): Pt[] => {
  const x = -1356 + half + gap;
  return [[x, -1235], [x + 10, -1235], [x + 10, -1225], [x, -1225]];
};

const use = (ring: Pt[], t: number, h = 96) => buildingUse({ t, h }, ring);

it('窄街旁的透天、公寓、商辦補成店面，退縮過大或後排不算', () => {
  for (const kind of [KIND.Generic, KIND.House, KIND.Apartment, KIND.Commercial]) expect(use(box(3), kind)).toEqual({ t: kind, s: true });
  expect(use(box(MARKET_STREET_REACH + 2), KIND.House).s).toBe(false);
  expect(use([[0, 0], [10, 0], [10, 10]], KIND.House).s).toBe(false);
  // 其他地區原有的店面旗標不受影響
  expect(buildingUse({ t: KIND.House, s: 1, h: 96 }, [[0, 0], [10, 0], [10, 10]]).s).toBe(true);
});

it('學校、廟宇、公共建築維持原樣，只有一層鐵皮屋改成攤店', () => {
  for (const kind of [KIND.School, KIND.Temple, KIND.Public]) expect(use(box(3), kind)).toEqual({ t: kind, s: false });
  expect(use(box(3), KIND.Low, 29)).toEqual({ t: KIND.House, s: true });
  expect(use(box(3), KIND.Low, STALL_MAX_HEIGHT * 10 + 5)).toEqual({ t: KIND.Low, s: false });
  expect(use(box(20), KIND.Low, 29)).toEqual({ t: KIND.Low, s: false });
});

it('四段中心線首尾相接成一條街', () => {
  const ends = MARKET_STREETS.flatMap(s => [s.pts[0], s.pts.at(-1)!].map(p => p.join()));
  const loose = ends.filter(e => ends.filter(o => o === e).length === 1);
  expect(MARKET_STREETS).toHaveLength(4);
  expect(loose).toHaveLength(2);
});
