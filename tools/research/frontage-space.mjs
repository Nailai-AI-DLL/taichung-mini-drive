// node --import tsx tools/research/frontage-space.mjs [輸出資料夾] [地圖根目錄] [舊 fronts.csv]
// 量測遊戲幾何，非地籍、法規或螢幕像素。全圖含 DTM，使用遊戲預設的街道物件設定。
// Rapier 取目標區塊所在整列與左右鄰列，排除地形自身和動態車輛。過大的跨區物件可能漏測。
import { obstacleSurvey } from './entry-obstacles.mjs';
import { entrySearch } from './entry-paths.mjs';
import { loadEntryRoutes } from '../../src/world/gen/entry-guides.ts';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import R from '@dimforge/rapier3d-compat';
import { fetchWorld } from '../../src/map/load.ts';
import { addStaticTrimesh, addStaticFurniture, addStaticRoadDeck, removeBody } from '../../src/physics/world.ts';
import { buildChunk, buildFurniture, colliderMeshes, furnitureCollision } from '../../src/world/chunks.ts';
import { sunkHolesOf } from '../../src/world/surface.ts';
import { terrainSurface } from '../../src/world/gen/terrain.ts';
import { signedArea } from '../../src/world/gen/geom.ts';
import { ALT_PAVERS, HOME_PAVERS, SHOP_PAVERS } from '../../src/world/gen/forecourt.ts';
import { MeshBuilder, GLOW_CODE } from '../../src/world/gen/mesh.ts';
import { addStreetDetails } from '../../src/world/gen/street-details.ts';
import { setFurnitureShow, furnitureShowFromSearch, SCOOTER_SLOT } from '../../src/config/furniture.ts';

const out = process.argv[2] ?? 'tests/e2e/out/frontage-space';
const map = process.argv[3] ?? 'public/map';
const candidate = process.argv.find(arg => arg.startsWith('--routes='));
if (candidate) loadEntryRoutes(JSON.parse(readFileSync(candidate.slice('--routes='.length), 'utf8')));
const show = furnitureShowFromSearch('');
setFurnitureShow(show);
const w = await fetchWorld('range-a', {
  fetchFn: async url => {
    assert.ok(url.startsWith('/map/'));
    return new Response(readFileSync(join(map, url.slice(5))));
  },
  initialTileRadius: Infinity,
});
assert.equal(w.tiles.loaded.size, w.tiles.available.size);
assert.ok(w.elevation);
const holes = sunkHolesOf(w.json.landmarks);
await R.init();
const pw = { R, world: new R.World({ x: 0, y: 0, z: 0 }) };
const identity = { x: 0, y: 0, z: 0, w: 1 };
const walker = new R.Capsule(0.55, 0.30);
const findPath = process.argv.includes('--plan') ? entrySearch(w) : undefined;
const obstacles=obstacleSurvey(w,pw.world,walker,identity);
const routes = [];
const probe = new R.Capsule(.53,.32);
const scooter = new R.Cuboid(0.39, 0.5, 0.95);
const count = {
  tiles: w.tiles.loaded.size, show, chunks: 0, buildings: 0, shopTagged: 0, footprintM2: 0,
  wallSectionHeightM: 1.5, upperSectionHeightM: 2.55,
  wallSectionM2: 0, upperSectionM2: 0, residentialPortals: 0, sourceSigns: 0,
  buildingColliderTriangles: 0, fronts: 0, bays: 0, pillars: 0, pillarFaceHit: 0,
  ownChunkRearHit: 0, ownChunkPillarHit: 0, bayRearHit: 0, soffitHit: 0, bayEnter: 0, insideSweep: 0, throughSweep: 0, behindPillars: 0, eitherSweep: 0,
  openEnds: 0, sharedWalls: 0, sharedSweep: 0, twoOpenEnds: 0,
  pathCandidates: 0, pathPass: 0, pathRecovered: 0, entryGuides: 0, guideSweep: 0, recoveredEntries: 0, shopPanels: 0, homePaths: 0,
  horizontal: { faces: 0, clear: 0 }, vertical: { faces: 0, clear: 0 },
  scooterRows: 0, scooterSlots: 0, paintedRows: 0, paintedSlots: 0, occupiedSlots: 0,
  paintedWithModel: 0, paintedWithScooterBox: 0, byDepth: {},
};
const widths = [], clearance = [], depths = [], stallSizes = [];
const sections = ['cx,cz,buildings,footprint_m2,wallSection_m2,upperSection_m2,residentialPortals,shops'];
const entries = ['cx,cz,building,roadId,bay,x,z,centerPass,offsetM,offsetPass,via,sourceBay,pathPass,sourceId,firstObstacle,obstacleChunk,obstacleBuildings'];
const fronts = ['cx,cz,building,roadId,x,z,width_m,depth_m,bays,rearHits,pillarHits,entries,insideSweep,throughSweep,behindPillars,normalX,normalZ,openStart,openEnd,sharedSweepAtEnd'];
const parking = ['cx,cz,x,z,width_m,depth_m,blocked,colliderKind'];
const obscured = ['cx,cz,orientation,x,y,z,nx,nz'];
const round = n => Math.round(n * 1000) / 1000;
function quantiles(values) {
  assert.ok(values.length>0);
  values.sort((a,b) => a-b);
  return [0, 0.05, 0.5, 0.95, 1].map(p => round(values[Math.floor((values.length-1)*p)]));
}
function ray(point, dir, max) {
  return pw.world.castRay(new R.Ray(point, dir), max, true)?.timeOfImpact ?? Infinity;
}
function sweep(p, q) {
  const delta = { x: q.x-p.x, y: q.y-p.y, z: q.z-p.z };
  return Number(!pw.world.castShape(p, identity, delta, walker, 0, 1, true));
}

