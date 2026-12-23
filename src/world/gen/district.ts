import { KIND, type BuildingKind } from '../../config/buildings';
import { hexToRgb } from '../../config/palette';
import { hash32, type Pt } from './geom';

// range-a 公尺座標。橢圓代表街景風格漸變區，非行政區或分區使用界線。
// 0–5 為區域或用途，6 以後是立面樣式，著色器先對回所屬區域再加上自己的細節（city-styles.ts）。最多 32 種。
export const DISTRICT = {
  neutral: 0, seventh: 1, fengjia: 2, shuinan: 3, central: 4, industrial: 5, heritage: 6,
  /** 一中街、草悟道 */
  campus: 7, grove: 8,
  /** 草悟道的老宿舍、直條格柵中高樓 */
  dorm: 9, louver: 10,
  /** 一般街區的透天：花格鐵窗、洗石子、紅瓦小簷、新式 */
  grille: 11, pebble: 12, eave: 13, modern: 14,
  /** 鐵皮屋、深灰配白框的新大樓 */
  metal: 15, tower: 16,
  /** 七期的仿古典高樓、有金色燈帶的玻璃大樓 */
  classic: 17, gilded: 18,
  /** 七期的臨街店屋：外牆同一般街區，招牌底帶深色素面 */
  boutique: 19,
} as const;
// first = 範圍很小的特色區，重疊時優先於大範圍的舊分區。
const zones = [
  {
    id: DISTRICT.campus, first: true,
    x: 2480, z: 1650, low: 0.62, tower: 0.55, rx: 480, rz: 560,
    colors: ['#d9cbb4', '#c9b7a6', '#b9c4c6', '#d6b79a', '#c2a090', '#e0d8c8'],
  },
  {
    id: DISTRICT.grove, first: true,
    x: 390, z: 1900, low: 0.72, tower: 0.7, rx: 430, rz: 820,
    colors: ['#efe3c8', '#e6dccb', '#d9d5c6', '#e9d6b8', '#cfd3c6', '#f0ebdd'],
  },
  {
    id: DISTRICT.seventh,
    x: -1700,
    z: 540,
    low: 0.24,
    tower: 0.89,
    rx: 1170,
    rz: 1180,
    colors: ['#536976', '#b3c6cd', '#b79f7f', '#71909a', '#485361', '#d2c8b3'],
  },
  {
    id: DISTRICT.fengjia,
    x: -1460,
    z: -1310,
    low: 0.71,
    tower: 0.45,
    rx: 740,
    rz: 750,
    colors: ['#c9aa87', '#8eada3', '#c97d66', '#f2d5ae', '#d3bdad', '#9dacae'],
  },
  {
    id: DISTRICT.shuinan,
    x: -405,
    z: -2580,
    low: 0.74,
    tower: 0.74,
    rx: 1220,
    rz: 1480,
    colors: ['#aec3bd', '#dce5e1', '#cad6d8', '#c4cbc4'],
  },
  {
    id: DISTRICT.central,
    x: 2070,
    z: 2730,
    low: 0.88,
    tower: 0.5,
    rx: 1000,
    rz: 1050,
    // 北界往南縮，太平路一帶讓給一中街。只在這一段漸退，以南的外觀和已上線版本完全相同。
    north: [1930, 2110],
    colors: ['#9b5546', '#b58365', '#d1b090', '#b06550', '#d2c3a9', '#958777'],
  },
].map((zone) => ({ ...zone, north: 'north' in zone ? zone.north : undefined, first: 'first' in zone, colors: zone.colors.map(hexToRgb) }));

export function districtAt([x, z]: Pt) {
  let closest: (typeof zones)[number] | undefined,
    radius = 1;
  for (const zone of zones) {
    const d = ((x - zone.x) / zone.rx) ** 2 + ((z - zone.z) / zone.rz) ** 2;
    if (d < 1 && zone.first) {
      closest = zone;
      radius = d;
      break;
    }
    if (d < radius) {
      closest = zone;
      radius = d;
    }
  }
  if (closest) {
    const t = Math.min(1, (1 - radius) * 2);
    const n = closest.north, keep = n ? Math.max(0, Math.min(1, (z - n[0]) / (n[1] - n[0]))) : 1;
    if (!keep) return;
    return { zone: closest, weight: t * t * (3 - 2 * t) * keep };
  }
}

type Rgb = [number, number, number];
const homes = ['#d4baa2', '#d3cdbc', '#a8b1ac', '#b98572', '#d5bbaa', '#cdc7bc'].map(hexToRgb);
const mix = (a: Rgb, b: Rgb, t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t)) as Rgb;

/** 中區老街屋：灰白洗石子、米黃、淡藍、淡綠灰泥。 */
const PLASTER = ['#e6e2d8', '#ecdfc0', '#c3d6de', '#d3dccb', '#efece4', '#dcc6a6'].map(hexToRgb);
/** 宮原眼科周邊維持原本的紅磚立面（Cooper 2026-12-22 滿意現況）。 */
export const MIYAHARA_KEEP = { x: 2396, z: 3111, r: 160 };
export const HERITAGE_SHARE = 0.62;

