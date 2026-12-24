// 把 world.json 的 2D 描述分到 250 m 格子,並生成單一格子的網格(docs/decisions/0012)。
// 不依賴 DOM 與 three.js,可在 Node 測試中使用。
import { DISTRICT, districtFacade } from './gen/district';
import industrialWays from './gen/industrial-ways.json';
import { addShopHeaders } from './gen/shop-signs';
import { addMarketSigns } from './gen/market-signs';
import { addOldTownDetails } from './gen/oldtown';
import { nearOpera } from './gen/district';
import { addFactoryName, addGroveDetails } from './gen/area-details';
import { addMarketFrames, addMarketNight, hasNightMarket, MARKET_POSTS, NIGHT_STALLS } from './gen/night-market';
import { buildingUse } from './gen/market-streets';
import { addCart, CART_DEPTH, CART_H, CART_LEN, marketStalls, type MarketStalls } from './gen/market-stalls';
import { alignDuplicateShopDoors, drawIndex, hiddenShells, visibleShops } from './gen/building-visibility';
import { PALETTE, hexToRgb } from '../config/palette';
import { conditionRamps } from '../map/ramp-geometry';
import { ensureBridgeClearance } from '../map/bridge-profile';
import { fitBridgeGrades } from '../map/bridge-grade';
import { playableRoads } from '../map/elevated';
import { QUANT, roadWayOf, type MeshArrays, type RoadWay, type WorldJson, type WorldStreet } from '../map/types';
import type { WorldTileCatalog } from '../map/tiles';
import { BAR_GAP, BAR_LEN, BAR_W, CURB_W, MEDIAN_CURB, MEDIAN_MIN, PAVE_OVERLAP } from '../config/street';
import { centroid, clipPolygon, clipPolyline, clipPolyline3D, hash32, pointInPolygon, type Pt, type Rect } from './gen/geom';
import { miterNormals } from './gen/polyline';
import { paintedLines } from './gen/painted-lines';
import { CODE_DISTRICT, MeshBuilder, packBuildingCode } from './gen/mesh';
import { addServiceLines, addStreetDetails } from './gen/street-details';
import { addJunctionSymbols, isJunctionSymbolMap } from './gen/junction-symbols';
import { addMedianNoses } from './gen/median-noses';
import { addDisc, addRibbon } from './gen/ribbon';
import { addElevatedRoads, bridgeStations, indexApproach, ELEVATED_ROAD_CFG, type ElevatedRoadPiece } from './gen/elevated-road';
import { buildChunkTerrain, buildingElevationRange, drapeMeshArrays, extendBuildingSkirt, shiftMeshRangeY, subdivideLine2D, terrainSurface, drapePavement } from './gen/terrain';
import type { ElevationSampler } from './surface';
import { extrude, extrudePrepared, prepareWalls, PLAIN_CODE } from './gen/extrude';
import { addEntryGuides } from './gen/entry-guides';
import { matchPassages, passagesAt, passageHeader, type Passage } from './gen/front-passage';
import { addGroundPatch } from './gen/ground-patches';
import { addRoadCap, addShoulder, addWalk, addWalkRing, inBounds, type Soft, WALK_MARGIN, walkRect } from './gen/walks';
import { buildLand, coverFor, type LandPatch } from './gen/land-cover';
import { addGreenwayBenches, GREENWAY_COLORS, greenwayFor, plantGreenway, type GreenwayBench, type GreenwayPatch } from './gen/greenway';
import { BANK_RGB, SPACE_COLORS, SPACE_LAYER, spacesFor, type OpenPatch } from './gen/open-space';
import { addForecourts } from './gen/forecourt';
import { FrontageIndex, type FrontageSource, type ShopFront } from './gen/frontage';
import { connectArcadeLinks, registerArcadeWorld } from './gen/arcade-links';
import { addRoofProps } from './gen/roof-props';
import { addBox, addBusStop, addSign, addSignal, addStreetLight, propPoses, scooterPoses, type FurnitureColors, genTreePoses } from './gen/furniture';
import { PROP_TREE_SCALE, propsMode } from '../config/props';
import { addViaduct, fitViaductPier, viaductCollision, viaductSpans, type ViaductSrc } from './gen/viaduct';
import { BUS_POLE_HIT_R, BUS_SHELTER_D, BUS_SHELTER_H, BUS_SHELTER_L, LIGHT_HIT_R, POST_HIT_H, SCOOTER_H, SCOOTER_LEN, SCOOTER_SLOT, SIGNAL_HIT_R, TREE_HIT_R, furnitureShow } from '../config/furniture';
import type { FurnitureCollision } from '../physics/world';
import { FLOOR_HEIGHT, KIND, type BuildingKind } from '../config/buildings';

// 各圖層高度(毫米級差距)。實際的前後順序靠地面材質依高度做的深度偏移(src/render/scene.ts),遠處也不會閃爍
import { SINK_RAIL_H } from '../map/types';
export { SINK_RAIL_H };
const Y_AREA = 0.01;
const Y_WATER = 0.015;
const Y_SIDEWALK = 0.02;
const Y_CURB = 0.025;
const Y_ROAD = 0.03;
const Y_MEDIAN = 0.035;
const Y_MEDIAN_TOP = 0.04;
const Y_MARK = 0.045;

type Rgb = [number, number, number];

interface RoadPiece {
  osmId?: number;
  pts: Pt[];
  width: number;
  sidewalk: number;
  /** 右側是快慢分隔帶,照舊畫淺色鋪面(0065) */
  div?: boolean;
  /** 裁切到街道細節範圍內的部分(畫路緣石) */
  curbs: Pt[][];
  /** 高架道路或上下匝道的各折點高度(公尺);未定義或全為 0 時為一般平面道路 */
  elev?: number[];
  lanes?: number;
  oneway?: boolean;
  highway?: string;
  layer?: number;
  name?: string;
}

/** 街道細節的平面四邊形:枕木線、分隔島(路緣 / 植栽) */
const enum QuadKind {
  Bar,
  MedianCurb,
  MedianTop,
}

interface StreetSrc {
  junctions: Pt[][];
  strips: { line: Pt[]; m: WorldStreet['strips'][number]['m'] }[];
  crosswalks: WorldStreet['crosswalks'];
  medians: { line: Pt[]; ws: number[] }[];
}

type SoftSource = Pick<ChunkSrc, 'areas' | 'waterways' | 'verges'>;

export interface ChunkSrc {
  junctionSymbols?: boolean;
  key: string;
  cx: number;
  cz: number;
  rect: Rect;
  openSpaces?: OpenPatch[];
  land?: LandPatch[];
  /** 草悟道的石板步道、自行車道與石椅（0068） */
  greenway?: { patches: GreenwayPatch[]; benches: GreenwayBench[] };
  verges?: { green: boolean; ring: Pt[] }[];
  /** 實際人行道(0065),裁到格子外擴 WALK_MARGIN。有這個欄位(含空陣列)時,推估的路側帶改畫柏油路肩 */
  walks?: Pt[][];
  roads: RoadPiece[];
  /** 相鄰格子的水面與綠地。路肩會補到格線外,要知道那裡是什麼(0066) */
  softContext?: SoftSource[];
  /** 鄰近 24 m 範圍內的高架路段(跨格判斷匯流開口和下層道路) */
  elevatedContext?: ElevatedRoadPiece[];
  /** 鄰格延伸到本格邊緣的平面道路，供橋墩避讓使用 */
  pierContext?: RoadPiece[];
  /** 鄰格路緣可能就在本格店家的門口。共用平面道路參照，不重複生成路面。 */
  frontageContext?: RoadPiece[];
  waterways: { pts: Pt[]; w: number }[];
  areas: { ring: Pt[]; k: 0 | 1 | 2 }[];
  /** t = 細分類(src/config/buildings.ts 的 KIND),s = 一樓畫店面 */
  /** col = 知名地點的外牆色(decisions/0031);沒有就依 id 從色票挑 */
  /** old：建物圖的房屋結構，1 木造、2 磚造（0067） */
  buildings: { id: number; h: number; t: BuildingKind; s: boolean; old?: 1 | 2; rings: Pt[][]; sharp?: boolean[]; col?: Rgb }[];
  /**
   * 經過這一格的街道細節(與其他格共用同一份物件)。虛線、枕木線、分隔島四邊形到 buildChunk 才產生,
   * 用完即丟:全區先展開會多佔約 54 MB 記憶體、載入多 130 ms(2026-10-31 實測)
   */
  street: StreetSrc;
  /** 地標:rings 為相對於 (x, z) 的局部座標 */
  landmarks: { id: string; name: string; model: string; x: number; z: number; h: number; sink?: number; rings: Pt[][] }[];
  /** 街道傢俱(0015 第四批):依位置分格;a = 懸臂朝向(弧度),arm = 懸臂長(公尺) */
  /** 機車排:p = 第一台中心、a = 排列方向、n = 台數、f = 車頭朝向 */
  furniture: {
    trees: Pt[];
    /** 和 trees 一一對應的樹種 */
    treeKinds: number[];
    /** stall = 攤位棚燈，只有地面光暈，沒有燈桿 */
    lights: { p: Pt; a: number; stall?: true }[];
    signals: { p: Pt; a: number; arm: number }[];
    scooters: { p: Pt; a: number; n: number; f: number }[];
    /** 直式招牌:p = 貼牆處、a = 伸出方向、y0 / y1 高度、c 底色 */
    signs: { p: Pt; a: number; y0: number; y1: number; c: number }[];
    /** 公車站:a = 朝向車道 */
    busStops: { p: Pt; a: number; shelter: boolean }[];
    /** 高架捷運經過這一格的部分(decisions/0030);沒有就沒有這個欄位 */
    viaduct?: ViaductSrc;
  };
}