function inspectShop(c, surface, f, building, shops) {
  const [x,z] = f.a, dx = f.b[0]-x, dz = f.b[1]-z, len = Math.hypot(dx,dz);
  const inward = { x: -f.normal[0], y: 0, z: -f.normal[1] };
  function point(s, d, height = 0.90) {
    const px = x + dx*s/len + inward.x*d, pz = z + dz*s/len + inward.z*d;
    return { x: px, y: surface.sampleY(px,pz) + height, z: pz };
  }
  // 以實際碰撞網格的第一交點為準。容差 3 cm，涵蓋量化和 Float32 誤差。
  const first = s => ray(point(s,-0.7,1.1), inward, 3.5) - 0.7;
  const own = s => building.castRay(new R.Ray(point(s,-0.7,1.1),inward),3.5,true)-0.7;
  let rear = 0, pillar = 0, entry = 0;
  for (let i=0; i<f.bays; i++) {
    const s = len*(i+0.5)/f.bays;
    const d = first(s);
    if (Math.abs(own(s)-f.depth)<0.03) count.ownChunkRearHit++;
    if (i && Math.abs(own(i*len/f.bays))<0.03) count.ownChunkPillarHit++;
    if (Math.abs(d-f.depth) < 0.03) { rear++; depths.push(d); }
    if (i && Math.abs(first(i*len/f.bays)) < 0.03) pillar++;
    const mid = point(s,f.depth/2,1);
    const head = ray(mid,{ x:0,y:1,z:0 },5);
    if (Math.abs(mid.y+head-f.baseY-2.32) < 0.03) {
      clearance.push(1+head);
      count.soffitHit++;
    }
    const straight = sweep(point(s,-0.7), point(s,f.depth-0.35));
    entry += straight;
    const offset = f.entryOffsets?.[i] ?? 0;
    const diverted = offset ? sweep(point(s+offset,-0.7), point(s+offset,f.depth-0.35)) : 0;
    if (offset) count.entryGuides++;
    count.guideSweep += diverted;
    if (!straight) count.recoveredEntries += diverted;
    // 避免把只走到其他開間、或只能單向穿過的走道算成可進入。
    const clear = pts => {
      const line = pts.map(([x,z])=>({x,z,y:surface.sampleY(x,z)+.9}));
      const pass = (p,q) => !pw.world.castShape(p,identity,{x:q.x-p.x,y:q.y-p.y,z:q.z-p.z},probe,0,1,true);
      return line.every((q,i)=> !i || (pass(line[i-1],q) && pass(q,line[i-1])));
    };
    if (findPath && !straight && !diverted) {
      const plan = findPath(f,i,shops,clear);
      if (plan) routes.push(plan);
    }
    const route = f.entryRoutes?.[i];
    const pathPass = route ? Number(clear(route.points)) : 0;
    if (route) count.pathCandidates++;
    count.pathPass+=pathPass;
    if (!straight && !diverted) count.pathRecovered+=pathPass;
    const cause = !straight && !diverted ? obstacles.scan(point(s,-0.7),point(s,f.depth-0.35),f.id) : ['','',''];
    const origin = point(s,0);
    entries.push([c.cx,c.cz,f.id,f.roadId,i+1,round(origin.x),round(origin.z),straight,round(offset),offset?diverted:'',route?.via??'',route?route.sourceBay+1:'',route?pathPass:'',route?.sourceId??'',...cause].join(','));
  }
  // 1.70 m 高、Ø0.60 m 膠囊。內部掃掠與穿越兩端牆的掃掠是不同問題。
  const along = s => point(s,f.depth/2);
  const inside = sweep(along(0.60),along(len-0.60));
  // 柱後淨深中線再試一次。若只有正中線撞柱，不能據此稱為無法通行。
  const behind = s => point(s,(f.depth + (f.bays>1 ? 0.34 : 0))/2);
  const alternative = sweep(behind(0.60),behind(len-0.60));
  const through = sweep(along(-0.50),along(len+0.50));
  // 每條已配對的共有壁只由前一棟的終點計數。穿越一條共有壁不代表整棟兩端皆通。
  count.openEnds += Number(!!f.openStart) + Number(!!f.openEnd);
  if (f.openStart && f.openEnd) count.twoOpenEnds++;
  let shared = '';
  if (f.openEnd) {
    count.sharedWalls++;
    shared = sweep(along(len-0.6),along(len+0.6));
    count.sharedSweep += shared;
  }
  const bin = count.byDepth[f.depth] ??= { fronts:0,bays:0,pillars:0,pillarFaceHit:0,
    bayRearHit:0,bayEnter:0,insideSweep:0,throughSweep:0,behindPillars:0,eitherSweep:0 };
  for (const tally of [bin,count]) {
    tally.fronts++; tally.bays += f.bays; tally.pillars += f.bays-1;
    tally.pillarFaceHit += pillar; tally.bayRearHit += rear; tally.bayEnter += entry;
    tally.behindPillars += alternative; tally.eitherSweep += Math.max(inside,alternative);
    tally.insideSweep += inside; tally.throughSweep += through;
  }
  widths.push(len);
  fronts.push([c.cx,c.cz,f.id,f.roadId,round(x+dx/2),round(z+dz/2),round(len),f.depth,
    f.bays,rear,pillar,entry,inside,through,alternative,...f.normal.map(round),Number(!!f.openStart),Number(!!f.openEnd),shared].join(','));
}

