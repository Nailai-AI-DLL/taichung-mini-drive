import { KIND, type BuildingKind } from '../../config/buildings';
import { hexToRgb } from '../../config/palette';
import { hash32, type Pt } from './geom';

// range-a 公尺座標。橢圓代表街景風格漸變區，非行政區或分區使用界線。
export const DISTRICT = { neutral: 0, seventh: 1, fengjia: 2, shuinan: 3, central: 4 } as const;
const zones = [
  { id: DISTRICT.seventh, x: -1700, z: 540, rx: 1170, rz: 1180, colors: ['#778997','#b4c8d1','#c2b7a1','#83969d'] },
  { id: DISTRICT.fengjia, x: -1460, z: -1310, rx: 740, rz: 750, colors: ['#c9aa87','#95b9ae','#c98770','#f2d5ae'] },
  { id: DISTRICT.shuinan, x: -405, z: -2580, rx: 1220, rz: 1480, colors: ['#aec3bd','#dce5e1','#cad6d8','#c4cbc4'] },
  { id: DISTRICT.central, x: 2070, z: 2730, rx: 1000, rz: 1050, colors: ['#aa6551','#bd8e6e','#d5bc9f','#bb7861'] },
].map(zone => ({ ...zone, colors: zone.colors.map(hexToRgb) }));

export function districtAt([x, z]: Pt) {
  let closest: (typeof zones)[number] | undefined, radius = 1;
  for (const zone of zones) {
    const d = ((x - zone.x) / zone.rx) ** 2 + ((z - zone.z) / zone.rz) ** 2;
    if (d < radius) { closest = zone; radius = d; }
  }
  if (closest) return { zone: closest, weight: Math.min(1, (1 - radius) * 2) };
}

type Rgb = [number, number, number];

export function districtFacade(p: Pt, kind: BuildingKind, height: number, id: number, base: Rgb) {
  if (kind > KIND.Commercial) return;
  const area = districtAt(p);
  if (!area) return;
  const { zone, weight } = area;
  const target = zone.colors[hash32(id + 93) % zone.colors.length];
  const mix = weight * 0.74;
  const color = base.map((c,i) => Math.round(c + (target[i] - c) * mix)) as Rgb;
  // 外圈保留原來的開窗型式，七期帷幕只套用於商辦及較高的樓房。
  const style = weight > hash32(id + 15) / 4294967296 &&
    (zone.id !== DISTRICT.seventh || height >= 22 || kind === KIND.Commercial) ? zone.id : 0;
  return { color, style };
}
