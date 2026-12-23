// 草悟道店面的盆栽、長椅與串燈，以及工業區廠名（docs/decisions/0064）。位置為美術推估，沒有碰撞。
import { DISTRICT } from './district';
import { PLAIN_CODE } from './extrude';
import type { ShopFront } from './frontage';
import { addBox } from './furniture';
import { hash32, signedArea, type Pt } from './geom';
import { marketFace, signSet } from './market-catalog';
import { CODE_DISTRICT, GLOW_CODE, type MeshBuilder } from './mesh';
import { shopId } from './shop-signs';

type Rgb = [number, number, number];
const POTS: readonly Rgb[] = [[176, 104, 72], [206, 200, 186], [96, 98, 96]];
const LEAVES: readonly Rgb[] = [[86, 128, 74], [112, 146, 82], [70, 108, 78]];
const BENCH: Rgb = [238, 236, 228], DECK: Rgb = [156, 116, 78], BULB: Rgb = [255, 214, 138], WIRE: Rgb = [52, 48, 44];
/** 物件離牆的最大距離（公尺） */
export const GROVE_REACH = 0.95;

export function addGroveDetails(m: MeshBuilder, fronts: readonly ShopFront[]) {
  const code0 = m.code;
  for (const { a, b, normal: n, baseY, id, bays, depth, passageHeaders } of fronts) {
    const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (depth || signSet(shopId(mid, id), mid) !== 'grove') continue;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), t: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len], pitch = len / bays;
    const at = (u: number, out: number): Pt => [a[0] + t[0] * u + n[0] * out, a[1] + t[1] * u + n[1] * out];
    for (let bay = 0; bay < bays; bay++) {
      if (passageHeaders?.[bay]) continue;
      const seed = hash32(id * 67 + bay * 509), u0 = bay * pitch;
      m.code = PLAIN_CODE;
      if (seed % 5 < 3) for (const [i, u] of [0.42, pitch - 0.42].entries()) {
        if ((seed >>> (4 + i)) & 1) continue;
        const h = 0.34 + ((seed >>> (6 + i)) & 3) * 0.05, leaf = LEAVES[(seed >>> (9 + i)) % 3];
        addBox(m, at(u0 + u, 0.32), t, 0.17, 0.17, baseY, baseY + h, POTS[(seed >>> (12 + i)) % 3], false);
        addBox(m, at(u0 + u, 0.32), t, 0.22, 0.2, baseY + h, baseY + h + 0.34, leaf);
        addBox(m, at(u0 + u + 0.04, 0.33), t, 0.13, 0.13, baseY + h + 0.34, baseY + h + 0.66, leaf);
      }
      if (seed % 7 === 2 && pitch > 3) {
        // 木平台上的白色長椅
        addBox(m, at(u0 + pitch / 2, 0.52), t, 1.15, 0.42, baseY, baseY + 0.1, DECK, false);
        addBox(m, at(u0 + pitch / 2, 0.55), t, 0.8, 0.2, baseY + 0.4, baseY + 0.48, BENCH);
        for (const s of [-0.6, 0.6]) addBox(m, at(u0 + pitch / 2 + s, 0.55), t, 0.04, 0.17, baseY + 0.1, baseY + 0.4, BENCH, false);
      }
      if ((seed >>> 16) % 5 < 2) {
        // 簷下串燈，中間微垂
        const count = Math.max(4, Math.round(pitch / 0.62));
        for (let i = 0; i <= count; i++) {
          const k = i / count, y = baseY + 3.06 - Math.sin(k * Math.PI) * 0.24;
          m.code = GLOW_CODE;
          addBox(m, at(u0 + 0.1 + k * (pitch - 0.2), 0.62), t, 0.045, 0.045, y - 0.09, y, BULB);
          m.code = PLAIN_CODE;
        }
        for (const e of [0.1, pitch - 0.1]) addBox(m, at(u0 + e, 0.31), n, 0.31, 0.012, baseY + 3.04, baseY + 3.07, WIRE);
      }
    }
  }
  m.code = code0;
}

/** 大型廠房在最長的兩面牆上緣掛藍底白字廠名。ring 為逆時針外框。 */
export function addFactoryName(m: MeshBuilder, ring: readonly Pt[], height: number, id: number, code: number, baseY = 0) {
  if (Math.floor(code / CODE_DISTRICT) !== DISTRICT.industrial || height < 6.4 || Math.abs(signedArea(ring as Pt[])) < 500) return 0;
  const sign = signedArea(ring as Pt[]) > 0 ? 1 : -1;
  const edges = ring.map((a, i) => { const b = ring[(i + 1) % ring.length]; return { a, b, len: Math.hypot(b[0] - a[0], b[1] - a[1]) }; })
    .sort((x, y) => y.len - x.len).slice(0, 2).filter(e => e.len > 16);
  for (const { a, b, len } of edges) {
    const n: Pt = [(b[1] - a[1]) / len * sign, -(b[0] - a[0]) / len * sign];
    const w = Math.min(9, len * 0.32, height * 0.9), h = w / 2, top = baseY + height - 0.5;
    marketFace(m, [a[0] + (b[0] - a[0]) * 0.28 + n[0] * 0.08, a[1] + (b[1] - a[1]) * 0.28 + n[1] * 0.08], n, w, top - h, top,
      hash32(id) % 7, 'upstairs', 0.5, 'grove');
  }
  return edges.length;
}