export interface ChunkMeshes {
  /** 已知土地用途的底色，排在所有分塊的鋪裝與水道之前。 */
  land?: ReturnType<typeof buildLand>;
  /** 地面底層:綠地、水面、人行道、路緣石(renderOrder = 1, depthWrite = false) */
  ground: MeshArrays;
  /** 平面柏油路面與路口鋪面(renderOrder = 2, depthWrite = false;保證永遠覆蓋底層草地與人行道) */
  roadSurface?: MeshArrays;
  /** 道路標線、斑馬線與分隔島(renderOrder = 3, depthWrite = false;保證永遠清晰浮在路面上方不閃爍) */
  roadMarks?: MeshArrays;
  /** 建築外牆、屋頂(也是碰撞體) */
  buildings: MeshArrays;
  /** 視覺去重僅替換繪圖索引；物理及量測仍用 buildings.index。 */
  buildingDrawIndex?: Uint32Array;
  /** 附加物(鐵皮加蓋、水塔、屋突、橫招):和建築同材質一起畫,但不當碰撞體 */
  roofProps: MeshArrays;
  /** 經街道與建築輪廓檢查的可用店面。只供近景立面配件使用。 */
  shopfronts?: ShopFront[];
  /** 有重複門面時供橫招和夜間燈光使用；shopfronts 保留全部分戶。 */
  visibleShops?: ShopFront[];
  arcadePeers?: Set<string>;
  /** 街道傢俱(行道樹、路燈、號誌桿、機車):和建築同材質一起畫;碰撞不用這個網格,改用 furnitureCollision 的簡單形狀(0015 §11.6) */
  furniture: MeshArrays;
  /** 各桿六個燈片在傢俱網格內的起始頂點，順序對應 furniture.signals。 */
  signalStarts?: number[];
  /** 與路燈網格同批載入、卸載。保留分格時的燈位參照，不複製座標。 */
  streetLights?: ChunkSrc['furniture']['lights'];
  /** 機車:每台 [x, z, 車頭朝向, 車身色編號];執行端用一個共用的 InstancedMesh 畫(src/render/scooters.ts) */
  scooters: Float32Array;
  /** Tripo 樣板物件(樹、路燈;?props=gen 時為空):每個 [種類, x, z, 朝向, 大小];執行端用 src/render/props.ts 畫 */
  props: Float32Array;
  /** 每個地標外框擠出的量體(世界座標,順序同 ChunkSrc.landmarks):一律當碰撞體;模型載入失敗時拿來顯示 */
  landmarkSolids: MeshArrays[];
  /** 3D 高架道路與匝道的可見路面，包含標線 */
  roadDeck?: MeshArrays;
  /** 與 roadDeck 共用頂點，僅索引承載面，標線不進物理 */
  roadDeckCollision?: Uint32Array;
  /** 3D 高架道路水泥防撞護欄、箱梁底板與橋墩(物理碰撞體) */
  roadBarrier?: MeshArrays;
  /** 3D DTM 地表網格(僅在地形模式存在;同時作為視覺地表與 Rapier 物理碰撞體) */
  terrain?: MeshArrays;
  /** 高架捷運橋面與站體屋頂(Camera 3 高空俯視行經下方時可暫時隱藏防遮擋，BUG-016) */
  /** 只在夜間顯示的攤位（旱溪夜市） */
  nightOnly?: MeshArrays;
  mrtOverhead?: MeshArrays;
}

export interface World {
  json: WorldJson;
  roads: RoadWay[];
  chunkSize: number;
  chunks: Map<string, ChunkSrc>;
  /** 骨架中本身空白的格子。只保留它引用的骨架路段，等建物磚抵達時還原臨街條件。 */
  frontageAtEmpty?: Map<string, RoadPiece[]>;
  /** 分區按需載入目錄(從 index.json 載入時啟用;單檔 world.json 模式為 undefined) */
  tiles?: WorldTileCatalog;
  /** 3D 地形高程取樣器(從 elevation.json 載入時啟用;未提供時為平面模式 y = 0) */
  elevation?: ElevationSampler;
}

export const chunkKey = (cx: number, cz: number) => `${cx},${cz}`;

const toPts = (q: number[]): Pt[] => {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < q.length; i += 2) out.push([q[i] / QUANT, q[i + 1] / QUANT]);
  return out;
};

