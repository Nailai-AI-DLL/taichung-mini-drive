import { nearestGroundHit as chooseGroundHit, type RoadIndex } from '../map/road-index';
import type { World } from '../world/chunks';
import type { BigMap, BigMapPointInfo, BigMapShortcut } from '../ui/bigmap';

export function mapDestinations(world: World, roadIndex: RoadIndex) {
  const nearestGroundHit = (wx: number, wz: number, radius = 300) =>
    chooseGroundHit(roadIndex.near(wx, wz, radius));
  // 高架快速道路／國道專屬快速移動捷徑（直接降落在 8.5 m / 6.0 m 高架主線車道上）
  const highwayShortcuts: BigMapShortcut[] = [];
  const findElevatedShortcut = (
    highway: 'trunk' | 'motorway',
    nearX: number,
    nearZ: number,
    shortLabel: string,
    fullLabel: string,
    glyph: string,
    color: string,
    preferDir: 'N' | 'S' | 'E' | 'W' = 'N',
  ) => {
    let best: { d: number; x: number; z: number; elevY: number; headingDeg: number } | null = null;
    for (const w of world.roads) {
      if (w.highway !== highway || !w.elev?.length) continue;
      for (let i = 0; i + 3 < w.points.length; i += 2) {
        const ax = w.points[i], az = w.points[i + 1];
        const bx = w.points[i + 2], bz = w.points[i + 3];
        const dx = bx - ax, dz = bz - az;
        if (preferDir === 'N' && dz >= 0) continue;
        if (preferDir === 'S' && dz <= 0) continue;
        if (preferDir === 'E' && dx <= 0) continue;
        if (preferDir === 'W' && dx >= 0) continue;
        const idx = i / 2;
        const my = ((w.elev[idx] ?? 0) + (w.elev[idx + 1] ?? 0)) * 0.5;
        if (my < 5.0) continue;
        const mx = (ax + bx) * 0.5, mz = (az + bz) * 0.5;
        const d = Math.hypot(mx - nearX, mz - nearZ);
        if (!best || d < best.d) {
          const headingDeg = ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;
          best = { d, x: mx, z: mz, elevY: my, headingDeg };
        }
      }
    }
    if (best) {
      highwayShortcuts.push({
        label: shortLabel,
        glyph,
        color,
        target: { x: best.x, z: best.z, elevY: best.elevY, headingDeg: best.headingDeg, label: fullLabel },
      });
    }
  };
  findElevatedShortcut('trunk', -3750, 2200, '南屯段', '台 74 線高架（南屯段）', '74', '#C92A2A', 'N');
  findElevatedShortcut('trunk', -2850, -1400, '西屯段', '台 74 線高架（西屯段）', '74', '#C92A2A', 'N');
  findElevatedShortcut('trunk', -120, -3850, '中清段', '台 74 線高架（中清段）', '74', '#C92A2A', 'E');
  findElevatedShortcut('trunk', 2600, -3880, '潭子段', '台 74 線高架（潭子段）', '74', '#C92A2A', 'E');
  findElevatedShortcut('trunk', 6250, -3150, '潭興段', '台 74 線高架（潭興段）', '74', '#C92A2A', 'S');
  findElevatedShortcut('trunk', 6165, 45, '太原段', '台 74 線高架（太原段）', '74', '#C92A2A', 'N');
  findElevatedShortcut('trunk', 5100, 2700, '太平大里段', '台 74 線高架（太平大里段）', '74', '#C92A2A', 'N');
  findElevatedShortcut('motorway', -2900, -1070, '國一台中段', '國道一號主線（台中段）', '1', '#0E6B42', 'N');


  const describePoint: NonNullable<BigMap['describePoint']> = (wx, wz, hitRadiusM) => {
    for (const sc of highwayShortcuts) {
      if (Math.hypot(sc.target.x - wx, sc.target.z - wz) <= hitRadiusM * 1.25) {
        return sc.target;
      }
    }
    let bestPlace: BigMapPointInfo & { d: number } | null = null;
    for (const pl of world.json.places ?? []) {
      const d = Math.hypot(pl.x - wx, pl.z - wz);
      if (d <= hitRadiusM && (!bestPlace || d < bestPlace.d)) {
        const hit = nearestGroundHit(pl.px, pl.pz, 120);
        bestPlace = { x: hit?.x ?? pl.px, z: hit?.z ?? pl.pz, elevY: hit?.y, label: pl.name, d };
      }
    }
    if (bestPlace) return { x: bestPlace.x, z: bestPlace.z, elevY: bestPlace.elevY, label: bestPlace.label };
    let bestLm: BigMapPointInfo & { d: number } | null = null;
    for (const lm of world.json.landmarks) {
      const d = Math.hypot(lm.x - wx, lm.z - wz);
      if (d <= hitRadiusM && (!bestLm || d < bestLm.d)) {
        const hit = nearestGroundHit(lm.x, lm.z, 200);
        if (hit) bestLm = { x: hit.x, z: hit.z, elevY: hit.y, label: lm.name, d };
      }
    }
    if (bestLm) return { x: bestLm.x, z: bestLm.z, elevY: bestLm.elevY, label: bestLm.label };
    const hit = nearestGroundHit(wx, wz, 300);
    if (!hit) return null;
    return { x: hit.x, z: hit.z, elevY: hit.y, label: hit.way.name || '道路' };
  };
  return { highwayShortcuts, describePoint };
}
