import { QUANT, type WorldJson, type WorldStreet } from '../../../src/map/types';
import type { Pt } from '../../../src/world/gen/geom';
import { miterNormals } from '../../../src/world/gen/polyline';

type Median = WorldStreet['medians'][number];

/** 寬分隔帶內有沿路明渠時，將綠帶分成兩岸。橫向過橋與局部相交的水道不挖開橋面。 */
export function preserveMedianCanals(world: WorldJson) {
  if (!world.street || !world.waterways.length) return;
  const channels = world.waterways.flatMap(({ pts, w }) => {
    const segments = [];
    for (let i = 2; i < pts.length; i += 2) {
      const x = pts[i-2], z = pts[i-1], dx = pts[i]-x, dz = pts[i+1]-z;
      const len = Math.hypot(dx, dz);
      if (len >= 2 * QUANT) segments.push({ x, z, len, dx: dx/len, dz: dz/len, width: w*QUANT });
    }
    return segments;
  });

  world.street.medians = world.street.medians.flatMap(md => {
    if (md.ws.length < 2 || md.ws.some(w => w < 9 * QUANT)) return [md];
    const line: Pt[] = md.ws.map((_, i) => [md.pts[2*i], md.pts[2*i+1]]);
    const normals = miterNormals(line);
    // 各點均須有同一段水道貫穿，且兩邊各留至少一公尺。沿用圖資的公寸單位。
    for (const c of channels) {
      const banks: Median[] = [{pts: [], ws: []}, {pts: [], ws: []}];
      for (let i = 0; i < line.length; i++) {
        const [x,z] = line[i], { n, k } = normals[i];
        const along = (x-c.x)*c.dx + (z-c.z)*c.dz, cos = n[0]*c.dz - n[1]*c.dx;
        if (along < 0 || along > c.len || Math.abs(cos) < 0.98 || k > 1.02) break;
        const offset = ((c.x-x)*c.dz - (c.z-z)*c.dx) / cos;
        const halfWater = c.width / (2*Math.abs(cos)), edge = md.ws[i]*k/2;
        if (Math.abs(offset) + halfWater + QUANT > edge) break;
        for (const [j, sign] of [1,-1].entries()) {
          const inner = offset + sign*halfWater, center = (inner + sign*edge)/2;
          banks[j].pts.push(Math.round(x+n[0]*center), Math.round(z+n[1]*center));
          banks[j].ws.push(Math.round((edge-sign*inner)/k));
        }
      }
      if (banks[0].ws.length === line.length) return banks;
    }
    return [md];
  });
}