/** 國家歌劇院周邊的玻璃大樓與招牌維持原樣（Cooper 2026-12-20 滿意現況）。 */
export const OPERA_KEEP = { x: -1980, z: 335, r: 380 };
/** 公益路在七期南緣的一段。招牌比七期其他街道大而亮。 */
export const onGongyi = ([x, z]: Pt) => x > -2400 && x < -1040 && Math.abs(z - (1612 + (x + 2400) * 0.0515)) < 34;
export const nearOpera = (p: Pt) => Math.hypot(p[0] - OPERA_KEEP.x, p[1] - OPERA_KEEP.z) < OPERA_KEEP.r;

const rgb = (list: string[]) => list.map(hexToRgb);
/** 一般街區各類型的外牆色。磁磚公寓的色組為美術推估，實際比例 not_stated。 */
const HOUSE_LOOKS = [
  { style: DISTRICT.grille, share: 0.34, colors: rgb(['#cdb79b', '#b9a58e', '#c4aa94', '#a9a598', '#d8c8ac', '#b58f7a']) },
  { style: DISTRICT.pebble, share: 0.26, colors: rgb(['#b7b2a6', '#a8a69d', '#c6bfb0', '#9fa39f', '#cfc8b8']) },
  { style: DISTRICT.eave, share: 0.2, colors: rgb(['#e4dac6', '#d9cdb8', '#d9c2a6', '#dcdcd2', '#e8dcc0']) },
  { style: DISTRICT.modern, share: 0.2, colors: rgb(['#e9e8e3', '#dcdedd', '#cfd2d2', '#e6dfd3']) },
] as const;
const APARTMENT_GROUPS = [
  ['#c99a83', '#b98672', '#d2ab93'], ['#e3d3b4', '#d6c3a0', '#ebe0c8'], ['#a9bab5', '#98aca9', '#bccac4'],
  ['#c8c4bb', '#b3b0a8', '#d8d4ca'], ['#d9b8a8', '#cda493', '#e4cbbd'], ['#a7adb4', '#949ca5', '#bfc4c8'],
].map(rgb);
const TOWERS = rgb(['#6b7076', '#7c7f82', '#5d646c', '#8a8580', '#a79f94', '#c9c4ba']);
const METALS = rgb(['#a9bcc8', '#b7c6cd', '#dcd8c8', '#e4e0d2', '#b4c8b6', '#c3d1c2', '#c2c7c9']);
const AIRY = rgb(['#eef0ec', '#e3e9e7', '#f3f0e8', '#dde5e6']);
const CLASSIC = rgb(['#e6d6b6', '#dfcba8', '#ecdfc6']);
export const TOWER_HEIGHT = 36;
/** 同類型住宅跟著街廓走的比例。其餘各棟自選，避免整片同色。 */
const BLOCK_SHARE = 0.62;
const BLOCK = 88;
const unit = (id: number, k: number) => hash32(id + k) / 4294967296;
const pick = <T>(list: readonly T[], roll: number) => list[Math.floor(roll * list.length) % list.length];

/** 不屬於任何特色區的建築，依種類與高度決定外觀。學校、廟宇、商辦、公共建築不變。 */
export function generalLook(p: Pt, kind: BuildingKind, height: number, id: number): { color: Rgb; style: number } | undefined {
  const block = hash32(Math.floor(p[0] / BLOCK) * 73856093 + Math.floor(p[1] / BLOCK) * 19349663);
  const group = unit(block, 11), own = unit(id, 401), follow = unit(id, 57) < BLOCK_SHARE;
  const shade = (c: Rgb) => c.map((v) => Math.max(0, Math.min(255, Math.round(v * (0.96 + 0.08 * unit(id, 733)))))) as Rgb;
  if (kind === KIND.Low) return { color: shade(pick(METALS, follow ? unit(block, 23) : own)), style: DISTRICT.metal };
  if (kind === KIND.House) {
    let roll = follow ? group : own;
    const look = HOUSE_LOOKS.find((v) => (roll -= v.share) < 0) ?? HOUSE_LOOKS[0];
    // 街廓先挑兩個相近色，各棟再二選一。
    const at = Math.floor(unit(block, 31) * look.colors.length) + (own < 0.5 ? 0 : 1);
    return { color: shade(look.colors[at % look.colors.length]), style: look.style };
  }
  if (kind === KIND.Apartment || kind === KIND.Generic) {
    if (height >= TOWER_HEIGHT) return { color: shade(pick(TOWERS, own)), style: DISTRICT.tower };
    return { color: shade(pick(pick(APARTMENT_GROUPS, follow ? group : unit(id, 91)), own)), style: DISTRICT.neutral };
  }
  return undefined;
}

