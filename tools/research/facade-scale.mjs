// node --import tsx tools/research/facade-scale.mjs [輸出資料夾] [public/map] [b114.dbf]
// 同圖重播 7B1 分格公式和新立面網格。切窗是材質座標投影，不代表螢幕可見或人行通達。
// B1B 只對照圖磚 g=1 的建物，面寬為遊戲選取的牆邊，樓層按遊戲高度，進深為騎樓或玄關退縮。
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fetchWorld } from '../../src/map/load.ts';
import { planBuildings, extrudeBuilding } from '../../src/world/chunks.ts';
import { signedArea } from '../../src/world/gen/geom.ts';
import { PARAPET_HEIGHT, insetRing } from '../../src/world/gen/extrude.ts';
import { FrontageIndex, addFrontage } from '../../src/world/gen/frontage.ts';
import { addShopHeaders } from '../../src/world/gen/shop-signs.ts';
import { shopBrightness } from '../../src/world/gen/night-shops.ts';
import { CODE_DISTRICT, MeshBuilder, unpackBuildingCode } from '../../src/world/gen/mesh.ts';
import { FACADE_STRIDE, STREET_FACE, frontageBays, garagePanels } from '../../src/world/gen/facade.ts';
import { DISTRICT } from '../../src/world/gen/district.ts';
import { FLOOR_HEIGHT, WINDOW_STYLE, SHOP_PILLAR_GAP, KIND } from '../../src/config/buildings.ts';

const out = process.argv[2] ?? 'tests/e2e/out/facade-scale';
const map = process.argv[3] ?? 'public/map';
const dbf = process.argv[4] ?? 'data/gov/buildings/shp/01-SHP/b114.dbf';
const gov = new Set();
const w = await fetchWorld('range-a', {
  fetchFn: async (url) => {
    assert.ok(url.startsWith('/map/'));
    const data = readFileSync(join(map, url.slice(5)));
    if (url.includes('/tiles/')) for (const b of JSON.parse(data).buildings) if (b.g) gov.add(b.id);
    return new Response(data);
  },
  initialTileRadius: Infinity,
});
assert.ok(w.elevation && w.tiles.loaded.size === w.tiles.available.size);

// b114.dbf 如有提供，只掃描 ID 與 B1B。ID 對應建圖時的 64 筆分片編號。
function rowTypes() {
  if (!existsSync(dbf) && !process.argv[4]) return;
  const db = readFileSync(dbf),
    head = db.readUInt16LE(8),
    size = db.readUInt16LE(10);
  const cols = {},
    result = new Map();
  for (let i = 32, p = 1; i + 32 <= head; i += 32) {
    const n = db[i + 16];
    cols[db.toString('ascii', i, i + 11).split('\0')[0]] = [p, p + n];
    p += n;
  }
  const read = (i, [a, b]) => Number(db.toString('ascii', i + a, i + b).trim());
  const ids = new Set(Array.from(gov, sourceId));
  for (let i = head; i < head + db.readUInt32LE(4) * size; i += size) {
    const id = read(i, cols.ID);
    if (ids.has(id)) result.set(id, read(i, cols.B1B));
  }
  return result;
}
function sourceId(id) {
  return Math.floor((id - 8_000_000_000) / 64);
}
const types = rowTypes();
const round = (n) => Math.round(1000 * n) / 1000;
function quantiles(a) {
  a.sort((x, y) => x - y);
  return [0, 0.05, 0.25, 0.5, 0.75, 0.95, 1].map((p) => round(a[Math.floor((a.length - 1) * p)]));
}
const stats = {
  builtAt: w.json.meta.builtAt,
  tiles: w.tiles.loaded.size,
  b114: !!types,
  percentiles: [0, 5, 25, 50, 75, 95, 100],
  before: {},
  after: {},
  groups: {},
};
const dimensions = {};
const before = stats.before,
  after = stats.after;
for (const side of [before, after])
  Object.assign(side, {
    headers: 0,
    crossPillar: 0,
    frontsCrossPillar: 0,
    signAreaM2: 0,
    cutShop: 0,
    cutHome: 0,
    homeWindowBelowFirstFloor: 0,
    garageOver4m3: 0,
    garagePanels: 0,
    parapetWindowBuildings: 0,
  });
