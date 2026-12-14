// 台 74 單向匝道的驗收範圍。以承接道和整條鏈為單位，分格裁切後不再按圖格微調。
import type { WorldRoad } from './types';

export interface RampLayout {
  /** 從地面端算起，在平面車道分流前不爬坡，單位皆為公尺。 */
  level?: number;
  /** 順向向右為正，依距離平面端的里程漸入、維持、漸出。 */
  offset?: [right: number, fullAt: number, through: number, zeroAt: number];
  /** 與主線高差漸大時，分開兩座橋體，選用退出距離避開底下的地面車道。 */
  separate?: boolean;
  taper?: [zeroAt: number, fullAt: number];
  /** 貼齊主線高度的過渡區，從指定端點量距。 */
  match?: [end: 'from' | 'to', fullAt: number, zeroAt: number];
  /** 跨段修順的接點為後段在 ids 的下標。 */
  join?: number;
  approach?: number;
  departure?: number;
  reverseKink?: boolean;
  refineExit?: boolean;
}

export interface RampPlan {
  readonly name: string;
  readonly from: number;
  readonly ids: readonly number[];
  readonly to: number;
  readonly source: string;
  readonly layout?: RampLayout;
}

/** 避免同一 OSM ID 改道後誤套舊里程。只比較參與幾何及車道配置的原始欄位，不用時間戳或呈現文字。 */
export function rampSource(roads: readonly WorldRoad[]) {
  let hash = 2166136261;
  for (const r of roads) {
    const data = JSON.stringify([r.osmId, r.highway, r.oneway, r.width, r.lanes, r.ls, r.layer, r.pts, r.elev]);
    for (let i = 0; i < data.length; i++) hash = Math.imul(hash ^ data.charCodeAt(i), 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export const previousRamps: readonly RampPlan[] = [
  {
    name: '西屯三交流道',
    from: 372351409,
    ids: [103304770],
    to: 336263361,
    source: '32341a8f',
    layout: { separate: true, offset: [-1.75, 27, 114, 152] },
  },
  {
    name: '西屯三交流道',
    from: 336263387,
    ids: [957916754, 103304778],
    to: 225251875,
    source: 'a9f7a023',
    layout: { separate: true },
  },
  { name: '西屯三交流道', from: 336263362, ids: [203965419], to: 372351409, source: '0dbd93a9' },
  {
    name: '西屯三交流道',
    from: 225251875,
    ids: [256953422],
    to: 336263373,
    source: '32659453',
    layout: { offset: [-2.53, 62, 90, 128] },
  },
  {
    name: '南屯一交流道',
    from: 103110510,
    ids: [103110495, 958643106, 958643105, 1051964752],
    to: 258520238,
    source: '0407a09c',
    layout: { level: 9 },
  },
  {
    name: '南屯一交流道',
    from: 1089439179,
    ids: [1051964753, 335590938],
    to: 1007392077,
    source: '1706a95c',
    layout: { level: 14, separate: true },
  },
];

export const additionalRamps: readonly RampPlan[] = [
  {
    name: '西屯二交流道',
    from: 913362076,
    ids: [103304810, 103304747, 851746040, 851746042],
    to: 1122953180,
    source: '9bece8fe',
    layout: { join: 3, departure: 15, level: 25, offset: [-3.2, 40, 88, 140], separate: true },
  },
  {
    name: '西屯一交流道',
    from: 1044403391,
    ids: [107444003, 1051964740],
    to: 55855699,
    source: 'f62e161e',
    layout: { level: 17, separate: true },
  },
  {
    name: '西屯一交流道',
    from: 292764152,
    ids: [107444008],
    to: 292764140,
    source: '2ccfb04e',
    layout: { level: 20, separate: true },
  },
  {
    name: '西屯一交流道',
    from: 82387317,
    ids: [107444052],
    to: 372351415,
    source: '56c97662',
    layout: { level: 29, offset: [-2.9, 42, 101, 127], separate: true, taper: [105, 160] },
  },
  {
    name: '太平交流道',
    from: 903312140,
    ids: [205631065],
    to: 958650751,
    source: 'cfbe869c',
    layout: { departure: 41, level: 31 },
  },
  { name: '松竹交流道', from: 205606683, ids: [205710612], to: 958164825, source: '7257eb37', layout: { level: 27 } },
  {
    name: '松竹交流道',
    from: 1040814122,
    ids: [205710613],
    to: 747528542,
    source: 'c17c9768',
    layout: { level: 21, offset: [0.35, 47, 103, 157] },
  },
  {
    name: '潭子交流道',
    from: 1304237352,
    ids: [205711875],
    to: 958164824,
    source: '44ecfc9a',
    layout: { level: 40, offset: [-1.26, 42, 91, 156] },
  },
  {
    name: '北屯一交流道',
    from: 372351409,
    ids: [225251879, 336263321],
    to: 1568374568,
    source: 'efcd05e1',
    layout: { departure: 15, level: 23, offset: [-4.05, 47, 98, 143] },
  },
  {
    name: '崇德交流道',
    from: 1043469106,
    ids: [232340444],
    to: 974392895,
    source: '0bd1db78',
    layout: { refineExit: true, match: ['to', 32, 115] },
  },
  { name: '崇德交流道', from: 1050330242, ids: [256941998, 1532545146], to: 667428333, source: '39d859b0', layout: {} },
  {
    name: '潭子交流道',
    from: 881198960,
    ids: [263216163, 1420102733],
    to: 1044403376,
    source: 'b25d505c',
    layout: { level: 30, offset: [-1.17, 37, 88, 164] },
  },
  {
    name: '潭子交流道',
    from: 1044403388,
    ids: [263216164],
    to: 1044403389,
    source: '41c2c16f',
    layout: { level: 30, match: ['to', 175, 290] },
  },
  {
    name: '北屯一交流道',
    from: 258738764,
    ids: [336263354, 336263352],
    to: 225251875,
    source: '8e7c60f1',
    layout: { level: 22, separate: true },
  },
  {
    name: '北屯二交流道',
    from: 667428333,
    ids: [958650743, 958650744, 256941996, 1280562675],
    to: 205523995,
    source: '6563e9fa',
    layout: { join: 2 },
  },
  {
    name: '崇德交流道',
    from: 667428332,
    ids: [958650745, 256718278, 1532545147],
    to: 1050330241,
    source: '94bb0f75',
    layout: { level: 27 },
  },
  {
    name: '崇德交流道',
    from: 1044403389,
    ids: [958650746, 206385997],
    to: 1050330242,
    source: '5f7cdc28',
    layout: { reverseKink: true, match: ['from', 144, 206], separate: true },
  },
  {
    name: '西屯二交流道',
    from: 1122953180,
    ids: [1044403390, 851746041, 913362067],
    to: 913362069,
    source: 'a8394f77',
    layout: { join: 1, approach: 24, level: 20, offset: [-3.18, 73, 90, 144], separate: true },
  },
  {
    name: '北屯二交流道',
    from: 225252454,
    ids: [1280562674, 256941995, 958650742],
    to: 667428332,
    source: '483abbf0',
    layout: { separate: true, join: 2 },
  },
];

export const phase12Ramps: readonly RampPlan[] = [
  {
    name: '西屯一交流道',
    from: 642655405,
    ids: [1051964741, 102184817],
    to: 292749357,
    source: '10273c45',
    layout: { level: 20, separate: true },
  },
  { name: '松竹交流道', from: 747528542, ids: [1315486472, 205709390], to: 1040814122, source: '50ab09a7' },
  {
    name: '太平交流道',
    from: 1040814122,
    ids: [205631847, 1063592777],
    to: 747528556,
    source: '16ad8c99',
    layout: { join: 1, level: 25 },
  },
];

export const rampChains: readonly RampPlan[] = [...previousRamps, ...additionalRamps, ...phase12Ramps];
