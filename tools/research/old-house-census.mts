// 統計磚造、木造老屋實際分到的外觀與斜瓦頂比例，以及透天各樓層的外觀（docs/decisions/0067）。唯讀。
// 用法：npx tsx tools/research/old-house-census.mts
import { readFileSync } from 'node:fs';
import { buildingRgb } from '../../src/world/chunks';
import { sharpFlags } from '../../src/world/chunks';
import { prepareWalls } from '../../src/world/gen/extrude';
import { DISTRICT, districtFacade, tiledRoof } from '../../src/world/gen/district';
import { centroid, type Pt } from '../../src/world/gen/geom';
import { buildingUse } from '../../src/world/gen/market-streets';

const names = Object.fromEntries(Object.entries(DISTRICT).map(([k, v]) => [v, k]));
const world = JSON.parse(readFileSync('public/map/range-a/world.json', 'utf8'));
const old: Record<string, number> = {}, floors: Record<string, Record<string, number>> = {};
let tiled = 0, aged = 0;
for (const b of world.buildings) {
  if (b.k) continue;
  const ring: Pt[] = [];
  for (let i = 0; i < b.rings[0].length; i += 2) ring.push([b.rings[0][i] / 10, b.rings[0][i + 1] / 10]);
  const use = buildingUse(b, ring), h = b.h / 10;
  const style = districtFacade(centroid(ring), use.t, h, b.id, buildingRgb(b.id, use.t), use.s, use.old)?.style ?? -1;
  const name = names[style] ?? 'other';
  if (use.old) {
    old[name] = (old[name] ?? 0) + 1;
    if (style === DISTRICT.brick || style === DISTRICT.plaster) { aged++; if (b.rings.length === 1 && tiledRoof(style, prepareWalls(ring, [], b.c && sharpFlags(ring.length, b.c), h, 0).rings[0], b.id)) tiled++; }
  } else if (use.t === 1) {
    const f = String(Math.min(6, Math.round(h / 3.2)));
    (floors[f] ??= {})[name] = (floors[f][name] ?? 0) + 1;
  }
}
console.log('磚造與木造', old, '斜瓦頂', tiled, (tiled / aged).toFixed(2));
console.log('其他透天，依樓層'); console.table(floors);