// 由實際網格找出圖集文字四邊形，直招的正反兩面分開量測。
function signFaces(mesh, kind) {
  const { wall, position:p, normal:n } = mesh;
  const faces = [];
  for (let i=0; wall && i<wall.length; i+=3) {
    if (!(wall[i] < -0.5 && wall[i+1] === GLOW_CODE)) continue;
    assert.ok(wall[i+9] < -0.5 && wall[i+10] === GLOW_CODE);
    faces.push({ kind, x:(p[i]+p[i+6])/2, y:(p[i+1]+p[i+7])/2,
      z:(p[i+2]+p[i+8])/2, nx:n[i], nz:n[i+2] });
    i += 9;
  }
  return faces;
}
function inspectSign(c,{ kind,x,y,z,nx,nz }) {
  count[kind].faces++;
  const hit = ray({x:x+3*nx,y,z:z+3*nz},{x:-nx,y:0,z:-nz},2.98);
  if (!Number.isFinite(hit)) count[kind].clear++;
  else obscured.push([c.cx,c.cz,kind,round(x),round(y),round(z),round(nx),round(nz)].join(','));
}

// 重播地面細節以定位標線尾段，確認位置相符後，從實際 roadMarks 的橫桿反算車格。
function stalls(c, surface, marks, fronts) {
  if (!c.furniture.scooters.length) return [];
  const mb = new MeshBuilder();
  const { stalls } = addStreetDetails(mb,c,0.045,surface,fronts);
  if (!stalls) return [];
  const p = marks.position, off = p.length-mb.pos.length;
  for (let i=0; i<mb.pos.length; i++) {
    if (i%3 !== 1) assert.equal(p[i+off],Math.fround(mb.pos[i]));
  }
  const pair = idx => {
    const i = off + idx*3;
    return [(p[i]+p[i+3])/2,(p[i+2]+p[i+5])/2];
  };
  let k = 0;
  function strip() {
    const a = pair(mb.idx[k]);
    do { k += 6; } while (mb.idx[k] === mb.idx[k-6]+2);
    const b = pair(mb.idx[k-6]+2);
    return { x:(a[0]+b[0])/2,z:(a[1]+b[1])/2,len:Math.hypot(a[0]-b[0],a[1]-b[1]) };
  }
  const result = [];
  while (result.length < stalls) {
    const edge = strip(), n = Math.round(edge.len/SCOOTER_SLOT);
    assert.ok(n >= 3 && n <= 9 && Math.abs(strip().len-edge.len)<0.01);
    count.paintedRows++;
    let a = strip();
    for (let i=0; i<n; i++) {
      const b = strip();
      result.push({x:(a.x+b.x)/2,z:(a.z+b.z)/2,angle:Math.atan2(b.z-a.z,b.x-a.x),
        width:Math.hypot(a.x-b.x,a.z-b.z),depth:(a.len+b.len)/2});
      a = b;
    }
  }
  assert.equal(result.length,stalls);
  return result;
}
function inspectSlot(c,surface,{x,z,width,depth,angle}) {
  count.paintedSlots++;
  const pos = {x,y:surface.sampleY(x,z)+0.55,z};
  const rotation = {x:0,y:Math.sin(-angle/2),z:0,w:Math.cos(angle/2)};
  const hit = pw.world.intersectionWithShape(pos,rotation,scooter);
  const blocked = Number(!!hit);
  count.occupiedSlots += blocked;
  stallSizes.push({width,depth});
  parking.push([c.cx,c.cz,round(x),round(z),round(width),round(depth),blocked,hit ? R.ShapeType[hit.shapeType()] : ''].join(','));
}