function bbox(pts: Pt[]): Rect {
  let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
  for (const [x, z] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return { minX, minZ, maxX, maxZ };
}

/** 載入時把所有物件分到格子:建築依外環中心,道路、水道、面依格子裁切 */
export function decodeWorld(json: WorldJson, elevation?: ElevationSampler): World {
  const size = json.meta.chunkSize;
  const chunks = new Map<string, ChunkSrc>();
  const get = (cx: number, cz: number) => {
    const key = chunkKey(cx, cz);
    let c = chunks.get(key);
    if (!c) {
      const rect = { minX: cx * size, minZ: cz * size, maxX: (cx + 1) * size, maxZ: (cz + 1) * size };
      c = { key, cx, cz, rect, roads: [], waterways: [], areas: [], buildings: [], street: { junctions: [], strips: [], crosswalks: [], medians: [] }, landmarks: [], furniture: { trees: [], treeKinds: [], lights: [], signals: [], scooters: [], signs: [], busStops: [] } };
      c.junctionSymbols = isJunctionSymbolMap(json.meta);
      if (json.walks) c.walks = [];
      chunks.set(key, c);
    }
    return c;
  };
  /** 依包圍盒找出重疊的格子 */
  const each = (pts: Pt[], pad: number, fn: (c: ChunkSrc) => void) => {
    const b = bbox(pts);
    for (let cx = Math.floor((b.minX - pad) / size); cx <= Math.floor((b.maxX + pad) / size); cx++)
      for (let cz = Math.floor((b.minZ - pad) / size); cz <= Math.floor((b.maxZ + pad) / size); cz++) fn(get(cx, cz));
  };

  const dr = json.meta.detailRect;
  const detailRect: Rect | null = dr ? { minX: dr[0], minZ: dr[1], maxX: dr[2], maxZ: dr[3] } : null;
  const at = (p: Pt) => get(Math.floor(p[0] / size), Math.floor(p[1] / size));
  for (const v of json.verges ?? []) {
    const pts = toPts(v.ring);
    each(pts, 0, c => {
      const ring = clipPolygon(pts, c.rect);
      if (ring.length >= 3) (c.verges ??= []).push({green:v.green, ring});
    });
  }
  for (const patch of spacesFor(json.meta)) {
    each(patch[2][0], 0, c => (c.openSpaces ??= []).push(patch));
  }
  const greenway = greenwayFor(json.meta);
  for (const patch of greenway.patches) each(patch[1][0], 0, c => (c.greenway ??= { patches: [], benches: greenway.benches }).patches.push(patch));
  for (const patch of coverFor(json.meta)) {
    // 格界剛好等於圖框時，不在框外新建沒有面積的地形格。
    each(patch[2][0], -1e-7, c => (c.land ??= []).push(patch));
  }
  const activeRoads = playableRoads(json.roads);
  const roads = activeRoads.map(roadWayOf);
  conditionRamps(roads);
  ensureBridgeClearance(roads);
  const approaches: { way: RoadWay; c: ChunkSrc; road: ElevatedRoadPiece }[] = [];
  const bridges = new Map<RoadWay, ElevatedRoadPiece & { name: string }>();
  for (const way of roads) {
    if (way.elev?.some((y) => y > 0.05)) {
      const pts: Pt[] = [];
      for (let i = 0; i + 1 < way.points.length; i += 2) pts.push([way.points[i], way.points[i + 1]]);
      bridges.set(way, { ...way, pts, elev: way.elev });
    }
  }
  // 在裁切前一次擬合，橋面、鄰格查詢、車流與定位皆讀取同一組高度。
  if (elevation) fitBridgeGrades([...bridges.values()], elevation);
  for (let roadIndex = 0; roadIndex < activeRoads.length; roadIndex++) {
    const r = activeRoads[roadIndex];
    const way = roads[roadIndex], sub = bridges.get(way);
    if (sub) {
      const { width: effWidth, lanes: effLanes } = way;
      each(sub.pts, 24, (c) => {
        for (const piece of clipPolyline3D(sub.pts, sub.elev, c.rect)) {
          if (elevation && piece.elev.some(e => e < ELEVATED_ROAD_CFG.minBarrierY) && piece.elev.some(e => e > 0.05))
            approaches.push({ way, c, road: { ...sub, ...piece } });
          c.roads.push({
            osmId: r.osmId,
            pts: piece.pts,
            elev: piece.elev,
            width: effWidth,
            sidewalk: 0,
            curbs: [],
            lanes: effLanes,
            oneway: r.oneway,
            highway: r.highway,
          });
        }
        const ctxRect = {
          minX: c.rect.minX - 24,
          minZ: c.rect.minZ - 24,
          maxX: c.rect.maxX + 24,
          maxZ: c.rect.maxZ + 24,
        };
        for (const ctxPiece of clipPolyline3D(sub.pts, sub.elev, ctxRect)) {
          (c.elevatedContext ??= []).push({
            osmId: r.osmId,
            pts: ctxPiece.pts,
            elev: ctxPiece.elev,
            width: effWidth,
            lanes: effLanes,
            oneway: r.oneway,
            highway: r.highway,
          });
        }
      });
      continue;
    }
    const pts = toPts(r.pts);
    each(pts, 0, (c) => {
      for (const piece of clipPolyline(pts, c.rect)) {
        const curbs = detailRect && r.sidewalk > 0 ? clipPolyline(piece, detailRect) : [];
        c.roads.push({ osmId: r.osmId, pts: piece, width: r.width, sidewalk: r.sidewalk, curbs, oneway: r.oneway, name: r.name, highway: r.highway, layer: r.layer, ...(r.div && { div: true }) });
      }
    });
  }
  for (const v of json.walks ?? []) {
    const pts = toPts(v);
    const b = bbox(pts), pad = WALK_MARGIN;
    for (let cx = Math.floor((b.minX - pad) / size); cx <= Math.floor((b.maxX + pad) / size); cx++)
      for (let cz = Math.floor((b.minZ - pad) / size); cz <= Math.floor((b.maxZ + pad) / size); cz++) {
        const rect = { minX: cx * size, minZ: cz * size, maxX: (cx + 1) * size, maxZ: (cz + 1) * size };
        if (!inBounds(rect, json.meta.bounds)) continue;
        // 外擴部分只補給已有的格子,真的碰到的才新建
        const own = b.maxX >= rect.minX && b.minX <= rect.maxX && b.maxZ >= rect.minZ && b.minZ <= rect.maxZ;
        const c = own ? get(cx, cz) : chunks.get(chunkKey(cx, cz));
        if (c) addWalkRing(c, pts);
      }
  }
  for (const [way, bridge] of bridges) {
    way.bridge = bridgeStations(bridge, (p) => at(p).elevatedContext ?? []);
  }
  if (elevation) for (const { way, c, road } of approaches)
    indexApproach(way, road, c.elevatedContext ?? [road], elevation, terrainSurface(c.rect, elevation));
  // 格線只切道路中心線，鄰格車道仍可能延伸到本格橋墩。僅保留鄰近格界的路段參照。
  for (const c of chunks.values()) {
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      if (!dx && !dz) continue;
      const other = chunks.get(chunkKey(c.cx + dx, c.cz + dz));
      if (!other) continue;
      for (const road of other.roads) {
        if (road.elev) continue;
        const b = bbox(road.pts), pad = road.width / 2 + 2;
        const margin = Math.max(c.rect.minX - b.maxX, b.minX - c.rect.maxX, c.rect.minZ - b.maxZ, b.minZ - c.rect.maxZ);
        if (c.elevatedContext && margin <= pad) (c.pierContext ??= []).push(road);
        if (margin <= pad + road.sidewalk + 24) (c.frontageContext ??= []).push(road);
      }
    }
  }
  if (json.street) assignStreet(json.street, at, each);
  for (const w of json.waterways) {
    const pts = toPts(w.pts);
    each(pts, 0, (c) => {
      for (const piece of clipPolyline(pts, c.rect)) c.waterways.push({ pts: piece, w: w.w });
    });
  }
  for (const a of json.areas) {
    const ring = toPts(a.ring);
    each(ring, 0, (c) => {
      const r = clipPolygon(ring, c.rect);
      if (r.length >= 3) c.areas.push({ ring: r, k: a.k });
    });
  }
  // 水面與綠地都在骨架檔裡,分區還沒載入也找得到
  if (json.walks) for (const c of chunks.values()) if (c.roads.length) {
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const o = (dx || dz) && chunks.get(chunkKey(c.cx + dx, c.cz + dz));
      if (o && (o.areas.length || o.waterways.length || o.verges?.length)) (c.softContext ??= []).push(o);
    }
  }
  for (const b of json.buildings) {
    const rings = b.rings.map(toPts);
    const [x, z] = centroid(rings[0]);
    get(Math.floor(x / size), Math.floor(z / size)).buildings.push({ id: b.id, h: b.h / 10, ...buildingUse(b, rings[0]), rings, ...(b.c && { sharp: sharpFlags(rings[0].length, b.c) }), ...(b.k && { col: placeWallRgb(b.k) }) });
  }
  for (const l of json.landmarks ?? []) {
    get(Math.floor(l.x / size), Math.floor(l.z / size)).landmarks.push({ id: l.id, name: l.name, model: l.model, x: l.x, z: l.z, h: l.h / 10, ...(l.sink && { sink: l.sink }), rings: l.rings.map(toPts) });
  }
  // 高架捷運:橋面小段依中點、墩柱與車站依位置分格
  if (json.viaduct) {
    const vd = (p: Pt) => (at(p).furniture.viaduct ??= { spans: [], piers: [], stations: [] });
    for (const l of json.viaduct.lines) for (const sp of viaductSpans(toPts(l))) vd([(sp[0][0] + sp[1][0]) / 2, (sp[0][1] + sp[1][1]) / 2]).spans.push(sp);
    const ps = json.viaduct.piers;
    const piers: ViaductSrc['piers'] = [];
    for (let i = 0; i + 2 < ps.length; i += 3) {
      const p: Pt = [ps[i] / QUANT, ps[i + 1] / QUANT];
      piers.push({ p, a: ps[i + 2] / 1000 });
    }
    for (let i = 0; i < piers.length; i++) {
      const roads: RoadPiece[] = [], spans: ViaductSrc['spans'] = [];
      each([piers[i].p], 50, (c) => {
        roads.push(...c.roads);
        if (c.furniture.viaduct) spans.push(...c.furniture.viaduct.spans);
      });
      const pier = fitViaductPier(piers[i], roads, spans, piers);
      piers[i] = pier;
      vd(pier.p).piers.push(pier);
    }
    for (const st of json.viaduct.stations) vd([st.x, st.z]).stations.push({ name: st.name, p: [st.x, st.z], a: st.a / 1000, bridges: (st.b ?? []).map((b) => [[b[0], b[1]], [b[2], b[3]]] as [Pt, Pt]) });
  }
  const fu = json.furniture;
  if (fu) {
    for (let i = 0; i + 2 < fu.trees.length; i += 3) {
      const p: Pt = [fu.trees[i] / QUANT, fu.trees[i + 1] / QUANT];
      const f = at(p).furniture;
      f.trees.push(p);
      f.treeKinds.push(fu.trees[i + 2]);
    }
    if (fu.trees.length) plantGreenway(json.meta, at);
    for (let i = 0; i + 5 < (fu.signs ?? []).length; i += 6) {
      const p: Pt = [fu.signs[i] / QUANT, fu.signs[i + 1] / QUANT];
      at(p).furniture.signs.push({ p, a: fu.signs[i + 2] / 1000, y0: fu.signs[i + 3] / 10, y1: fu.signs[i + 4] / 10, c: fu.signs[i + 5] });
    }
    for (let i = 0; i + 3 < (fu.busStops ?? []).length; i += 4) {
      const p: Pt = [fu.busStops[i] / QUANT, fu.busStops[i + 1] / QUANT];
      at(p).furniture.busStops.push({ p, a: fu.busStops[i + 2] / 1000, shelter: fu.busStops[i + 3] === 1 });
    }
    for (let i = 0; i + 2 < fu.lights.length; i += 3) {
      const p: Pt = [fu.lights[i] / QUANT, fu.lights[i + 1] / QUANT];
      at(p).furniture.lights.push({ p, a: fu.lights[i + 2] / 1000 });
    }
    for (let i = 0; i + 3 < fu.signals.length; i += 4) {
      const p: Pt = [fu.signals[i] / QUANT, fu.signals[i + 1] / QUANT];
      at(p).furniture.signals.push({ p, a: fu.signals[i + 2] / 1000, arm: fu.signals[i + 3] / 10 });
    }
    // 一排機車整排跟著第一台所在的格子
    for (let i = 0; i + 4 < (fu.scooters ?? []).length; i += 5) {
      const p: Pt = [fu.scooters[i] / QUANT, fu.scooters[i + 1] / QUANT];
      at(p).furniture.scooters.push({ p, a: fu.scooters[i + 2] / 1000, n: fu.scooters[i + 3], f: fu.scooters[i + 4] / 1000 });
    }
  }
  // 沒有任何內容的格子不保留。外圍建物形心可能落在圖框外的空格，須保留其鄰路。
  const frontageAtEmpty = new Map<string, RoadPiece[]>();
  for (const [k, c] of chunks)
    if (!c.land?.length && !c.openSpaces?.length && !c.verges?.length && !c.walks?.length && !c.roads.length && !c.waterways.length && !c.areas.length && !c.buildings.length && !c.landmarks.length && !c.street.strips.length && !c.street.crosswalks.length && !c.street.medians.length && !c.street.junctions.length && !c.furniture.trees.length && !c.furniture.lights.length && !c.furniture.signals.length && !c.furniture.scooters.length && !c.furniture.signs.length && !c.furniture.busStops.length && !c.furniture.viaduct) {
      if (c.frontageContext) frontageAtEmpty.set(k, c.frontageContext);
      chunks.delete(k);
    }
  bindFrontageTiles(chunks.values(), size);
  const world = { json, roads, chunkSize: size, chunks, elevation, frontageAtEmpty };
  if (json.buildings.length) registerArcadeWorld(world, FRONTAGE_TILE_SIZE);
  return world;
}

/** 街道細節分格:依包圍盒放進經過的每一格(標線平移 ≤ 半個路寬、分隔島半寬、枕木紋範圍都在 pad 內) */
function assignStreet(st: WorldStreet, at: (p: Pt) => ChunkSrc, each: (pts: Pt[], pad: number, fn: (c: ChunkSrc) => void) => void) {
  // 路口鋪面整塊跟著形心所在的格子
  for (const j of st.junctions ?? []) {
    const ring = toPts(j);
    at(centroid(ring)).street.junctions.push(ring);
  }
  for (const s of st.strips) {
    const item = { line: toPts(s.pts), m: s.m };
    const pad = Math.max(...s.m.map((k) => Math.abs(k.o))) / 100 + 1;
    each(item.line, pad, (c) => c.street.strips.push(item));
  }
  // 枕木紋整組跟著中心點所在的格子
  for (const cw of st.crosswalks) at([cw.p[0] / QUANT, cw.p[1] / QUANT]).street.crosswalks.push(cw);
  for (const md of st.medians) {
    const item = { line: toPts(md.pts), ws: md.ws };
    each(item.line, Math.max(...md.ws) / 20 + 1, (c) => c.street.medians.push(item));
  }
}

