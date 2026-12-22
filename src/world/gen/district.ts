import { KIND, type BuildingKind } from '../../config/buildings';
import { hexToRgb } from '../../config/palette';
import { hash32, type Pt } from './geom';

// range-a 公尺座標。橢圓代表街景風格漸變區，非行政區或分區使用界線。
export const DISTRICT = { neutral: 0, seventh: 1, fengjia: 2, shuinan: 3, central: 4, industrial: 5, heritage: 6 } as const;
const zones = [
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
    colors: ['#9b5546', '#b58365', '#d1b090', '#b06550', '#d2c3a9', '#958777'],
  },
].map((zone) => ({ ...zone, colors: zone.colors.map(hexToRgb) }));

export function districtAt([x, z]: Pt) {
  let closest: (typeof zones)[number] | undefined,
    radius = 1;
  for (const zone of zones) {
    const d = ((x - zone.x) / zone.rx) ** 2 + ((z - zone.z) / zone.rz) ** 2;
    if (d < radius) {
      closest = zone;
      radius = d;
    }
  }
  if (closest) {
    const t = Math.min(1, (1 - radius) * 2);
    return { zone: closest, weight: t * t * (3 - 2 * t) };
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

export function districtFacade(p: Pt, kind: BuildingKind, height: number, id: number, base: Rgb, shop = false) {
  if (kind > KIND.Commercial) return;
  const area = districtAt(p);
  const swatch = hash32(id + 93);
  // 住宅以砂色、灰綠與陶磚收斂飽和度。高樓和純商辦保留較強的玻璃與金屬色差。
  const home = kind === KIND.House || kind === KIND.Apartment || kind === KIND.Generic;
  const wall = home ? mix(base, homes[swatch % homes.length], kind === KIND.House ? 0.52 : 0.35) : base;
  if (!area) return home ? { color: wall, style: DISTRICT.neutral } : undefined;
  const { zone, weight } = area;
  if (zone.id === DISTRICT.central && shop && kind === KIND.House && height <= 16.5
    && weight > 0.3 && hash32(id + 271) / 4294967296 < HERITAGE_SHARE
    && Math.hypot(p[0] - MIYAHARA_KEEP.x, p[1] - MIYAHARA_KEEP.z) > MIYAHARA_KEEP.r) {
    return { color: PLASTER[swatch % PLASTER.length], style: DISTRICT.heritage };
  }
  const tower = height >= 22 || kind === KIND.Commercial;
  const curtain = zone.id === DISTRICT.seventh && tower;
  // 同區內保留材質差異。低矮透天不跟著旁邊的玻璃帷幕變成深色。
  const strength = tower ? zone.tower : zone.low;
  // Low shop houses share a subtle street-block tint, retaining each building's own swatch.
  const individual = zone.colors[swatch % zone.colors.length];
  const block = hash32(Math.floor(p[0] / 64) * 73856093 + Math.floor(p[1] / 64) * 19349663);
  const target = tower ? individual : mix(individual, zone.colors[block % zone.colors.length], 0.28);
  const color = mix(wall, target, weight * strength);
  const style =
    weight > hash32(id + 15) / 4294967296 && (zone.id !== DISTRICT.seventh || curtain) ? zone.id : DISTRICT.neutral;
  return { color, style };
}