// 直接切開建築實際渲染及碰撞共用的三角網格。localY 按每棟建物的首層基準量測。
// 每個切面沿由低往高的邊至由高往低的邊定向積分，內院扣除，獨立柱加回。
// 同棟高度不足時沒有該切面，因此不可將兩高度之差全歸為退縮；跨棟重疊不做聯集。
function wallSection({position:p, index, wall}, h) {
  let twiceArea = 0;
  for (let i=0; i<index.length; i+=3) {
    const a = index[i]*3, b = index[i+1]*3, c = index[i+2]*3;
    const lowA = wall[a+2]<h, lowB = wall[b+2]<h, lowC = wall[c+2]<h;
    if (lowA===lowB && lowB===lowC) continue;
    let ax,az,bx,bz;
    for (let j=0; j<3; j++) {
      const u = index[i+j]*3, v = index[i+(j+1)%3]*3;
      const y = wall[u+2], y2 = wall[v+2];
      if ((y<h)===(y2<h)) continue;
      const t = (h-y)/(y2-y);
      const x = p[u]+(p[v]-p[u])*t, z = p[u+2]+(p[v+2]-p[u+2])*t;
      if (y<h) { ax=x; az=z; } else { bx=x; bz=z; }
    }
    twiceArea += ax*bz-az*bx;
  }
  return twiceArea/2;
}

// addFrontage 的住宅門廊有獨立的 2.48 m 下向簷底，每面兩個三角形。
// 其他平面（如屋頂、女兒牆）朝上，不納入住宅入口。
function homePortals({wall,normal,index}) {
  let n = 0;
  for (let i=0; i<index.length; i+=3) {
    const j = index[i]*3;
    if (normal[j+1]<-0.99 && Math.abs(wall[j+2]-2.48)<0.001) n++;
  }
  assert.equal(n%2,0);
  return n/2;
}

// 預設隱藏機車，另行驗證選配模式實際生成的模型中心及車列碰撞盒。
function inspectScooters(c,slots) {
  if (!slots.length) return;
  setFurnitureShow({ ...show, scooters:true });
  try {
    const { scooters } = buildFurniture(c,w.elevation);
    const boxes = furnitureCollision(c,w.elevation).boxes.slice(0,c.furniture.scooters.length);
    for (const {x,z} of slots) {
      for (let i=0; i<scooters.length; i+=4) {
        // scooterPoses 的前後錯位上限 10 cm，加 1 cm 浮點容差。
        if (Math.hypot(x-scooters[i],z-scooters[i+1]) < 0.11) { count.paintedWithModel++; break; }
      }
      if (boxes.some(b => {
        const dx=x-b.x, dz=z-b.z, u=Math.cos(b.a), v=Math.sin(b.a);
        return Math.abs(dx*u+dz*v)<b.hx && Math.abs(dz*u-dx*v)<b.hz;
      })) count.paintedWithScooterBox++;
    }
  } finally { setFurnitureShow(show); }
}