const midpoint = (q: Pt[]): Pt => {
  let x = 0, z = 0;
  for (const p of q) {
    x += p[0];
    z += p[1];
  }
  return [x / q.length, z / q.length];
};
const inChunk = (p: Pt, r: Rect) => p[0] >= r.minX && p[0] < r.maxX && p[1] >= r.minZ && p[1] < r.maxZ;

/**
 * 一格的街道細節幾何(decisions/0015)。虛線、分隔島在整條線上算好,再只留中點落在這格的部分,
 * 虛線的節奏與分隔島的轉角才不會在格子邊界斷開;實線直接裁切到格子。
 */
function streetGeometry(c: ChunkSrc) {
  const marks: { pts: Pt[]; w: number; c: 0 | 1 }[] = [];
  const quads: { q: Pt[]; k: QuadKind }[] = [];
  const paint = paintedLines(c.street.strips);
  for (const s of c.street.strips) {
    const stroke = paint(s);
    for (const m of s.m) {
      const runs = stroke(m);
      const w = m.w / 100;
      if (m.d) {
        for (const d of runs) if (inChunk(midpoint(d), c.rect)) marks.push({ pts: d, w, c: m.c });
      } else for (const run of runs) for (const piece of clipPolyline(run, c.rect)) marks.push({ pts: piece, w, c: m.c });
    }
  }
  for (const cw of c.street.crosswalks) {
    const p: Pt = [cw.p[0] / QUANT, cw.p[1] / QUANT];
    const v: Pt = [Math.cos(cw.v / 1000), Math.sin(cw.v / 1000)];
    const u: Pt = [Math.cos(cw.u / 1000), Math.sin(cw.u / 1000)];
    const span = (2 * cw.h) / 10;
    const n = Math.max(1, Math.floor((span + BAR_GAP) / (BAR_W + BAR_GAP)));
    const t0 = -((n * BAR_W + (n - 1) * BAR_GAP) / 2) + BAR_W / 2;
    for (let i = 0; i < n; i++) {
      const t = t0 + i * (BAR_W + BAR_GAP);
      const corner = (a: number, b: number): Pt => [p[0] + v[0] * (t + a) + u[0] * b, p[1] + v[1] * (t + a) + u[1] * b];
      const hw = BAR_W / 2, hl = BAR_LEN / 2;
      quads.push({ q: [corner(-hw, -hl), corner(hw, -hl), corner(hw, hl), corner(-hw, hl)], k: QuadKind.Bar });
    }
  }
  for (const md of c.street.medians) {
    const line = md.line;
    const nm = miterNormals(line);
    const side = (i: number, d: number): Pt => [line[i][0] + nm[i].n[0] * nm[i].k * d, line[i][1] + nm[i].n[1] * nm[i].k * d];
    for (let i = 0; i + 1 < line.length; i++) {
      const wa = md.ws[i] / 20, wb = md.ws[i + 1] / 20; // 半寬
      const q = [side(i, wa), side(i + 1, wb), side(i + 1, -wb), side(i, -wa)];
      if (!inChunk(midpoint(q), c.rect)) continue;
      quads.push({ q, k: QuadKind.MedianCurb });
      const ia = wa - MEDIAN_CURB, ib = wb - MEDIAN_CURB;
      if (ia > 0.1 && ib > 0.1) quads.push({ q: [side(i, ia), side(i + 1, ib), side(i + 1, -ib), side(i, -ia)], k: QuadKind.MedianTop });
    }
  }
  return { marks, quads };
}

/** world.json 的不做圓角頂點索引 → 每個頂點一個旗標 */
export function sharpFlags(n: number, idx: readonly number[]): boolean[] {
  const out = new Array<boolean>(n).fill(false);
  for (const i of idx) out[i] = true;
  return out;
}

/** 知名地點的外牆色:代表色往白色混 PLACE_WALL_TINT(整棟塗飽和色太重;樓頂招牌才用原色) */
export const PLACE_WALL_TINT = 0.55;
export function placeWallRgb(hex: string): Rgb {
  const c = hexToRgb(hex);
  return [0, 1, 2].map((i) => Math.round(c[i] + (255 - c[i]) * PLACE_WALL_TINT)) as Rgb;
}

/** 建築外牆色:依 OSM id 從該細分類的色系中挑一色 */
export function buildingRgb(id: number, kind: BuildingKind): Rgb {
  const set = PALETTE.buildingKinds[kind].walls;
  return hexToRgb(set[hash32(id * 7 + 3) % set.length]);
}

export function buildingRoofRgb(kind: BuildingKind): Rgb {
  return hexToRgb(PALETTE.buildingKinds[kind].roof);
}

/** 建築代碼(畫窗格用):細分類、店面、由 id 決定的亂數種子(1–255;0 保留給 PLAIN_CODE / GLOW_CODE 不畫窗)。廟宇一樓一律畫柱廊 */
export function buildingCode(id: number, kind: BuildingKind, shop: boolean): number {
  return packBuildingCode(kind, shop || kind === KIND.Temple, (hash32(id * 13 + 5) % 255) + 1);
}

/** 當碰撞體的網格:建築、地標量體、以及 3D 高架道路水泥護欄與橋墩。屋頂附加物不算(車子到不了屋頂,三角形不用進物理) */
export function colliderMeshes(m: ChunkMeshes): MeshArrays[] {
  return [m.buildings, ...m.landmarkSolids, ...(m.roadBarrier?.index.length ? [m.roadBarrier] : [])];
}

/** 為跨越河川水體的平面橋樑（精武大橋、浪漫粉紅情人橋等）補齊兩側實體防墜護欄與地標粉紅斜張塔（BUG-013） */
function addRiverBridgeRailings(
  mb: MeshBuilder,
  groundRoads: readonly RoadPiece[],
  waterways: readonly { pts: Pt[]; w: number }[],
  areas: readonly { ring: Pt[]; k: 0 | 1 | 2 }[],
) {
  const waterPolys = areas.filter((a) => a.k === 2);
  const concreteRgb = hexToRgb('#D8DCE0');
  const railRgb = hexToRgb('#5A6772');
  const pinkRgb = hexToRgb('#F472B6');
  const pinkLightRgb = hexToRgb('#FBCFE8');

  const isOverWater = (mx: number, mz: number): boolean => {
    for (const w of waterways) {
      const lim = w.w * 0.5 + 3.5;
      for (let i = 0; i + 1 < w.pts.length; i++) {
        const a = w.pts[i], b = w.pts[i + 1];
        const dx = b[0] - a[0], dz = b[1] - a[1];
        const l2 = dx * dx + dz * dz;
        if (l2 < 1e-4) continue;
        const t = Math.max(0, Math.min(1, ((mx - a[0]) * dx + (mz - a[1]) * dz) / l2));
        if (Math.hypot(mx - (a[0] + dx * t), mz - (a[1] + dz * t)) < lim) return true;
      }
    }
    return waterPolys.some((a) => pointInPolygon([mx, mz], a.ring));
  };

  for (const r of groundRoads) {
    if (r.pts.length < 2) continue;
    // 僅針對跨河命名橋樑（如精武大橋、大坑粉紅情人橋）建立實體橋欄，避免市區道路跨越暗溝／小水溝時在十字路口長出擋牆（BUG-013 / BUG-017）
    const isNamedBridge = !!r.name && r.name.includes('橋') && !r.name.includes('陸橋');
    if (!isNamedBridge) continue;
    const isPinkBridge = !!r.name && r.name.includes('情人橋');
    const halfW = r.width * 0.5 + 0.25;
    let placedPinkArch = false;
    for (let i = 0; i + 1 < r.pts.length; i++) {
      const a = r.pts[i], b = r.pts[i + 1];
      const dx = b[0] - a[0], dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 1.0) continue;
      const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
      // 護欄沿整條具名橋跨延續，格內的水域只決定塔柱位置，不能在格界切斷護欄。
      const dir: Pt = [dx / len, dz / len];
      const sn: Pt = [dz / len, -dx / len];
      const sides: readonly (1 | -1)[] = r.oneway ? [-1] : [1, -1];
      for (const side of sides) {
        const rx = mx + sn[0] * halfW * side;
        const rz = mz + sn[1] * halfW * side;
        addBox(mb, [rx, rz], dir, len * 0.5, 0.22, 0.0, 0.72, concreteRgb);
        addBox(mb, [rx, rz], dir, len * 0.5, 0.14, 0.72, 1.02, isPinkBridge ? pinkRgb : railRgb);
      }
      if (isPinkBridge && !placedPinkArch && isOverWater(mx, mz)) {
        placedPinkArch = true;
        const archOff = halfW + 0.35;
        const pL: Pt = [mx + sn[0] * archOff, mz + sn[1] * archOff];
        const pR: Pt = [mx - sn[0] * archOff, mz - sn[1] * archOff];
        addBox(mb, pL, dir, 0.45, 0.45, 0.0, 14.0, pinkRgb);
        addBox(mb, pR, dir, 0.45, 0.45, 0.0, 14.0, pinkRgb);
        addBox(mb, [mx, mz], dir, 0.42, archOff + 0.45, 12.6, 14.2, pinkRgb);
        addBox(mb, [mx, mz], dir, 0.25, archOff + 0.25, 11.2, 11.7, pinkLightRgb);
      }
    }
  }
}