/** 逢甲與中區界線外側仍沿用舊外觀的比例：界線上為 1，向外約百公尺內降到 0。 */
function settledFringe(p: Pt) {
  return Math.max(0, ...zones.filter(z => z.id === DISTRICT.fengjia || z.id === DISTRICT.central).map((zone) => {
    const d = ((p[0] - zone.x) / zone.rx) ** 2 + ((p[1] - zone.z) / zone.rz) ** 2;
    return d < 1 ? 0 : 1 - (d - 1) / 0.25;
  }));
}

export function districtFacade(p: Pt, kind: BuildingKind, height: number, id: number, base: Rgb, shop = false) {
  const area = districtAt(p);
  if (!area && unit(id, 611) >= settledFringe(p)) return generalLook(p, kind, height, id);
  if (!area) {
    const plain = kind === KIND.House || kind === KIND.Apartment || kind === KIND.Generic;
    return plain ? { color: mix(base, homes[hash32(id + 93) % homes.length], kind === KIND.House ? 0.52 : 0.35), style: DISTRICT.neutral } : undefined;
  }
  const { zone, weight } = area;
  // 區界內側一小段混入一般街區的外觀，不會在橢圓邊線突然換樣。
  // 逢甲與中區已由 Cooper 認可，不混入，只有中區往南縮的那一段例外。
  const settled = zone.id === DISTRICT.fengjia || (zone.id === DISTRICT.central && p[1] > zone.north![1]);
  if (!settled && weight < 0.3 && unit(id, 611) > weight / 0.3) return generalLook(p, kind, height, id);
  if (kind === KIND.Low && (zone.first || zone.id === DISTRICT.shuinan)) return generalLook(p, kind, height, id);
  if (kind > KIND.Commercial) return;
  const swatch = hash32(id + 93);
  // 住宅以砂色、灰綠與陶磚收斂飽和度。高樓和純商辦保留較強的玻璃與金屬色差。
  const home = kind === KIND.House || kind === KIND.Apartment || kind === KIND.Generic;
  const wall = home ? mix(base, homes[swatch % homes.length], kind === KIND.House ? 0.52 : 0.35) : base;
  if (zone.id === DISTRICT.central && shop && kind === KIND.House && height <= 16.5
    && weight > 0.3 && hash32(id + 271) / 4294967296 < HERITAGE_SHARE
    && Math.hypot(p[0] - MIYAHARA_KEEP.x, p[1] - MIYAHARA_KEEP.z) > MIYAHARA_KEEP.r) {
    return { color: PLASTER[swatch % PLASTER.length], style: DISTRICT.heritage };
  }
  const tall = kind !== KIND.House && height >= 13;
  if (zone.id === DISTRICT.grove) {
    if (kind === KIND.House && height <= 10.5 && unit(id, 271) < 0.5) return { color: pick(zone.colors, unit(id, 17)), style: DISTRICT.dorm };
    if (tall && unit(id, 271) < 0.5) return { color: pick(zone.colors, unit(id, 17)), style: DISTRICT.louver };
  }
  if (zone.id === DISTRICT.seventh && height >= 40 && !nearOpera(p)) {
    const roll = unit(id, 271);
    if (kind === KIND.Apartment && roll < 0.16) return { color: pick(CLASSIC, unit(id, 17)), style: DISTRICT.classic };
    if (roll > 0.78) return { color: mix(wall, zone.colors[swatch % zone.colors.length], weight * zone.tower), style: DISTRICT.gilded };
  }
  const tower = height >= 22 || kind === KIND.Commercial;
  if (zone.id === DISTRICT.shuinan && tower) return { color: mix(wall, pick(AIRY, unit(id, 17)), 0.35 + 0.6 * weight), style: DISTRICT.shuinan };
  const curtain = zone.id === DISTRICT.seventh && tower;
  // 七期臨街店屋外牆照舊，只換成深色素面的招牌底帶。歌劇院周邊不動。
  const boutique = zone.id === DISTRICT.seventh && !tower && shop && !nearOpera(p);
  // 同區內保留材質差異。低矮透天不跟著旁邊的玻璃帷幕變成深色。
  const strength = tower ? zone.tower : zone.low;
  // Low shop houses share a subtle street-block tint, retaining each building's own swatch.
  const individual = zone.colors[swatch % zone.colors.length];
  const block = hash32(Math.floor(p[0] / 64) * 73856093 + Math.floor(p[1] / 64) * 19349663);
  const target = tower ? individual : mix(individual, zone.colors[block % zone.colors.length], 0.28);
  const color = mix(wall, target, weight * strength);
  const style =
    weight > hash32(id + 15) / 4294967296 && (zone.id !== DISTRICT.seventh || curtain) ? zone.id : boutique ? DISTRICT.boutique : DISTRICT.neutral;
  return { color, style };
}
