// 中區老街屋的立體細節：女兒牆山牆與帆布棚（docs/decisions/0063）。位置與形式為美術推估，不對應真實門牌。
import { DISTRICT } from './district';
import { PLAIN_CODE } from './extrude';
import type { ShopFront } from './frontage';
import { addBox } from './furniture';
import { hash32, type Pt } from './geom';
import { CODE_DISTRICT, type MeshBuilder } from './mesh';

type Rgb = [number, number, number];
const AWNINGS: readonly Rgb[] = [[34, 112, 78], [34, 112, 78], [160, 44, 34], [44, 84, 126]];
const TRIM: Rgb = [236, 229, 208];
/** 有帆布棚的店面比例 */
export const AWNING_SHARE = 0.34;
export const AWNING_OUT = 1.15;
/** 山牆最高點高出屋頂（公尺） */
export const GABLE_RISE = 1.75;

const tint = (c: Rgb, k: number) => c.map(v => Math.min(255, Math.round(v * k))) as Rgb;

/** 依頂點法向量決定繞向。建物材質只畫正面，繞反了就看不到。 */
function facing(m: MeshBuilder, a: number, b: number, c: number) {
  const P = (i: number) => m.pos.slice(i * 3, i * 3 + 3), [p, q, r] = [P(a), P(b), P(c)], n = m.nor.slice(a * 3, a * 3 + 3);
  const u = q.map((v, i) => v - p[i]), v = r.map((w, i) => w - p[i]);
  const d = (u[1] * v[2] - u[2] * v[1]) * n[0] + (u[2] * v[0] - u[0] * v[2]) * n[1] + (u[0] * v[1] - u[1] * v[0]) * n[2];
  if (d >= 0) m.tri(a, b, c); else m.tri(a, c, b);
}

/** 面朝 n 的雙面四邊形。 */
function sheet(m: MeshBuilder, p: readonly [number, number, number][], n: [number, number, number], c: Rgb) {
  for (const s of [1, -1]) {
    const v = p.map(([x, y, z]) => m.vertex(x, y, z, n[0] * s, n[1] * s, n[2] * s, s > 0 ? c : tint(c, 0.62)));
    facing(m, v[0], v[1], v[2]);
    facing(m, v[0], v[2], v[3]);
  }
}

export function addOldTownDetails(m: MeshBuilder, fronts: readonly ShopFront[], color: (id: number) => Rgb | undefined) {
  const code0 = m.code;
  m.code = PLAIN_CODE;
  for (const { a, b, normal: n, baseY, id, code, bays, height = 0, depth, passageHeaders } of fronts) {
    const style = Math.floor(code / CODE_DISTRICT);
    if (style !== DISTRICT.heritage && style !== DISTRICT.central) continue;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), t: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const at = (u: number, out: number): Pt => [a[0] + t[0] * u + n[0] * out, a[1] + t[1] * u + n[1] * out];
    const pitch = len / bays, seed = hash32(id * 41 + 7);

    if (style === DISTRICT.heritage && height > 5) {
      const wall = color(id) ?? [206, 200, 184], cap = tint(wall, 1.08);
      const top = baseY + height, mid = len / 2;
      addBox(m, at(mid, -0.17), t, len / 2, 0.15, top - 0.05, top + 0.62, wall);
      addBox(m, at(mid, -0.12), t, len / 2 + 0.04, 0.24, top + 0.62, top + 0.76, cap);
      for (let i = 0; i <= bays; i++) {
        const u = Math.min(len - 0.2, Math.max(0.2, i * pitch));
        addBox(m, at(u, -0.12), t, 0.2, 0.22, top - 0.05, top + 0.98, cap);
      }
      // 三種山牆：階梯、三角、平頂匾額。寬度不超過一個半開間。
      const w = Math.min(pitch * 0.72, len * 0.4), kind = seed % 3;
      if (kind === 0) {
        addBox(m, at(mid, -0.13), t, w, 0.2, top + 0.7, top + 1.12, wall);
        addBox(m, at(mid, -0.13), t, w * 0.62, 0.2, top + 1.12, top + 1.48, wall);
        addBox(m, at(mid, -0.13), t, w * 0.28, 0.2, top + 1.48, top + GABLE_RISE, cap);
      } else if (kind === 1) {
        const p = (u: number, y: number, out: number): [number, number, number] => { const q = at(mid + u, out); return [q[0], y, q[1]]; };
        const y0 = top + 0.7, y1 = top + GABLE_RISE;
        for (const s of [1, -1]) {
          const o = s > 0 ? 0.06 : -0.3;
          const v = [p(-w, y0, o), p(w, y0, o), p(0, y1, o)].map(([x, y, z]) => m.vertex(x, y, z, n[0] * s, 0, n[1] * s, wall));
          facing(m, v[0], v[1], v[2]);
        }
        const slope = Math.hypot(w, y1 - y0), ny = w / slope, nt = (y1 - y0) / slope;
        for (const s of [1, -1]) {
          sheet(m, [p(s * w, y0, 0.12), p(s * w, y0, -0.34), p(0, y1 + 0.06, -0.34), p(0, y1 + 0.06, 0.12)],
            [t[0] * nt * s, ny, t[1] * nt * s], cap);
        }
      } else {
        addBox(m, at(mid, -0.13), t, w * 0.8, 0.22, top + 0.7, top + 1.4, wall);
        addBox(m, at(mid, -0.1), t, w * 0.86, 0.28, top + 1.4, top + 1.54, cap);
      }
    }

    // 帆布棚只掛在平面門面，騎樓內縮的門面不掛。棚下緣高於 2 m。
    if (depth) continue;
    for (let bay = 0; bay < bays; bay++) {
      const roll = hash32(id * 59 + bay * 977);
      if (passageHeaders?.[bay] || (roll & 1023) / 1024 >= AWNING_SHARE) continue;
      const cloth = AWNINGS[(roll >>> 10) & 3];
      const u0 = bay * pitch + 0.12, u1 = (bay + 1) * pitch - 0.12, hi = baseY + 2.34, lo = baseY + 2.1;
      const q = (u: number, y: number, out: number): [number, number, number] => { const g = at(u, out); return [g[0], y, g[1]]; };
      sheet(m, [q(u0, hi, 0.03), q(u0, lo, AWNING_OUT), q(u1, lo, AWNING_OUT), q(u1, hi, 0.03)], [n[0] * 0.2, 0.98, n[1] * 0.2], cloth);
      // 前緣垂布：上段同色，下段一排米色弧邊。
      const face: [number, number, number] = [n[0], 0, n[1]];
      sheet(m, [q(u0, lo, AWNING_OUT), q(u0, lo - 0.13, AWNING_OUT), q(u1, lo - 0.13, AWNING_OUT), q(u1, lo, AWNING_OUT)], face, cloth);
      const teeth = Math.max(3, Math.round((u1 - u0) / 0.55)), step = (u1 - u0) / teeth;
      for (let i = 0; i < teeth; i++) {
        const c = u0 + (i + 0.5) * step, y = lo - 0.13;
        const v = [q(c - step / 2, y, AWNING_OUT), q(c, y - 0.1, AWNING_OUT), q(c + step / 2, y, AWNING_OUT)]
          .map(([x, h, z]) => m.vertex(x, h, z, n[0], 0, n[1], TRIM));
        facing(m, v[0], v[1], v[2]);
      }
    }
  }
  m.code = code0;
}