/** 文華路攤車與機車（0060）。不受全市機車開關（0025）影響，開啟時避開原有機車排。 */
const stallCache = new WeakMap<ChunkSrc, { key: string; stalls: MarketStalls }>();
export function stallsOf(c: ChunkSrc): MarketStalls {
  if (!c.rect) return { carts: [], scooters: [] }; // 只有傢俱的精簡分塊（測試、樣板）
  const parked = furnitureShow.scooters
    ? c.furniture.scooters.flatMap((s) => Array.from({ length: s.n }, (_, i): Pt =>
      [s.p[0] + Math.cos(s.a) * i * SCOOTER_SLOT, s.p[1] + Math.sin(s.a) * i * SCOOTER_SLOT])) : [];
  // 畫面與碰撞在不同幀各取一次。鄰格資料到齊或開關改變時才重算。
  const cells = frontageTiles.get(c)?.cells ?? [c];
  const key = `${cells.length},${c.buildings.length},${parked.length}`;
  const hit = stallCache.get(c);
  if (hit?.key === key) return hit.stalls;
  const street = marketStalls(c, cells, parked);
  const stalls = hasNightMarket(c) ? { ...street, carts: [...street.carts, ...NIGHT_STALLS] } : street;
  stallCache.set(c, { key, stalls });
  return stalls;
}

/** 街道傢俱的碰撞形狀(世界座標):樹幹、路燈、號誌桿各一個圓柱,一排機車一個長方體;物理端用 addStaticFurniture 加入 */
export function furnitureCollision(c: ChunkSrc, elevation?: ElevationSampler): FurnitureCollision {
  const f = c.furniture;
  const trees = furnitureShow.trees ? f.trees : [];
  const stalls = stallsOf(c);
  const scooters = [...(furnitureShow.scooters ? f.scooters : []), ...stalls.scooters];
  const lights = f.lights;
  // 實體桿件與路面共用三角面採樣。選用 Tripo 時燈和樹仍依渲染端實例的原始 DTM 高度。
  const support = elevation && (lights.length || f.signals.length) ? terrainSurface(c.rect, elevation) : elevation;
  const lightBase = propsMode() === 'tripo' ? elevation : support;
  const yOpt = (x: number, z: number, ground = elevation) => (ground ? { y: ground.sampleY(x, z) } : {});
  return {
    posts: [
      ...trees.map((p) => ({ x: p[0], z: p[1], ...yOpt(p[0], p[1]), r: TREE_HIT_R })),
      ...lights.map((l) => ({ x: l.p[0], z: l.p[1], ...yOpt(l.p[0], l.p[1], lightBase), r: LIGHT_HIT_R })),
      ...f.signals.map((s) => ({ x: s.p[0], z: s.p[1], ...yOpt(s.p[0], s.p[1], support), r: SIGNAL_HIT_R })),
      ...(c.rect && hasNightMarket(c) ? MARKET_POSTS : []).map((p) => ({ x: p[0], z: p[1], ...yOpt(p[0], p[1]), r: SIGNAL_HIT_R })),
      ...f.busStops.filter((b) => !b.shelter).map((b) => ({ x: b.p[0], z: b.p[1], ...yOpt(b.p[0], b.p[1]), r: BUS_POLE_HIT_R })),
    ],
    postH: POST_HIT_H,
    boxes: [
      ...scooters.map((s) => {
        const k = ((s.n - 1) * SCOOTER_SLOT) / 2;
        const x = s.p[0] + Math.cos(s.a) * k;
        const z = s.p[1] + Math.sin(s.a) * k;
        return { x, z, ...yOpt(x, z), a: s.a, hx: (s.n * SCOOTER_SLOT) / 2, hz: SCOOTER_LEN / 2, h: SCOOTER_H };
      }),
      ...stalls.carts.map(({ p, n }) => ({ x: p[0], z: p[1], ...yOpt(p[0], p[1]), a: Math.atan2(-n[0], n[1]), hx: CART_LEN / 2, hz: CART_DEPTH / 2, h: CART_H })),
      // 候車亭:長邊沿道路(朝向車道 a 轉 90°)
      ...f.busStops.filter((b) => b.shelter).map((b) => ({ x: b.p[0], z: b.p[1], ...yOpt(b.p[0], b.p[1]), a: b.a + Math.PI / 2, hx: BUS_SHELTER_L / 2, hz: BUS_SHELTER_D / 2, h: BUS_SHELTER_H })),
      ...(f.viaduct ? viaductCollision(f.viaduct).map((b) => ({ ...b, ...yOpt(b.x, b.z) })) : []),
    ],
  };
}

type Building = ChunkSrc['buildings'][number];

/** 以來源格的整批建物為生命週期。只保存同一張完整圖磚內的端點關係，不依照鏡頭載入順序。 */
export const FRONTAGE_TILE_SIZE = 1000;
interface FrontageTile {
  cells: ChunkSrc[];
  corners?: Map<string, Set<ChunkSrc>>;
}
const frontageTiles = new WeakMap<ChunkSrc, FrontageTile>();

export function bindFrontageTiles(cells: Iterable<ChunkSrc>, size: number, tileSize = FRONTAGE_TILE_SIZE) {
  const span = Math.max(1, Math.round(tileSize / size));
  const groups = new Map<string, FrontageTile>();
  for (const c of cells) {
    frontageTiles.delete(c);
    if (!c.buildings.length) continue;
    const key = chunkKey(Math.floor(c.cx / span), Math.floor(c.cz / span));
    let tile = groups.get(key);
    if (!tile) groups.set(key, tile = { cells: [] });
    tile.cells.push(c);
    frontageTiles.set(c, tile);
  }
}

export function forgetFrontageTile(c: ChunkSrc) {
  frontageTiles.delete(c);
}

function connectTileShops(c: ChunkSrc, buildings: readonly Building[], streets: FrontageIndex, elevation?: ElevationSampler) {
  const tile = frontageTiles.get(c);
  if (!tile || tile.cells.length < 2 || !streets.shopfronts.length) return;
  // 首次查詢才建立候選端點。能開通的轉角必須保留直壁，圓角弧線不會參與配對。
  if (!tile.corners) {
    const corners = tile.corners = new Map<string, Set<ChunkSrc>>();
    const first = new Map<string, ChunkSrc>();
    for (const cell of tile.cells) for (const bd of cell.buildings) {
      if (!bd.s || bd.rings.length !== 1) continue;
      for (const [x, z] of bd.rings[0]) {
        const k = x + ',' + z;
        const other = first.get(k);
        if (!other) first.set(k, cell);
        else if (other !== cell) {
          let owners = corners.get(k);
          if (!owners) corners.set(k, owners = new Set([other]));
          owners.add(cell);
        }
      }
    }
  }
  const others = new Set<ChunkSrc>();
  for (const f of streets.shopfronts) for (const p of [f.a, f.b]) {
    const owners = tile.corners.get(p[0] + ',' + p[1]);
    if (owners) for (const cell of owners) if (cell !== c) others.add(cell);
  }
  if (!others.size) return;
  const neighbors: FrontageIndex[] = [];
  for (const other of others) {
    // 只重播可能共端的對方，沿用自己的道路、48 筆上限、建物順序和高程。省略第四參數防止遞迴。
    const roads = other.roads.filter(r => !r.elev?.some(y => y > 0.05));
    const index = new FrontageIndex(roads.concat(other.frontageContext ?? []), other.buildings);
    planBuildings(other.buildings, index, elevation);
    neighbors.push(index);
  }
  streets.connectNeighbors(neighbors, tile.cells.flatMap(cell => cell === c ? buildings : cell.buildings));
}

const industrialIds = new Set(industrialWays);

function buildingPlan(bd: Building, street?: FrontageSource) {
  // Keep authored landmark colors and retail frontage. Only the visual code changes.
  const industrial = !bd.s && !bd.col && industrialIds.has(bd.id);
  const base = bd.col ?? buildingRgb(bd.id, bd.t);
  const local = industrial
    ? { style: DISTRICT.industrial, color: [173, 184, 189] as Rgb }
    : !bd.col && bd.rings[0]?.length ? districtFacade(centroid(bd.rings[0]), bd.t, bd.h, bd.id, base, !!bd.s, bd.old) : undefined;
  const code = buildingCode(bd.id, bd.t, bd.s) + (local?.style ?? 0) * CODE_DISTRICT;
  const walls = prepareWalls(bd.rings[0], bd.rings.slice(1), bd.sharp, bd.h, code, street);
  return { code, color: local?.color ?? base, walls, passages: undefined as Passage[] | undefined };
}

/** 先確定同一批的開口、高程與預算，才有足夠資訊配對共有壁。順序按建物紀錄，不以可能重複的 id 查找。 */
export function planBuildings(buildings: readonly Building[], streets: FrontageIndex, elevation?: ElevationSampler,
  cell?: ChunkSrc, canJoin?: false | ((key: string) => boolean)) {
  const plans = buildings.map(bd => {
    const terrain = elevation && buildingElevationRange(bd.rings[0], elevation, centroid(bd.rings[0]));
    // 坡地基座高差大時不挖水平門廊，避免低側懸高與高側入口被埋住。
    const street = (!terrain || terrain.maxY - terrain.minY <= 0.65) && (bd.s || bd.t === KIND.House)
      ? { index: streets, owner: bd, id: bd.id, baseY: terrain?.maxY ?? 0 } : undefined;
    return { bd, terrain, plan: buildingPlan(bd, street) };
  });
  streets.connectShops();
  if (cell) connectTileShops(cell, buildings, streets, elevation);
  if (cell && canJoin !== false && streets.shopfronts.length) {
    connectArcadeLinks(cell, buildings, streets, other => {
      const roads = other.roads.filter(r => !r.elev?.some(y => y > 0.05));
      const index = new FrontageIndex(roads.concat(other.frontageContext ?? []), other.buildings);
      // 保留另一側同格、同磚的既有配對，不遞迴探索下一張圖磚。
      planBuildings(other.buildings, index, elevation, other, false);
      return index;
    }, furnitureCollision, canJoin);
  }
  // 鐵架、招牌同時依雙方實際規劃定位，跨格時以同磚內另一格自己的門面預算重播。省略 cell 防止遞迴。
  const rules = cell && passagesAt.get(cell.key);
  if (cell && rules) {
    for (const rule of rules) {
      let blocks = plans, shops = streets.shopfronts;
      if (rule.cell !== rule.shopCell) {
        const key = cell.key === rule.cell ? rule.shopCell : rule.cell;
        const other = frontageTiles.get(cell)?.cells.find(c => c.key === key);
        if (!other) continue;
        const roads = other.roads.filter(r => !r.elev?.some(y => y > 0.05));
        const index = new FrontageIndex(roads.concat(other.frontageContext ?? []), other.buildings);
        const replay = planBuildings(other.buildings, index, elevation);
        if (key === rule.cell) blocks = replay;
        else shops = index.shopfronts;
      }
      const candidates = blocks.filter(p => p.bd.id === rule.id);
      if (candidates.length !== 1) continue;
      const { bd, terrain, plan } = candidates[0];
      if (rule.stepped && !terrain) continue;
      if (terrain && terrain.maxY - terrain.minY > (rule.stepped ? 1.25 : 0.8)) continue;
      const base = terrain?.maxY ?? 0;
      const cuts = matchPassages(rule, bd, plan.walls.rings[0], base, shops);
      if (!cuts) continue;
      if (rule.cell === cell.key) plan.passages = plan.passages ? [...plan.passages, ...cuts] : cuts;
      if (rule.shopCell === cell.key) for (const cut of cuts) {
        if (!cut.portal) (cut.shop.passageHeaders ??= {})[cut.bay] = passageHeader(cut, base, cell.furniture.signals);
      }
    }
  }
  if (cell?.key === '4,6') alignDuplicateShopDoors(plans);
  return plans;
}

