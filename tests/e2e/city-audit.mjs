// node --import tsx tests/e2e/city-audit.mjs
// 全區逐格產生，僅保留累計值。用真實地形、臨街索引與店招網格核對，另對道路細節做跨格檢查。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { BAR_LEN } from '../../src/config/street.ts';
import { QUANT } from '../../src/map/types.ts';
import { buildChunk, decodeWorld } from '../../src/world/chunks.ts';
import { GridElevationSampler, sunkHolesOf } from '../../src/world/surface.ts';
import { terrainSurface } from '../../src/world/gen/terrain.ts';
import { pointInPolygon } from '../../src/world/gen/geom.ts';
import { GLOW_CODE, MeshBuilder } from '../../src/world/gen/mesh.ts';
import { addStreetDetails } from '../../src/world/gen/street-details.ts';

const raw = readFileSync('public/map/range-a/world.json');
const world = decodeWorld(JSON.parse(raw.toString()));
const dem = JSON.parse(readFileSync('public/map/range-a/elevation.json', 'utf8'));
const dtm = new GridElevationSampler({ ...dem, heights: Float32Array.from(dem.heights, v => v / dem.quant) });
const { chunkSize, bounds } = world.json.meta;
const holes = sunkHolesOf(world.json.landmarks);
const tally = {
  sha256: createHash('sha256').update(raw).digest('hex'),
  chunks: world.chunks.size, detailed: 0, shops: 0, bays: 0, headers: 0, boards: 0, lights: 0,
  red: 0, yellow: 0, stalls: 0, pits: 0, triangles: 0, maxTrianglesPerChunk: 0,
  testedVertices: 0, insideRoad: 0, inCrossing: 0, inJunction: 0,
};

// 獨立量測頂點至路段折線的最短距離，1 cm 容差。平面道不與上層橋面混算。
function inRoad(x, z, {pts, width, elev}) {
  if (elev) return false;
  for (let i = 1; i < pts.length; i++) {
    const [a,b] = pts[i-1], dx = pts[i][0] - a, dz = pts[i][1] - b;
    const t = Math.max(0, Math.min(1, ((x-a)*dx+(z-b)*dz) / (dx*dx+dz*dz || 1)));
    if (Math.hypot(x-a-dx*t,z-b-dz*t) < width/2 - 0.01) return true;
  }
  return false;
}

function inCrossing(x, z, cw) {
  const dx = x - cw.p[0]/QUANT, dz = z - cw.p[1]/QUANT;
  const ux = Math.cos(cw.u/1000), uz = Math.sin(cw.u/1000);
  const vx = Math.cos(cw.v/1000), vz = Math.sin(cw.v/1000);
  const det = ux*vz-uz*vx;
  return Math.abs((dx*vz-dz*vx)/det) < BAR_LEN/2 && Math.abs((ux*dz-uz*dx)/det) < cw.h/QUANT;
}

function checkVertex(x,z) {
  tally.testedVertices++;
  let road = false, cross = false, junction = false;
  const cell = v => Math.floor(v/chunkSize);
  for (let i=cell(x-40);i<=cell(x+40);i++) for (let j=cell(z-40);j<=cell(z+40);j++) {
    const c = world.chunks.get(i+','+j);
    if (!c) continue;
    road ||= c.roads.some(r => inRoad(x,z,r));
    cross ||= c.street.crosswalks.some(cw => inCrossing(x,z,cw));
    junction ||= c.street.junctions.some(ring => pointInPolygon([x,z],ring));
  }
  if (road) tally.insideRoad++;
  if (cross) tally.inCrossing++;
  if (junction) tally.inJunction++;
}

for (const c of world.chunks.values()) {
  const m = buildChunk(c, true, dtm, holes, bounds);
  tally.lights += m.streetLights?.length ?? 0;
  tally.shops += m.shopfronts?.length ?? 0;
  for (const front of m.shopfronts ?? []) tally.bays += front.bays;
  for (const [part, sides] of [[m.roofProps,1],[m.furniture,2]]) {
    let vertices = 0;
    for (let i=0; i<part.wall.length; i+=3) {
      if (part.wall[i] >= -0.5 || part.wall[i+1] !== GLOW_CODE) continue;
      const u = -1 - part.wall[i], v = part.wall[i+2];
      assert.ok(u>0 && u<1 && v>0 && v<1 && (v<0.5) === (sides===1), c.key);
      vertices++;
    }
    assert.equal(vertices % (4*sides), 0, c.key);
    if (sides === 1) tally.headers += vertices/4;
    else tally.boards += vertices/8;
  }
  const layer = new MeshBuilder();
  const counts = addStreetDetails(layer, c, 0.045, terrainSurface(c.rect, dtm));
  for (const k of Object.keys(counts)) tally[k] += counts[k];
  const n = layer.idx.length/3;
  if (n) tally.detailed++;
  tally.triangles += n;
  tally.maxTrianglesPerChunk = Math.max(tally.maxTrianglesPerChunk, n);
  for (let i=0; i<layer.pos.length; i+=3) checkVertex(layer.pos[i],layer.pos[i+2]);
}
console.log(JSON.stringify(tally, null, 2));
assert.ok(tally.shops > 0 && tally.headers >= tally.shops && tally.boards > 0 && tally.lights > 0);
assert.ok(tally.testedVertices > 0 && tally.maxTrianglesPerChunk <= 296);
assert.equal(tally.insideRoad + tally.inCrossing + tally.inJunction, 0);