const rows = [
  'building,road,x,z,usage,B1B,width_m,floors,depth_m,bays,oldSigns,newSigns,oldCross,newCross,oldCut,newCut,windowGroups,garagePanels',
];
function record(group, width, floors, depth, pitch) {
  const g = (dimensions[group] ??= { widthM: [], floors: [], depthM: [], pitchM: [] });
  g.widthM.push(width);
  g.floors.push(floors);
  g.depthM.push(depth);
  g.pitchM.push(pitch);
}
function opening(code) {
  const { kind, seed } = unpackBuildingCode(code);
  const zone = Math.floor(code / CODE_DISTRICT);
  let [period, glass] = WINDOW_STYLE[kind];
  if ((kind === KIND.Apartment || kind === KIND.Generic) && (seed * 0.3719) % 1 > 0.66)
    glass = Math.min(period - 0.35, glass * 1.15);
  if (zone === DISTRICT.seventh) return [1.92, 1.78];
  if (zone === DISTRICT.central) glass = Math.min(glass, period * 0.58);
  if (zone === DISTRICT.shuinan) glass = period - 0.32;
  return [period, glass];
}

// 只有整層、外牆延伸到女兒牆且窗下緣低於女兒牆高，舊材質才有額外窗帶。
// 對全圖這類候選棟重建網格，檢查每個到達屋頂的有窗外牆頂點是否具備截止樓層。
function inspectRoof(bd, plan) {
  if (bd.t > KIND.Commercial || bd.h <= 5 || plan.walls.holes.length > 0) return false;
  const zone = Math.floor(plan.code / CODE_DISTRICT);
  const low =
    zone === DISTRICT.seventh
      ? 0.28
      : zone === DISTRICT.shuinan
        ? 0.63
        : zone === DISTRICT.central
          ? 0.82
          : WINDOW_STYLE[bd.t][2];
  const floors = Math.round(bd.h / FLOOR_HEIGHT);
  if (low >= PARAPET_HEIGHT || Math.abs(bd.h - floors * FLOOR_HEIGHT) > 1e-6) return false;
  const ring = plan.walls.rings[0];
  if (signedArea(ring) <= 150 || !insetRing(ring, 0.35)) return false;
  const m = new MeshBuilder({ wall: true });
  extrudeBuilding(m, bd, plan);
  const wall = m.toArrays().wall;
  let missed = false,
    checked = 0;
  for (let i = 0; i < wall.length; i += 3) {
    if (wall[i + 2] <= bd.h + 0.01 || !unpackBuildingCode(wall[i + 1]).seed) continue;
    checked++;
    if (Math.floor(wall[i + 1] / FACADE_STRIDE) % STREET_FACE !== floors) missed = true;
  }
  assert.ok(checked > 0);
  before.parapetWindowBuildings++;
  after.parapetWindowBuildings += Number(missed);
  return true;
}
function inspectSigns(s, boards, width) {
  const count = Math.min(s.bays, Math.max(1, Math.round(width / 5)));
  const oldWidth = Math.min(4.3, width / count - 0.36),
    pitch = width / s.bays;
  const m = new MeshBuilder({ wall: true });
  addShopHeaders(m, [s], boards);
  assert.equal(m.vertexCount, 4 * s.bays);
  const crosses = (a, b) => {
    for (let k = 1; k < s.bays; k++) if (a < k * pitch + 0.17 && b > k * pitch - 0.17) return 1;
    return 0;
  };
  let old = 0,
    now = 0;
  for (let j = 0; j < count; j++) {
    const center = (width * (j + 0.5)) / count;
    old += crosses(center - oldWidth / 2, center + oldWidth / 2);
  }
  const along = (i) => (m.pos[i] - s.a[0]) * -s.normal[1] + (m.pos[i + 2] - s.a[1]) * s.normal[0];
  for (let j = 0; j < s.bays; j++) {
    const i = 12 * j,
      a = along(i + 3),
      b = along(i),
      h = m.pos[i + 7] - m.pos[i + 1];
    now += crosses(a, b);
    assert.ok(a >= j * pitch + 0.29999 && b <= (j + 1) * pitch - 0.29999 && Math.abs((b - a) / h - 502 / 118) < 1e-6);
    assert.equal(m.col[i], Math.round(shopBrightness(s.code, j) * 255));
    after.signAreaM2 += (b - a) * h;
  }
  before.headers += count;
  after.headers += s.bays;
  before.signAreaM2 += count * oldWidth * 0.64;
  before.crossPillar += old;
  after.crossPillar += now;
  before.frontsCrossPillar += Number(old > 0);
  after.frontsCrossPillar += Number(now > 0);
  return [count, s.bays, old, now];
}
for (const c of w.chunks.values()) {
  if (!c.buildings.length) continue;
  const roads = c.roads.filter((r) => !r.elev?.some((y) => y > 0.05));
  const index = new FrontageIndex(roads.concat(c.frontageContext ?? []), c.buildings);
  let si = 0;
  for (const { bd, plan } of planBuildings(c.buildings, index, w.elevation, c)) {
    const parapet = inspectRoof(bd, plan);
    const f = plan.walls.front;
    if (!f) continue;
    const r = plan.walls.rings[0],
      a = r[f.edge],
      b = r[(f.edge + 1) % r.length];
    const width = Math.hypot(b[0] - a[0], b[1] - a[1]),
      floors = Math.floor(bd.h / FLOOR_HEIGHT + 1e-6);
    const type = gov.has(bd.id) ? types?.get(sourceId(bd.id)) : undefined;
    const use = f.shop ? 'shop' : 'home',
      bays = frontageBays(width, f);
    record(use, width, floors, f.depth, width / bays);
    if (type === 3) record(use + 'B1B3', width, floors, f.depth, width / bays);
    const m = new MeshBuilder({ wall: true });
    addFrontage(m, r, f, bd.h + (parapet ? PARAPET_HEIGHT : 0), plan.color, plan.code);
    const wall = m.toArrays().wall;
    const tag = Math.floor(wall[1] / FACADE_STRIDE);
    assert.equal(wall[1] % FACADE_STRIDE, plan.code);
    assert.equal(tag, STREET_FACE + floors);
    assert.equal(wall[6] - wall[0], bays * SHOP_PILLAR_GAP);
    const [period, glass] = opening(plan.code);
    const cuts = (n) => Number(Math.abs((n % 1) - 0.5) < glass / (2 * period) - 1e-6);
    const oldCut = cuts((f.shop ? f.bays * 4 : width) / period);
    const newCut = cuts((wall[6] / SHOP_PILLAR_GAP) * Math.max(1, Math.round(SHOP_PILLAR_GAP / period)));
    const metric = f.shop ? 'cutShop' : 'cutHome';
    before[metric] += oldCut;
    after[metric] += newCut;
    let signs = [0, 0, 0, 0],
      panels = 0;
    if (f.shop) {
      const s = index.shopfronts[si++];
      assert.equal(s.id, bd.id);
      signs = inspectSigns(s, c.furniture.signs, width);
    } else {
      const span = width - 0.6 - Math.min(1.12, width * 0.35);
      panels = garagePanels(width);
      assert.ok(wall.some((u, i) => i % 3 === 0 && u === -1 - panels / 2));
      before.homeWindowBelowFirstFloor++;
      after.homeWindowBelowFirstFloor += Number(tag < STREET_FACE);
      before.garageOver4m3 += Number(span > 4.3);
      after.garageOver4m3 += Number(span / panels > 4.3);
      before.garagePanels++;
      after.garagePanels += panels;
    }
    rows.push(
      [
        bd.id,
        f.roadId,
        round((a[0] + b[0]) / 2),
        round((a[1] + b[1]) / 2),
        use,
        type,
        round(width),
        floors,
        f.depth,
        f.bays,
        ...signs,
        oldCut,
        newCut,
        bays,
        panels,
      ].join(','),
    );
  }
  assert.equal(si, index.shopfronts.length);
}
for (const [k, g] of Object.entries(dimensions)) {
  stats.groups[k] = { count: g.widthM.length };
  for (const [metric, a] of Object.entries(g)) stats.groups[k][metric] = quantiles(a);
}
for (const s of [before, after]) s.signAreaM2 = round(s.signAreaM2);
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'summary.json'), JSON.stringify(stats, null, 2) + '\n');
writeFileSync(join(out, 'fronts.csv'), rows.join('\n') + '\n');
console.log(stats);