const NO_PARAPET = new Set<number>([DISTRICT.dorm, DISTRICT.brick, DISTRICT.plaster]);
/** 擠出一棟建築，可單棟生成或沿用整格規劃。 */
export function extrudeBuilding(mb: MeshBuilder, bd: Building, source?: FrontageSource | ReturnType<typeof buildingPlan>) {
  const plan = source && 'walls' in source ? source : buildingPlan(bd, source);
  mb.code = plan.code;
  return extrudePrepared(mb, plan.walls, bd.h, plan.color, buildingRoofRgb(bd.t),
    // 廟宇、老宿舍與磚造老屋不做女兒牆。
    bd.t !== KIND.Temple && !NO_PARAPET.has(Math.floor(plan.code / CODE_DISTRICT)), plan.passages);
}

/** 某點是不是水面或綠地。areas 的球場(k = 1)也算綠地 */
function softGround(sources: readonly SoftSource[]): (p: Pt) => Soft {
  const items: { b: Rect; kind: Soft; hit: (p: Pt) => boolean }[] = [];
  const ring = (r: Pt[], kind: Soft) => items.push({ b: bbox(r), kind, hit: p => pointInPolygon(p, r) });
  for (const c of sources) {
    for (const w of c.waterways) {
      const b = bbox(w.pts), h = w.w / 2;
      items.push({
        b: { minX: b.minX - h, minZ: b.minZ - h, maxX: b.maxX + h, maxZ: b.maxZ + h }, kind: 'water',
        hit: p => w.pts.some((e, i) => {
          if (!i) return false;
          const a = w.pts[i - 1], dx = e[0] - a[0], dz = e[1] - a[1];
          const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
          return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t) < h;
        }),
      });
    }
    for (const a of c.areas) ring(a.ring, a.k === 2 ? 'water' : 'green');
    for (const v of c.verges ?? []) if (v.green) ring(v.ring, 'green');
  }
  // 水面畫在綠地上,先判斷
  items.sort((a, b) => +(b.kind === 'water') - +(a.kind === 'water'));
  return p => items.find(({ b, hit }) => p[0] >= b.minX && p[0] <= b.maxX && p[1] >= b.minZ && p[1] <= b.maxZ && hit(p))?.kind;
}

