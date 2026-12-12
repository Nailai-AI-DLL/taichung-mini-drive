// 最終斷面以量化後的有限線段為準，同時留出尚未開放的匝道範圍。
import { RoadIndex } from '../../../src/map/road-index';
import { QUANT, type WorldJson } from '../../../src/map/types';
import { decodeTreeKind, TREE_SCALE_CODE } from '../../../src/config/furniture';

export function clearStreetObstacles({ roads, furniture, meta: { stats } }: WorldJson) {
  if (!furniture) return;
  const index = new RoadIndex(roads.map(r => ({ ...r, points: r.pts.map(p => p / QUANT), elev: undefined })));
  const clean = (values: number[], stride: number, radius: number) => {
    let write = 0;
    for (let i = 0; i < values.length; i += stride) {
      const x = values[i] / QUANT, z = values[i + 1] / QUANT;
      if (index.near(x, z).some(h => h.distance < h.way.width / 2 + radius)) continue;
      for (let j = 0; j < stride; j++) values[write++] = values[i + j];
    }
    values.length = write;
    return write / stride;
  };
  stats.furnitureTrees = clean(furniture.trees, 3, 0.16);
  stats.furnitureLights = clean(furniture.lights, 3, 0.12);
  stats.furnitureSignals = clean(furniture.signals, 4, 0.12);
  stats.furnitureBusStops = clean(furniture.busStops, 4, 0.1);
  stats.furnitureScooterRows = clean(furniture.scooters, 5, 0.3);
  for (const key of Object.keys(stats)) if (key.startsWith('furnitureTreeKind')) delete stats[key];
  stats.furnitureTreesGov = 0;
  for (let i = 2; i < furniture.trees.length; i += 3) {
    const code = furniture.trees[i], key = 'furnitureTreeKind' + decodeTreeKind(code).kind;
    stats[key] = (stats[key] ?? 0) + 1;
    if (code >= TREE_SCALE_CODE) stats.furnitureTreesGov++;
  }
  stats.furnitureBusShelters = 0;
  stats.furnitureScooters = 0;
  for (let i = 3; i < furniture.busStops.length; i += 4) stats.furnitureBusShelters += furniture.busStops[i];
  for (let i = 3; i < furniture.scooters.length; i += 5) stats.furnitureScooters += furniture.scooters[i];
}
