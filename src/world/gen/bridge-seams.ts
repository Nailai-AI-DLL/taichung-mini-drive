// 只補既有斷面的可見缺口。全部進入附加物批次，不複製橋面、不改車道或碰撞。
import type { ElevationSampler } from '../surface';
import { addBox, quad } from './furniture';
import type { Pt } from './geom';
import type { MeshBuilder } from './mesh';

type Rgb = [number, number, number];

/** 補到實際地形三角面以下。採樣兩端及中點，已埋入地形的整面略過。 */
export function addBridgeSkirt(
  mesh: MeshBuilder, a: Pt, b: Pt, topA: number, topB: number, outward: Pt,
  surface: ElevationSampler | undefined, color: Rgb,
) {
  const y0 = surface?.sampleY(...a) ?? 0;
  const y1 = surface?.sampleY(...b) ?? 0;
  const ym = surface?.sampleY((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) ?? 0;
  if (Math.max(topA - y0, topB - y1, (topA + topB) / 2 - ym) <= 0.01) return;
  const bottom = Math.min(y0, y1, ym, topA, topB) - 0.04;
  quad(mesh, [
    [a[0], topA, a[1]], [a[0], bottom, a[1]], [b[0], bottom, b[1]], [b[0], topB, b[1]],
  ], [outward[0], 0, outward[1]], color);
}

/** 箱梁轉擋土牆時，頂部同寬、底部不同寬。轉換斷面只需補外露的三角面。 */
export function addWebEnd(
  mesh: MeshBuilder, shoulder: Pt, inset: Pt, base: Pt, bottom: number, top: number, toward: Pt, color: Rgb,
) {
  const dx = base[0] - inset[0], dz = base[1] - inset[1];
  const length = Math.hypot(dx, dz);
  if (length < 1e-4 || top <= bottom + 1e-4) return;
  const sign = dx * toward[1] - dz * toward[0] >= 0 ? 1 : -1;
  const vertex = (p: Pt, y: number) => mesh.vertex(p[0], y, p[1], -sign * dz / length, 0, sign * dx / length, color);
  const a = vertex(inset, bottom), b = vertex(base, bottom), c = vertex(shoulder, top);
  if (sign === 1) mesh.tri(a, b, c);
  else mesh.tri(b, a, c);
}

export function addPierTrim(
  mesh: MeshBuilder, center: Pt, dir: Pt, half: readonly [number, number],
  foot: number, surface: ElevationSampler | undefined, color: Rgb,
  capY: number, capHalf: number, bottomHalf: number, length: number, rise: number,
) {
  const side: Pt = [-dir[1], dir[0]];
  const corner = (a: number, b: number): Pt => [
    center[0] + dir[0] * half[0] * a + side[0] * half[1] * b,
    center[1] + dir[1] * half[0] * a + side[1] * half[1] * b,
  ];
  if (surface) {
    const corners = [corner(1, -1), corner(1, 1), corner(-1, 1), corner(-1, -1)];
    const normals: Pt[] = [dir, side, [-dir[0], -dir[1]], [-side[0], -side[1]]];
    for (let i = 0; i < 4; i++)
      addBridgeSkirt(mesh, corners[i], corners[(i + 1) % 4], foot, foot, normals[i], surface, color);
  }
  // 平墩帽上方的斜橋底可能只接觸半側。承墊縮在墩帽與底板的交集內，避開外側斜腹。
  const span = Math.min(half[0] + 0.11, length / 2 - 0.08);
  const width = Math.min(capHalf, bottomHalf) - 0.08;
  const height = Math.abs(rise) * span / length;
  if (width > 0 && span > 0 && height > 0.015 && height < 0.2)
    addBox(mesh, center, dir, span, width, capY, capY + height + 0.02, color, false);
}