/** 生成一個格子的網格(提供 elevation 時啟用 3D DTM 地形起伏與全面貼地) */
export function buildChunk(
  c: ChunkSrc,
  withFurniture = true,
  elevation?: ElevationSampler,
  sunkHoles: readonly Pt[][] = [],
  worldBounds?: readonly [number, number, number, number],
  canJoin?: (key: string) => boolean,
): ChunkMeshes {
  const road = hexToRgb(PALETTE.road);
  const sidewalk = hexToRgb(PALETTE.sidewalk);
  const water = hexToRgb(PALETTE.water);
  const areaRgb: Rgb[] = [hexToRgb(PALETTE.park), hexToRgb(PALETTE.pitch), water];
  const curb = hexToRgb(PALETTE.curb);
  const white = hexToRgb(PALETTE.markWhite);
  const yellow = hexToRgb(PALETTE.markYellow);

  const groundRoads: RoadPiece[] = [];
  const elevatedRoads: ElevatedRoadPiece[] = [];
  for (const r of c.roads) {
    if (r.elev && r.elev.some((y) => y > 0.05)) {
      elevatedRoads.push({
        osmId: r.osmId,
        pts: r.pts,
        elev: r.elev,
        width: r.width,
        lanes: r.lanes,
        oneway: r.oneway,
        highway: r.highway,
      });
    } else {
      groundRoads.push(r);
    }
  }

  const lineForGround = (pts: Pt[]) => (elevation ? subdivideLine2D(pts, 12) : pts);
  const lineForMark = (pts: Pt[]) => (elevation ? subdivideLine2D(pts, 8) : pts);
  const maxCross = elevation ? 10 : 0;
  const maxPolyEdge = elevation ? 16 : 0;

  // 1. 地面底層(renderOrder = 1, depthWrite = false):嚴格依 綠地/球場 → 水面/水道 → 人行道 → 路緣石 繪製（確保公園內湖泊如日月湖永遠浮於草坪上方）
  const streets = c.buildings.length ? new FrontageIndex(groundRoads.concat(c.frontageContext ?? []), c.buildings) : undefined;
  const plans = streets ? planBuildings(c.buildings, streets, elevation, c, canJoin) : [];
  const gBase = new MeshBuilder();
  const surface = elevation && terrainSurface(c.rect, elevation);
  // 只在有來源的格子建一個背景批次。分開繪製，防止跨格的路緣或河岸被鄰格底色蓋住。
  const land = c.land?.length ? buildLand(c.land, c.rect, surface) : undefined;
  // 先鋪入口，公園、水面、步道與道路維持原有繪製優先序。
  if (streets) addForecourts(gBase, streets.forecourts, c.rect, Y_AREA);
  for (const a of c.areas) if (a.k !== 2) gBase.flatPolygon(a.ring, Y_AREA, areaRgb[a.k], [], maxPolyEdge);
  // 精確裁至地形三角形，公園內步道畫在草坪上，水面與人行道仍優先。
  const patchStart = gBase.pos.length;
  for (const [, kind, rings] of c.openSpaces ?? []) {
    addGroundPatch(gBase, c.rect, rings, SPACE_COLORS[kind], surface, SPACE_LAYER);
  }
  for (const [kind, rings, over] of c.greenway?.patches ?? []) if (!over) addGroundPatch(gBase, c.rect, rings, GREENWAY_COLORS[kind], surface, SPACE_LAYER);
  const patchEnd = gBase.pos.length;
  // Draw banks before all water so tributaries do not paint over the main channel.
  for (const w of c.waterways) {
    if (w.w < 5) continue;
    const shoulder = Math.min(1.4, w.w * 0.08);
    addRibbon(gBase, lineForGround(w.pts), w.w + 2 * shoulder, Y_WATER - 0.002, BANK_RGB, true, maxCross);
  }
  for (const a of c.areas) if (a.k === 2) gBase.flatPolygon(a.ring, Y_WATER, areaRgb[2], [], maxPolyEdge);
  for (const w of c.waterways) addRibbon(gBase, lineForGround(w.pts), w.w, Y_WATER, water, true, maxCross);
  for (const v of c.verges ?? []) gBase.flatPolygon(v.ring, Y_SIDEWALK, v.green ? hexToRgb(PALETTE.park) : sidewalk, [], maxPolyEdge);
  // 單行分隔幹道（左側緊鄰另一條平行平面車道或中央分隔島，如環中東路、太原路）只在外側（右側）畫人行道，避免灰色人行道溢出覆蓋中央分隔帶與相鄰車道
  const hasLeftParallelGround = (r: RoadPiece): boolean => {
    if (!r.oneway || r.pts.length < 2) return false;
    const midIdx = Math.floor((r.pts.length - 1) / 2);
    const a = r.pts[midIdx], b = r.pts[midIdx + 1];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const l = Math.hypot(dx, dz);
    if (l < 1e-3) return false;
    const ux = dx / l, uz = dz / l;
    const lx = dz / l, lz = -dx / l; // 左側單位法向量
    const mx = (a[0] + b[0]) * 0.5, mz = (a[1] + b[1]) * 0.5;
    for (const o of groundRoads) {
      if (o === r || (r.osmId && o.osmId === r.osmId) || !o.oneway || o.pts.length < 2) continue;
      for (let j = 0; j + 1 < o.pts.length; j++) {
        const oa = o.pts[j], ob = o.pts[j + 1];
        const odx = ob[0] - oa[0], odz = ob[1] - oa[1];
        const ol2 = odx * odx + odz * odz;
        if (ol2 < 1e-4) continue;
        const ol = Math.sqrt(ol2);
        if (Math.abs((ux * odx + uz * odz) / ol) < 0.85) continue;
        const t = Math.max(0, Math.min(1, ((mx - oa[0]) * odx + (mz - oa[1]) * odz) / ol2));
        const qx = oa[0] + odx * t, qz = oa[1] + odz * t;
        const lat = (qx - mx) * lx + (qz - mz) * lz;
        if (lat > 1.5 && lat <= (r.width + o.width) * 0.5 + r.sidewalk + 6) return true;
      }
    }
    return false;
  };
  // 無步道的共用窄巷接至有步道的住宅段時，寬段的步道應在接點收尾。
  // 圓形端蓋原本會向窄巷延伸整個街半寬。只處理近直線銜接，保留真正轉角與柏油端蓋。
  const alleys = groundRoads.filter(r => r.highway === 'residential' && !r.oneway && r.width < 5 && !r.sidewalk);
  const meetsAlley = (p: Pt, q: Pt) => alleys.some(r => {
    const end = r.pts.length - 1;
    const i = r.pts[0][0] === p[0] && r.pts[0][1] === p[1] ? 0 : end;
    if (r.pts[i][0] !== p[0] || r.pts[i][1] !== p[1]) return false;
    const v = r.pts[i ? end-1 : 1], dx = v[0]-p[0], dz = v[1]-p[1], ux = p[0]-q[0], uz = p[1]-q[1];
    return dx*ux + dz*uz > 0.95 * Math.hypot(dx,dz) * Math.hypot(ux,uz);
  });
  // 快慢分隔帶最後畫,不被旁邊慢車道的路肩蓋掉
  const soft = c.walks && softGround([c, ...(c.softContext ?? [])]);
  for (const r of c.walks ? [...groundRoads].sort((a, b) => +!!a.div - +!!b.div) : groundRoads) {
    if (r.sidewalk <= 0) continue;
    // 沒有實際人行道的路側帶是柏油路肩。先畫路肩,實際人行道與路緣再蓋上去。
    const line = lineForGround(r.pts), noLeft = hasLeftParallelGround(r);
    const caps = !noLeft && alleys.length && r.highway === 'residential' && !r.oneway
      ? [!meetsAlley(line[0], line[1]), !meetsAlley(line.at(-1)!, line.at(-2)!)] as const : true;
    if (c.walks && !r.div) {
      addShoulder(gBase, line, r.width, r.sidewalk, Y_SIDEWALK, road, c.walks, !noLeft, caps, soft);
    } else if (noLeft) {
      // 只畫右側人行道：把中心線往右偏 r.sidewalk / 2，總寬 r.width + r.sidewalk
      const nm = miterNormals(line);
      const shifted: Pt[] = line.map((p, i) => [p[0] - nm[i].n[0] * nm[i].k * (r.sidewalk * 0.5), p[1] - nm[i].n[1] * nm[i].k * (r.sidewalk * 0.5)]);
      addRibbon(gBase, shifted, r.width + r.sidewalk, Y_SIDEWALK, sidewalk, true, maxCross);
    } else {
      addRibbon(gBase, line, r.width + 2 * r.sidewalk, Y_SIDEWALK, sidewalk, caps, maxCross);
    }
  }
  for (const ring of c.walks ?? []) addWalk(gBase, ring, c.walks!, walkRect(c.rect), Y_SIDEWALK, Y_CURB, sidewalk, curb, maxPolyEdge);
  // 和人行道重疊的自行車道與廣場步道，同樣貼合地形三角面。
  const overStart = gBase.pos.length;
  for (const [kind, rings, over] of c.greenway?.patches ?? []) if (over) addGroundPatch(gBase, c.rect, rings, GREENWAY_COLORS[kind], surface, SPACE_LAYER);
  const overEnd = gBase.pos.length;
  if (streets) addEntryGuides(gBase, c, streets.shopfronts, Y_SIDEWALK);
  // 路緣石:路面外側一圈淺色帶(只是顏色,沒有高度差;車子照樣能開上人行道)
  // 有實際人行道的地圖,路緣石沿人行道外框畫(addWalk)。
  for (const r of groundRoads) if (!c.walks || r.div) for (const k of r.curbs) addRibbon(gBase, lineForGround(k), r.width + 2 * CURB_W, Y_CURB, curb, true, maxCross);

  // 2. 柏油路面與路口(renderOrder = 2, depthWrite = false):永遠蓋在底層綠地與人行道上方
  const gRoad = new MeshBuilder();
  for (const r of groundRoads) {
    addRibbon(gRoad, lineForGround(r.pts), r.width, Y_ROAD, road, !c.walks, maxCross);
    if (c.walks) for (const p of [r.pts[0], r.pts.at(-1)!]) if (!addRoadCap(gRoad, p, r.width / 2, Y_ROAD, road, c.walks)) addDisc(gRoad, p, r.width / 2, Y_ROAD, road, 14, maxCross);
  }
  for (const j of c.street.junctions) gRoad.flatPolygon(j, Y_ROAD, road, [], maxPolyEdge);
  // 只有配對單行道會獨立輸出一組黃實線。此處兩側共用中線，路緣不應露出。
  // 補面隨中軸裁切，兩端不加圓蓋，避免侵入分隔島、側道或河道。
  for (const s of c.street.strips) {
    if (s.m.length !== 2 || !s.m.every((m) => m.c === 1 && !m.d)) continue;
    for (const line of clipPolyline(s.line, c.rect)) {
      addRibbon(gRoad, lineForGround(line), MEDIAN_MIN + 2 * PAVE_OVERLAP, Y_ROAD, road, false);
    }
  }

  // 先建立橋體，讓地面島頭檢查匝道下緣與實際橋墩。繪圖及碰撞仍沿用原有批次。
  const deckMb = new MeshBuilder({ wall: true });
  const barrierMb = new MeshBuilder({ wall: true });
  // 高架接縫和建築附加物共用純顯示批次，不加入車輪或車身碰撞。
  const props = new MeshBuilder({ wall: true });
  props.code = PLAIN_CODE;
  let roadDeckCollision: Uint32Array | undefined;
  if (elevatedRoads.length) {
    const lowerRoads = c.pierContext ? groundRoads.concat(c.pierContext) : groundRoads;
    roadDeckCollision = addElevatedRoads(deckMb, barrierMb, elevatedRoads, c.elevatedContext ?? elevatedRoads, lowerRoads, undefined, worldBounds, elevation, surface, props);
  }

  // 3. 分隔島、斑馬線與車道標線(renderOrder = 3, depthWrite = false):永遠清晰浮在路面上方
  if (surface && gRoad.idx.length) drapePavement(gRoad, surface, Y_ROAD);
  const roadSurfaceArr = gRoad.toArrays();
  const gMarks = new MeshBuilder();
  // 路口符號直接取已細分的柏油三角面高程。其餘批次再一次貼合地形。
  if (c.junctionSymbols && c.street.strips.length) addJunctionSymbols(gMarks, c.rect, roadSurfaceArr, surface, Y_MARK);
  const symbolEnd = gMarks.pos.length;
  const quadStyle: [number, Rgb][] = [
    [Y_MARK, white],
    [Y_MEDIAN, curb],
    [Y_MEDIAN_TOP, hexToRgb(PALETTE.median)],
  ];
  const st = streetGeometry(c);
  // 先畫分隔島(底緣 → 植栽),再畫枕木紋斑馬線,最後畫白/黃車道標線
  for (const q of st.quads) if (q.k === QuadKind.MedianCurb) gMarks.flatPolygon(q.q, quadStyle[q.k][0], quadStyle[q.k][1], [], maxPolyEdge);
  for (const q of st.quads) if (q.k === QuadKind.MedianTop) gMarks.flatPolygon(q.q, quadStyle[q.k][0], quadStyle[q.k][1], [], maxPolyEdge);
  if (c.street.medians.length) {
    const bridge = elevatedRoads.length ? { deck: deckMb, structure: barrierMb, trim: props } : undefined;
    addMedianNoses(gMarks, c, gRoad, Y_MARK, surface, bridge);
  }
  for (const q of st.quads) if (q.k === QuadKind.Bar) gMarks.flatPolygon(q.q, quadStyle[q.k][0], quadStyle[q.k][1], [], maxPolyEdge);
  for (const m of st.marks) {
    // 依圖資公分值繪製，避免將窄巷白線放大至雙倍寬度。
    addRibbon(gMarks, lineForMark(m.pts), m.w, Y_MARK, m.c ? yellow : white, false);
  }

  addStreetDetails(gMarks, c, Y_MARK, surface, streets?.shopfronts);
  const groundArr = gBase.toArrays();
  const roadMarksArr = gMarks.toArrays();
  if (elevation && surface) {
    // 新增鋪面已在三角面上取樣，沿用同一繪製批次，只抬升其餘的原有地表。
    for (const [from, to] of [[0, patchStart], [patchEnd, overStart], [overEnd, groundArr.position.length]])
      if (to > from) drapeMeshArrays({ ...groundArr, position: groundArr.position.subarray(from, to) }, elevation);
    if (roadMarksArr.position.length > symbolEnd) drapeMeshArrays({ ...roadMarksArr, position: roadMarksArr.position.subarray(symbolEnd) }, surface);
  }

  const riverStart = barrierMb.pos.length;
  addRiverBridgeRailings(barrierMb, groundRoads, c.waterways, c.areas);
  const roadDeckArr = deckMb.toArrays();
  const roadBarrierArr = barrierMb.toArrays();
  // 高架橋板與護欄已按橋軸定高，只有平面河橋護欄逐點貼地。
  if (elevation && riverStart < roadBarrierArr.position.length) {
    drapeMeshArrays({ ...roadBarrierArr, position: roadBarrierArr.position.subarray(riverStart) }, elevation);
  }

  const b = new MeshBuilder({ wall: true });
  const propColors = { shed: PALETTE.roofShed.map(hexToRgb), tank: hexToRgb(PALETTE.roofTank) };
  const hidden = hiddenShells(plans);
  const omit: [number, number][] = [];
  for (let i = 0; i < plans.length; i++) {
    const { bd, terrain, plan } = plans[i];
    const start = b.idx.length;
    const bv0 = b.vertexCount;
    const pv0 = props.vertexCount;
    const roof = extrudeBuilding(b, bd, plan);
    if (hidden.has(i)) omit.push([start, b.idx.length]);
    else if (roof) addRoofProps(props, roof, bd.t, bd.h / FLOOR_HEIGHT, bd.id,
      { ...propColors, wall: plan.color, roof: buildingRoofRgb(bd.t) }, Math.floor(plan.code / CODE_DISTRICT), bd.s);
    if (terrain) {
      // 建築以基地外框最高地表高程為一樓基準,裙腳往下延伸超過最低點 2.5 m(高坡側不被地形埋沒、低坡側不懸空)
      const { minY, maxY } = terrain;
      const skirtDepth = Math.max(3.0, maxY - minY + 2.5);
      extendBuildingSkirt(b.pos, bv0, b.vertexCount, maxY, skirtDepth, b.wall);
      shiftMeshRangeY(props.pos, pv0, props.vertexCount, maxY);
    }
  }
  if (c.greenway) addGreenwayBenches(props, c.greenway.benches, c.rect, surface);
  const buildings = b.toArrays();
  const buildingDrawIndex = drawIndex(buildings.index, omit);
  const shops = streets?.shopfronts.length ? visibleShops(streets.shopfronts) : undefined;
  // 掛招牌不受立體騎樓的每格上限影響，其餘臨街牆面也有。國家歌劇院周邊維持原樣。
  if (streets) {
    const colors = new Map(plans.map(({ bd, plan }) => [bd.id, plan.color]));
    if (shops) addOldTownDetails(props, shops, id => colors.get(id));
    const walls = plans.flatMap(({ bd, terrain, plan }, i) => bd.s && !hidden.has(i)
      && !nearOpera(bd.rings[0][0])
      ? streets.signWalls(plan.walls.rings, plan.code, bd.h, { id: bd.id, baseY: terrain?.maxY ?? 0 }, plan.walls.front?.edge) : []);
    addOldTownDetails(props, walls, id => colors.get(id));
    // 轉角大樓的兩面牆可能分屬騎樓與平面門面，要一起判斷。
    const every = shops ? [...shops, ...walls] : walls;
    if (shops) addShopHeaders(props, shops, c.furniture.signs, addMarketSigns(props, shops, c.furniture.signs, every));
    if (shops) addGroveDetails(props, shops);
    addGroveDetails(props, walls);
    for (const [i, { bd, terrain, plan }] of plans.entries()) if (!hidden.has(i)) addFactoryName(props, bd.rings[0], bd.h, bd.id, plan.code, terrain?.maxY ?? 0);
    addShopHeaders(props, walls, c.furniture.signs, addMarketSigns(props, walls, c.furniture.signs, every));
  }
  const landmarkSolids = c.landmarks.map((lm) => {
    const l = new MeshBuilder({ wall: true });
    l.code = buildingCode(0, KIND.Commercial, false);
    // 下沉地標(秋紅谷):碰撞只是一圈欄杆高的擋牆,車子開不進碗裡;模型載入前也只顯示這麼高的平台
    const h = lm.sink ? SINK_RAIL_H : lm.h;
    for (const r of lm.rings) extrude(l, r.map(([px, pz]) => [px + lm.x, pz + lm.z] as Pt), h, buildingRgb(0, KIND.Commercial), buildingRoofRgb(KIND.Commercial), [], undefined, !lm.sink);
    if (elevation) {
      const baseY = elevation.sampleY(lm.x, lm.z);
      shiftMeshRangeY(l.pos, 0, l.vertexCount, baseY);
    }
    return l.toArrays();
  });
  const base: Omit<ChunkMeshes, 'furniture' | 'scooters' | 'props'> = {
    ...(land && { land }),
    ground: groundArr,
    roadSurface: roadSurfaceArr,
    roadMarks: roadMarksArr,
    buildings,
    ...(buildingDrawIndex && { buildingDrawIndex }),
    roofProps: props.toArrays(),
    ...(streets?.shopfronts.length && { shopfronts: streets.shopfronts }),
    ...(shops && shops !== streets?.shopfronts && { visibleShops: shops }),
    ...(streets?.arcadePeers && { arcadePeers: streets.arcadePeers }),
    landmarkSolids,
    roadDeck: roadDeckArr,
    roadDeckCollision,
    roadBarrier: roadBarrierArr,
    ...(elevation && { terrain: buildChunkTerrain(c.rect, elevation, sunkHoles) }),
  };
  return { ...base, ...(withFurniture ? buildFurniture(c, elevation) : { furniture: new MeshBuilder({ wall: true }).toArrays(), scooters: new Float32Array(), props: new Float32Array() }) };
}