function prepare(c) {
  count.chunks++;
  const start = count.footprintM2;
  count.sourceSigns += c.furniture.signs.length;
  for (const b of c.buildings) {
    count.buildings++;
    if (b.s) count.shopTagged++;
    count.footprintM2 += b.rings.reduce((acc,r,i) => acc+(i?-1:1)*Math.abs(signedArea(r)),0);
  }
  count.scooterRows += c.furniture.scooters.length;
  for (const r of c.furniture.scooters) count.scooterSlots += r.n;
  const m = buildChunk(c,true,w.elevation,holes,w.json.meta.bounds);
  // 入口以單一四邊形繪製，從實際地面三角形復算住宅入口與店前鋪面片數。
  const {index, color} = m.ground;
  for(let i=0;i<index.length;i+=3) {
    const at=3*index[i];
    if (color[at]===HOME_PAVERS[0] && color[at+1]===HOME_PAVERS[1] && color[at+2]===HOME_PAVERS[2]) count.homePaths+=.5;
    if ((color[at]===SHOP_PAVERS[0] && color[at+1]===SHOP_PAVERS[1] && color[at+2]===SHOP_PAVERS[2]) ||
        (color[at]===ALT_PAVERS[0] && color[at+1]===ALT_PAVERS[1] && color[at+2]===ALT_PAVERS[2])) count.shopPanels+=.5;
  }
  // 高於住宅門把 (0.81–1.34 m) 的單面裝飾，避免在未封閉的切線上計算面積。
  const section = wallSection(m.buildings,count.wallSectionHeightM), upper = wallSection(m.buildings,count.upperSectionHeightM);
  const homes = homePortals(m.buildings);
  count.wallSectionM2 += section;
  count.upperSectionM2 += upper;
  count.residentialPortals += homes;
  sections.push([c.cx,c.cz,c.buildings.length,round(count.footprintM2-start),
    round(section),round(upper),homes,m.shopfronts?.length ?? 0].join(','));
  const surface = terrainSurface(c.rect,w.elevation);
  const bodies = colliderMeshes(m).map(arr => addStaticTrimesh(pw,arr.position,arr.index));
  count.buildingColliderTriangles += m.buildings.index.length/3;
  if (m.roadDeckCollision) bodies.push(addStaticRoadDeck(pw,m.roadDeck.position,m.roadDeckCollision));
  bodies.push(addStaticFurniture(pw,furnitureCollision(c,w.elevation)));
  obstacles.bind(c,bodies,m.buildings.index.length>0);
  const slots = stalls(c,surface,m.roadMarks,m.shopfronts);
  inspectScooters(c,slots);
  return { c,surface,bodies, shops:m.shopfronts ?? [], slots,
    signs:signFaces(m.roofProps,'horizontal').concat(signFaces(m.furniture,'vertical')) };
}

