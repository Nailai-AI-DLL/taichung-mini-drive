// 只限建圖階段。來源與各次異動留在 data/osm/derived，避免把診斷資料灌進每個可玩分塊。
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { isInterchangeRampEnabled } from '../../../src/map/elevated';
import { QUANT, type WorldBuilding, type WorldRoad } from '../../../src/map/types';
import { FLOOR_HEIGHT, KIND, ROOF_BOX_H, ROOF_BOX_MIN_FLOORS, ROOF_SHED_MAX_FLOORS, ROOF_SHED_RIDGE, ROOF_SHED_WALL, ROOF_TANK_H, TEMPLE_FLARE, TEMPLE_RIDGE_MAX } from '../../../src/config/buildings';
import { PARAPET_HEIGHT } from '../../../src/world/gen/extrude';
import { cleanRing, type Pt } from '../../../src/world/gen/geom';
import { clearBuildingsOffRoads, netArea } from './building-footprint';

function decode(v: number[]): Pt[] {
  const ring: Pt[] = [];
  for (let i = 0; i + 1 < v.length; i += 2) ring.push([v[i] / QUANT, v[i + 1] / QUANT]);
  return ring;
}

function encode(r: Pt[]) {
  return r.flatMap(([x, z]) => [Math.round(x * QUANT), Math.round(z * QUANT)]);
}

const area = (b: WorldBuilding) => Math.round(netArea(b.rings.map(decode)) * 1000) / 1000;

export class BuildingAudit {
  private lines: string[] = [];

  record(id: number, reason: string, details: Record<string, unknown> = {}) {
    this.lines.push(JSON.stringify({ id, reason, ...details }));
  }

  remove(b: WorldBuilding, reason: string, extra: Record<string, unknown> = {}) {
    this.record(b.id, reason, { beforeM2: area(b), afterM2: 0, ...extra });
  }

  write(path: string) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, this.lines.join('\n') + (this.lines.length ? '\n' : ''));
  }
}

// 取可能出現的最高附加物，避免店屋屋頂穿入橋板。這是建圖時的保守包絡，不是測繪高度。
export function buildingTop(b: WorldBuilding) {
  const h = b.h / QUANT;
  if (b.t === KIND.Temple) return h + TEMPLE_RIDGE_MAX + TEMPLE_FLARE;
  if ((b.t === KIND.House || b.t === KIND.Generic) && h <= ROOF_SHED_MAX_FLOORS * FLOOR_HEIGHT) {
    return h + ROOF_SHED_WALL + ROOF_SHED_RIDGE + ROOF_TANK_H;
  }
  if ((b.t === KIND.Apartment || b.t === KIND.Commercial || b.t === KIND.Public) && h >= ROOF_BOX_MIN_FLOORS * FLOOR_HEIGHT) return h + ROOF_BOX_H;
  return h + PARAPET_HEIGHT;
}

export function applyRoadClearance(
  buildings: WorldBuilding[], roads: WorldRoad[], govType: Map<number, string>,
  audit: BuildingAudit, inc: (key: string, amount?: number) => void,
  alignedServices?: ReadonlyMap<number, ReadonlySet<number>>,
  profiled?: ReadonlySet<WorldRoad>,
) {
  const res = clearBuildingsOffRoads(
    buildings.map((b) => cleanRing(decode(b.rings[0]))),
    roads.map((r) => ({
      id: r.osmId, pts: decode(r.pts), width: r.width, sidewalk: r.sidewalk, highway: r.highway,
      profiled: profiled?.has(r) && !r.layer,
      surveyed: alignedServices?.get(r.osmId),
      reserved: !isInterchangeRampEnabled(r.highway, r.name),
      elev: r.elev?.map((y) => y / QUANT),
    })),
    buildings.map((b) => b.rings.slice(1).map((r) => cleanRing(decode(r)))),
    buildings.map(buildingTop),
    buildings.map((b) => b.g === 1),
  );
  const nextPart = new Map<number, number>();
  const kindKey = (b: WorldBuilding) => 'buildingKind_' + Object.keys(KIND)[b.t];
  for (let i = buildings.length - 1; i >= 0; i--) {
    const b = buildings[i], r = res[i];
    if (r.under?.length) {
      audit.record(b.id, 'under-deck', { roads: r.under });
      inc('buildingsUnderDeck');
    }
    const roads = { roads: r.roadIds, reservedRamps: r.reserved };
    if (r.status === 'removed' || (r.status === 'through-service' && b.h < 50)) {
      audit.remove(b, r.status === 'through-service' ? 'low-service' : r.reason!, roads);
      inc(kindKey(b), -1);
      buildings.splice(i, 1);
      inc('buildingsRemovedOnRoad');
      inc('buildings', -1);
      continue;
    }
    if (r.status === 'through-service') inc('buildingsOverServiceRoad');
    if (r.status !== 'clipped' && r.reason !== 'topology') continue;
    if (r.recoveredCorner) inc('buildingsRecoveredAtCorners');
    const beforeM2 = area(b);
    b.rings = [r.ring, ...r.holes].map(encode);
    const children: number[] = [];
    let afterM2 = area(b);
    for (const piece of r.extra) {
      // 保留最大塊的既有正 ID。負值分給斷開的次要量體，子編號只依賴同來源。
      const k = (nextPart.get(b.id) ?? 0) + 1;
      const id = -(b.id * 1024 + k);
      if (k >= 1024 || !Number.isSafeInteger(id) || b.id <= 0) throw new Error('建築分棟編號溢位 ' + b.id);
      nextPart.set(b.id, k);
      children.push(id);
      const child = { ...b, id, rings: piece.map(encode) };
      buildings.push(child);
      afterM2 += area(child);
      if (govType.has(b.id)) govType.set(id, govType.get(b.id)!);
      inc('buildings');
      inc(kindKey(b));
      inc('buildingSplitParts');
    }
    audit.record(b.id, r.reason!, { ...roads, recoveredCorner: r.recoveredCorner, beforeM2, afterM2: Math.round(afterM2 * 1000) / 1000, children: children.length ? children : undefined });
    inc(r.reason === 'topology' ? 'buildingTopologyRepairs' : 'buildingsClippedOffRoad');
  }
}