export type FurnitureMeshes = Pick<ChunkMeshes, 'furniture' | 'signalStarts' | 'streetLights' | 'mrtOverhead' | 'nightOnly' | 'scooters' | 'props'>;

/**
 * 一格的街道傢俱網格與機車擺放。和 buildChunk 分開,串流時可以放到下一幀做(0015 §11.10:
 * 同一幀生成建築加傢俱,最重的格子在瀏覽器裡要 29 ms,接近 33 ms 的卡頓門檻)。
 */
/** 街道傢俱的顏色(調色盤 → RGB) */
export function furnitureColors(): FurnitureColors {
  return {
    crown: PALETTE.treeCrown.map(hexToRgb),
    trunk: hexToRgb(PALETTE.treeTrunk),
    pole: hexToRgb(PALETTE.pole),
    lampHead: hexToRgb(PALETTE.lampHead),
    signalBox: hexToRgb(PALETTE.signalBox),
    lamps: PALETTE.signalLamps.map(hexToRgb),
    speciesCrown: PALETTE.treeSpeciesCrown.map(hexToRgb),
    palmTrunk: hexToRgb(PALETTE.palmTrunk),
    signBoards: PALETTE.signBoards.map(hexToRgb),
    signText: hexToRgb(PALETTE.signText),
    signTextOnWhite: hexToRgb(PALETTE.signTextOnWhite),
    busBlue: hexToRgb(PALETTE.busBlue),
    busRoof: hexToRgb(PALETTE.busRoof),
    busGlass: hexToRgb(PALETTE.busGlass),
  };
}

export function buildFurniture(c: ChunkSrc, elevation?: ElevationSampler): FurnitureMeshes {
  const fm = new MeshBuilder({ wall: true });
  fm.code = PLAIN_CODE;
  const fc = furnitureColors();
  const tripo = propsMode() === 'tripo';
  const lights = c.furniture.lights;
  const trees = furnitureShow.trees ? c.furniture.trees : [];
  const treeCodes = furnitureShow.trees ? c.furniture.treeKinds : [];
  // 樹不進這一格的網格:Tripo 模式用 GLB 樣板、程式生成模式用 5 種樹形樣板,都是 InstancedMesh(0044)
  for (const s of c.furniture.signs) addSign(fm, s.p, s.a, s.y0, s.y1, s.c, fc);
  const stalls = stallsOf(c);
  // 旱溪夜市白天只有棚架，攤車與帆布另成一個只在夜間顯示的網格。
  const fair = c.rect && hasNightMarket(c) ? new MeshBuilder({ wall: true }) : undefined;
  const fixed = new Set<unknown>(fair ? NIGHT_STALLS : []);
  for (const cart of stalls.carts) if (!fixed.has(cart)) addCart(fm, cart);
  if (fair) {
    addMarketFrames(fm);
    addMarketNight(fair);
  }
  for (const b of c.furniture.busStops) addBusStop(fm, b.p, b.a, b.shelter, fc);
  const mrtMb = c.furniture.viaduct ? new MeshBuilder() : null;
  if (c.furniture.viaduct && mrtMb) addViaduct(fm, c.furniture.viaduct, undefined, mrtMb);
  // 長臂路燈、號誌以桿腳高度整體平移，避免隨斜坡扭曲燈箱。錨點與碰撞柱相同。
  if (elevation) for (const { pos } of fair ? [fm, fair] : [fm]) for (let i = 0; i < pos.length; i += 3) pos[i + 1] += elevation.sampleY(pos[i], pos[i + 2]);
  const support = elevation && (lights.length || c.furniture.signals.length) ? terrainSurface(c.rect, elevation) : undefined;
  if (!tripo) for (const l of lights) {
    const start = fm.vertexCount;
    addStreetLight(fm, l.p, l.a, fc);
    if (support) shiftMeshRangeY(fm.pos, start, fm.vertexCount, support.sampleY(...l.p));
  }
  if (!tripo) addServiceLines(fm, c, support);
  const signalStarts: number[] = [];
  for (const s of c.furniture.signals) {
    const start = fm.vertexCount;
    signalStarts.push(addSignal(fm, s.p, s.a, s.arm, fc));
    if (support) shiftMeshRangeY(fm.pos, start, fm.vertexCount, support.sampleY(...s.p));
  }
  const furnArr = fm.toArrays();
  const mrtArr = mrtMb?.toArrays();
  if (elevation && mrtArr?.index.length) drapeMeshArrays(mrtArr, elevation);
  return {
    furniture: furnArr,
    ...(signalStarts.length && { signalStarts }),
    ...((lights.length || stalls.carts.length) && {
      streetLights: [...lights, ...stalls.carts.map(({ p, n }) => ({ p, a: Math.atan2(n[1], n[0]), stall: true as const }))],
    }),
    ...(mrtArr?.index.length ? { mrtOverhead: mrtArr } : {}),
    ...(fair && { nightOnly: fair.toArrays() }),
    scooters: scooterPoses([...(furnitureShow.scooters ? c.furniture.scooters : []), ...stalls.scooters], PALETTE.scooterBody.length),
    props: tripo ? propPoses(trees, lights, PROP_TREE_SCALE, c.roads?.map((r) => r.pts), treeCodes) : genTreePoses(trees, treeCodes),
  };
}
