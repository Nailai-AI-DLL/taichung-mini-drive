// node --import tsx tools/research/building-coincidence.mjs [結果.json] [public/map]
// 逐格重擠出完整物理批次，直接讀取繪圖索引判斷可見性，不呼叫去重函式當答案。
import assert from 'node:assert/strict';
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fetchWorld } from '../../src/map/load.ts';
import { FLOOR_HEIGHT, KIND } from '../../src/config/buildings.ts';
import { PALETTE, hexToRgb } from '../../src/config/palette.ts';
import { buildChunk, buildingRoofRgb, colliderMeshes, extrudeBuilding, planBuildings } from '../../src/world/chunks.ts';
import { FrontageIndex } from '../../src/world/gen/frontage.ts';
import { CODE_DISTRICT, MeshBuilder } from '../../src/world/gen/mesh.ts';
import { PLAIN_CODE } from '../../src/world/gen/extrude.ts';
import { addShopHeaders } from '../../src/world/gen/shop-signs.ts';
import { addRoofProps } from '../../src/world/gen/roof-props.ts';
import { extendBuildingSkirt, shiftMeshRangeY } from '../../src/world/gen/terrain.ts';
import { outlineKey } from './setback-audit.mjs';

const [, , dest = 'docs/qa/taichung-9-2026-12-13/districts/coincidence.json', map = 'public/map'] = process.argv;
import { furnitureShowFromSearch, setFurnitureShow } from '../../src/config/furniture.ts';
setFurnitureShow(furnitureShowFromSearch(''));
const world = await fetchWorld('range-a', {
  fetchFn: async (url) => new Response(readFileSync(join(map, url.slice('/map/'.length)))),
  initialTileRadius: Infinity,
});
assert(world.elevation && world.tiles?.loaded.size === world.tiles?.available.size);
const groups = new Map(),
  boards = new Set(),
  exceptions = [],
  paired = [];
const totals = {
  buildingChunks: 0,
  sourceParts: 0,
  visibleParts: 0,
  overlapGroups: 0,
  overlapMembers: 0,
  fullyMergedGroups: 0,
  mixedHeightGroups: 0,
  containedShells: 0,
  removedShellCopies: 0,
  chunksWithDrawIndex: 0,
  colliderTriangles: 0,
  drawnShellTriangles: 0,
  removedRoofPropTriangles: 0,
  sourceShopfronts: 0,
  visibleShopfronts: 0,
  sharedFrontGroups: 0,
  removedHeaderBays: 0,
  projectingSigns: 0,
  repeatedProjectingSigns: 0,
  separateLandmarkSolids: 0,
};
const roofColors = { shed: PALETTE.roofShed.map(hexToRgb), tank: hexToRgb(PALETTE.roofTank) };
const outline = (rings) => outlineKey(rings.map((r) => r.flat()));
const bytes = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);
const same = (a, b, where) => assert(bytes(a).equals(bytes(b)), where);
const frontKey = (f) =>
  JSON.stringify([f.a, f.b, f.normal, f.baseY, f.bays, f.depth, f.roadId, f.openStart, f.openEnd]);