// 一次只留三列碰撞網格，等鄰列都進入 Rapier broad phase 再量中間一列。
// 固定舊門面的中點、法向、深度與開間數，保留改派牆段或已消失的樣本。
// 原座標與法向在歷史 CSV 保留三位小數，和未捨入的當期結果分列。
const previous = new Map(), pinned = ['cx,cz,id,x,z,bays,oldPass,pass,sameFront'];
if (process.argv[4] && !process.argv[4].startsWith('--')) {
  const lines = readFileSync(process.argv[4],'utf8').trim().split(/\r?\n/);
  assert.ok(lines.shift().startsWith('cx,cz,building,roadId,x,z,width_m,depth_m,bays'));
  for (const row of lines) {
    const fields = row.split(',').map(Number);
    const key = fields[0]+','+fields[1];
    if (!previous.has(key)) previous.set(key,[]);
    previous.get(key).push(fields);
  }
  count.pinned = { fronts:0,bays:0,oldPass:0,pass:0,sameFront:0,sameBays:0,sameOldPass:0,samePass:0,improved:0,worse:0 };
}
function replay(c,surface,shops) {
  const key = c.cx+','+c.cz;
  for (const [, ,id,road,x,z,width,depth,bays,,,oldPass,,,,nx,nz] of previous.get(key)??[]) {
    const length = Math.hypot(nx,nz), ux=-nz/length, uz=nx/length;
    const point = (s,d) => {
      const px=x+ux*s-uz*d, pz=z+uz*s+ux*d;
      return {x:px,y:surface.sampleY(px,pz)+.9,z:pz};
    };
    let pass=0;
    for(let i=0;i<bays;i++) {
      const s=width*((i+.5)/bays-.5);
      pass+=sweep(point(s,-.7),point(s,depth-.35));
    }
    const same = shops.some(f=>f.id===id && f.roadId===road && f.bays===bays && f.depth===depth &&
      Math.hypot((f.a[0]+f.b[0])/2-x,(f.a[1]+f.b[1])/2-z)<.01 &&
      Math.abs(Math.hypot(f.a[0]-f.b[0],f.a[1]-f.b[1])-width)<.01 && Math.hypot(f.normal[0]-nx,f.normal[1]-nz)<.002);
    const t=count.pinned;
    t.fronts++; t.bays+=bays; t.oldPass+=oldPass; t.pass+=pass; t.sameFront+=Number(same);
    if (same) { t.sameBays+=bays; t.sameOldPass+=oldPass; t.samePass+=pass; }
    t.improved+=Math.max(0,pass-oldPass); t.worse+=Math.max(0,oldPass-pass);
    if (!same || oldPass!==pass || pass!==bays) pinned.push([c.cx,c.cz,id,x,z,bays,oldPass,pass,Number(same)].join(','));
  }
  previous.delete(key);
}
const columns = new Map(), cache = new Map();
for (const c of w.chunks.values()) {
  if (!columns.has(c.cx)) columns.set(c.cx,[]);
  columns.get(c.cx).push(c);
}
for (let cx=Math.min(...columns.keys()); cx<=Math.max(...columns.keys())+1; cx++) {
  cache.set(cx,(columns.get(cx)??[]).map(prepare));
  pw.world.step();
  for (const { c,surface,shops,slots,signs,bodies } of cache.get(cx-1) ?? []) {
    if (previous.size) replay(c,surface,shops);
    for (const f of shops) inspectShop(c,surface,f,bodies[0].collider(0),shops);
    for (const slot of slots) inspectSlot(c,surface,slot);
    for (const sign of signs) inspectSign(c,sign);
  }
  for (const {bodies} of cache.get(cx-2) ?? []) for (const body of bodies) { if(body) obstacles.release(body); removeBody(pw,body); }
  cache.delete(cx-2);
  if (cx%8 === 0) console.error('Chunks:',count.chunks,'fronts:',count.fronts);
}
pw.world.free();
assert.equal(previous.size,0,'舊門面缺少對應區塊');
count.footprintM2 = round(count.footprintM2);
count.wallSectionM2 = round(count.wallSectionM2);
count.upperSectionM2 = round(count.upperSectionM2);
assert.ok(count.wallSectionM2 > 0 && count.upperSectionM2 > 0);
assert.equal(count.vertical.faces,2*count.sourceSigns);
assert.equal(count.openEnds,count.sharedWalls*2);
count.percentilesM = { p:[0,5,50,95,100],frontWidth:quantiles(widths),rearHitDepth:quantiles(depths),
  headroom:quantiles(clearance),slotWidth:quantiles(stallSizes.map(s=>s.width)),slotDepth:quantiles(stallSizes.map(s=>s.depth)) };
assert.equal(count.chunks,w.chunks.size);
mkdirSync(out,{recursive:true});
for (const [name,rows] of Object.entries({...(count.pinned?{pinned}:{}),entries,fronts,parking,obscured,sections})) {
  writeFileSync(join(out,name+'.csv'),rows.join('\n')+'\n');
}
if (findPath) writeFileSync(join(out,'routes.json'),JSON.stringify(routes,null,2)+'\n');
const summary = JSON.stringify(count,null,2);
writeFileSync(join(out,'summary.json'),summary+'\n');
console.log(summary);
