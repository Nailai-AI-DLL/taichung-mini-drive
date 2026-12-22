// 夜市主街的一樓店面推估。地圖建置只把臨 8 m 以上道路的建築判為店面，
// 文華路是 5–7 m 的窄街，幾乎整條被漏掉（docs/decisions/0059）。
// 在解碼地圖時補標，不改地圖資料。每棟的實際用途 not_stated。
import { KIND, SHOP_KINDS, type BuildingKind } from '../../config/buildings';
import type { Pt } from './geom';

/** 建築離人行道外緣的容許距離（公尺），與店面及招牌牆的退縮上限相同。 */
export const MARKET_STREET_REACH = 4.5;
/** half = 路面半寬 + 單側人行道，curb = 路面半寬。中心線取自 OSM 文華路（osmId 見 way）。 */
export const MARKET_STREETS: readonly { way: number; half: number; curb: number; pts: readonly Pt[] }[] = [
  { way: 104989824, half: 6, curb: 3.5, pts: [[-1587.6, -963.3], [-1574.3, -975.8], [-1546.7, -1014.6], [-1522.5, -1047], [-1511.1, -1061.8], [-1498.5, -1074.5], [-1481.4, -1091.9], [-1472.5, -1100.7]] },
  { way: 258738818, half: 4, curb: 2.5, pts: [[-1397.7, -2122], [-1394.8, -2100.6], [-1394.3, -2097.3], [-1390.8, -2044.2], [-1392.1, -2030.6], [-1388.2, -1935], [-1387.1, -1867.8], [-1386.6, -1815.9], [-1384.7, -1767]] },
  { way: 314203283, half: 3, curb: 3, pts: [[-1369.6, -1424.2], [-1371, -1436.3], [-1372.3, -1548.6], [-1375, -1611.5], [-1375.3, -1631.8], [-1379.1, -1635], [-1380.5, -1679.7], [-1381.5, -1694.3], [-1385.4, -1750.1], [-1384.7, -1767]] },
  { way: 314203284, half: 2.5, curb: 2.5, pts: [[-1472.5, -1100.7], [-1456.5, -1116.1], [-1438.5, -1127.7], [-1419.6, -1136.8], [-1397.7, -1148.9], [-1365.6, -1173.3], [-1363.3, -1175.3], [-1361.2, -1177.8], [-1358, -1183], [-1355.8, -1189.5], [-1356.4, -1210.6], [-1356.1, -1244.4], [-1356.7, -1268.8], [-1358.1, -1282.7], [-1361.1, -1333], [-1364.9, -1343.6], [-1366.9, -1353.1], [-1366.9, -1364.6], [-1369.8, -1405.8], [-1369.6, -1409.4], [-1369.6, -1424.2]] },
];

const lines = MARKET_STREETS.map(({ half, pts }) => {
  const reach = half + MARKET_STREET_REACH;
  const xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
  return { reach, pts, x0: Math.min(...xs) - reach, x1: Math.max(...xs) + reach, z0: Math.min(...zs) - reach, z1: Math.max(...zs) + reach };
});

const near = ([x, z]: Pt, a: Pt, b: Pt, reach: number) => {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) <= reach;
};

/** 外框任一頂點在夜市主街的店面距離內。 */
function onMarketStreet(ring: readonly Pt[]) {
  return lines.some(l => ring.some(p => p[0] >= l.x0 && p[0] <= l.x1 && p[1] >= l.z0 && p[1] <= l.z1
    && l.pts.some((a, i) => i > 0 && near(p, l.pts[i - 1], a, l.reach))));
}

/** 平房攤店的高度上限（公尺）。更高的低矮類多為立體停車場或倉庫，不改。 */
export const STALL_MAX_HEIGHT = 4.5;

/**
 * 解碼時的建築分類與店面旗標。夜市主街旁的住宅、商辦補成店面，
 * 一層鐵皮屋改用透天的外觀開店。學校、廟宇、公共建築維持原樣。
 */
export function buildingUse(b: { t: number; s?: 1; h: number }, ring: readonly Pt[]): { t: BuildingKind; s: boolean } {
  const t = b.t as BuildingKind;
  if (b.s === 1) return { t, s: true };
  const stall = t === KIND.Low && b.h / 10 <= STALL_MAX_HEIGHT;
  if (!(stall || SHOP_KINDS.includes(t)) || !onMarketStreet(ring)) return { t, s: false };
  return { t: stall ? KIND.House : t, s: true };
}