// 保留完整投影以跨格核對，沒有重複的建物不保留網格。
for (const c of world.chunks.values()) {
  for (const s of c.furniture.signs) {
    const key = [s.p, s.a, s.y0, s.y1].join('/');
    totals.projectingSigns++;
    if (boards.has(key)) totals.repeatedProjectingSigns++;
    boards.add(key);
  }
  if (!c.buildings.length && !c.landmarks.length) continue;
  const m = buildChunk(c, false, world.elevation, [], world.json.meta.bounds);
  assert.equal(colliderMeshes(m)[0], m.buildings);
  assert.equal(m.landmarkSolids.length, c.landmarks.length);
  totals.separateLandmarkSolids += c.landmarks.length;
  if (!c.buildings.length) continue;
  totals.buildingChunks++;
  const ix = m.buildingDrawIndex ?? m.buildings.index;
  if (m.buildingDrawIndex) totals.chunksWithDrawIndex++;
  totals.colliderTriangles += m.buildings.index.length / 3;
  totals.drawnShellTriangles += ix.length / 3;
  const roads = c.roads.filter((r) => !r.elev?.some((y) => y > 0.05)).concat(c.frontageContext ?? []);
  const streets = new FrontageIndex(roads, c.buildings);
  const plans = planBuildings(c.buildings, streets, world.elevation, c);
  assert.equal(plans.length, c.buildings.length);
  totals.sourceParts += plans.length;
  const b = new MeshBuilder({ wall: true }),
    props = new MeshBuilder({ wall: true });
  props.code = PLAIN_CODE;
  let cursor = 0;
  for (const { bd, terrain, plan } of plans) {
    const start = b.idx.length,
      vertex = b.vertexCount;
    const roof = extrudeBuilding(b, bd, plan);
    extendBuildingSkirt(
      b.pos,
      vertex,
      b.vertexCount,
      terrain.maxY,
      Math.max(3, terrain.maxY - terrain.minY + 2.5),
      b.wall,
    );
    assert(b.idx.length > start);
    // 逐筆檢查隱藏整棟或保留整棟，任一三角形被削掉或跨用鄰戶索引都失敗。
    const visible = ix[cursor] === b.idx[start];
    if (visible) {
      for (let j = start; j < b.idx.length; j++) assert.equal(ix[cursor++], b.idx[j]);
      totals.visibleParts++;
    } else totals.removedShellCopies++;
    if (roof) {
      const target = visible ? props : new MeshBuilder({ wall: true });
      const first = target.vertexCount;
      addRoofProps(
        target,
        roof,
        bd.t,
        bd.h / FLOOR_HEIGHT,
        bd.id,
        { ...roofColors, wall: plan.color, roof: buildingRoofRgb(bd.t) },
        Math.floor(plan.code / CODE_DISTRICT),
      );
      if (visible) shiftMeshRangeY(target.pos, first, target.vertexCount, terrain.maxY);
      else totals.removedRoofPropTriangles += target.idx.length / 3;
    }
    const { rings, front: f } = plan.walls,
      r = rings[0];
    const door = f && [r[f.edge], r[(f.edge + 1) % r.length], f.shop, f.bays, f.depth, f.left, f.right, f.roadId];
    const key = outline(bd.rings);
    const row = {
      chunk: c.key,
      id: bd.id,
      h: bd.h,
      kind: bd.t,
      shop: bd.s,
      protected: !!plan.passages || !!bd.col || bd.t === KIND.Temple,
      base: JSON.stringify(terrain),
      shape: outline(rings),
      door: JSON.stringify(door),
      visible,
    };
    const prev = groups.get(key);
    if (prev) prev.push(row);
    else groups.set(key, [row]);
  }
  assert.equal(cursor, ix.length);
  const original = b.toArrays();
  same(original.position, m.buildings.position, '碰撞座標 ' + c.key);
  same(original.index, m.buildings.index, '碰撞索引 ' + c.key);

  const fronts = m.shopfronts ?? [],
    shown = m.visibleShops ?? fronts;
  totals.sourceShopfronts += fronts.length;
  totals.visibleShopfronts += shown.length;
  assert.deepEqual(
    fronts.map((f) => [f.id, f.code, frontKey(f)]),
    streets.shopfronts.map((f) => [f.id, f.code, frontKey(f)]),
  );
  const distinct = Map.groupBy(fronts, frontKey);
  assert.equal(shown.length, distinct.size);
  for (const group of distinct.values()) {
    const selected = group.filter((f) => shown.includes(f));
    assert.equal(selected.length, 1);
    assert.equal(selected[0].id, Math.min(...group.map((f) => f.id)));
    if (group.length === 1) continue;
    const f = selected[0];
    totals.sharedFrontGroups++;
    totals.removedHeaderBays += (group.length - 1) * f.bays;
    paired.push({ chunk: c.key, ids: group.map((f) => f.id), visible: f.id, bays: f.bays });
  }
  addShopHeaders(props, shown, c.furniture.signs);
  // 高架橋的附加構件在同批次前綴，屋頂及橫招構成完整後綴。
  const suffix = props.toArrays();
  const base = (m.roofProps.position.length - suffix.position.length) / 3;
  assert(base >= 0 && (base === 0 || m.roadDeck?.index.length));
  same(m.roofProps.position.subarray(3 * base), suffix.position, '屋頂、橫招位置 ' + c.key);
  const start = m.roofProps.index.length - suffix.index.length;
  assert(start >= 0);
  if (base === 0) assert.equal(start, 0);
  for (let j = 0; j < suffix.index.length; j++) assert.equal(m.roofProps.index[start + j], suffix.index[j] + base);
}
for (const [key, rows] of groups) {
  if (rows.length === 1) {
    assert(rows[0].visible);
    continue;
  }
  totals.overlapGroups++;
  totals.overlapMembers += rows.length;
  const fields = ['chunk', 'h', 'kind', 'shop', 'base', 'shape', 'door'];
  const diff = fields.filter((k) => rows.some((r) => r[k] !== rows[0][k]));
  const visible = rows.filter((r) => r.visible);
  if (diff.includes('h')) totals.mixedHeightGroups++;
  for (const r of rows) {
    if (r.visible) continue;
    const match = visible.find((v) => !v.protected && v.id <= r.id && fields.every((k) => v[k] === r[k]));
    const taller = visible.find(
      (v) => !v.protected && v.h > r.h && ['chunk', 'shop', 'base', 'shape', 'door'].every((k) => v[k] === r[k]),
    );
    if (!match && taller) totals.containedShells++;
    assert(!r.protected && (match || taller), '隱藏不相容建築 ' + r.id);
  }
  if (visible.length === 1) totals.fullyMergedGroups++;
  else {
    if (rows.some((r) => r.protected)) diff.push('protected');
    assert(diff.length, '未解相同建築 ' + rows[0].id);
    exceptions.push({
      point: key.split(',').slice(0, 2).map(Number),
      differences: diff,
      parts: rows.map(({ id, h, kind, door, visible }) => ({ id, h, kind, front: !!door, visible })),
    });
  }
}
const result = {
  builtAt: world.json.meta.builtAt,
  osmTimestamp: world.json.meta.osmTimestamp,
  tiles: world.tiles.loaded.size,
  method:
    '全圖逐格重建。碰撞座標與索引逐位元組對照完整逐棟擠出結果，顯示索引逐棟核對。外環和中庭依精確座標消除繞向及起點差，再比對高度、用途、地形基座和開口。橫招及夜間燈光按同基準高、同路、同向、同開間的門面核對。直招只盤點。',
  limits:
    '圖形比對不辨認產權或現地店名。異高組只允許隱藏同基座、同開口且外框完全相同的較矮外殼。未掃描非完全相同的部分共牆。座標為公尺，例外 point 是輪廓頂點。',
  totals,
  exceptions,
  paired,
};
mkdirSync(dirname(dest), { recursive: true });
writeFileSync(dest, JSON.stringify(result, null, 2) + '\n');
console.log(totals);
