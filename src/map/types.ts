// 地圖資料格式 v2(world.json,見 docs/decisions/0012)。建置端(tools/map-build)與執行端(src)共用。
// 只存 2D 描述,座標為「世界座標 × 10」的整數(0.1 m);網格在執行端依分塊生成(src/world/)。

import type { Origin } from './projection';
import { subdivideElevatedPolyline } from './elevated';
import { bridgeProfile, type BridgeStation } from './bridge-profile';

import { QUANT } from './quant';
export { QUANT };
/** 下沉地標碗緣欄杆高(公尺,decisions/0035):遊戲碰撞量體的高度;地圖建置寫進 footprints 給 Blender 腳本用 */
export const SINK_RAIL_H = 1.1;

/** world.json 內的道路(座標已量化) */
export interface WorldRoad {
  osmId: number;
  name: string; // 中文路名(OSM name),無名稱為空字串
  nameEn: string;
  highway: string;
  oneway: boolean;
  width: number; // 路面寬(公尺)
  /** 單側路側帶寬(公尺),0 = 不畫。地圖有 walks 時畫成柏油路肩,人行道另依 walks(decisions/0065);沒有時畫成人行道 */
  sidewalk: number;
  /** 1 = 右側是快慢分隔帶,不是路肩(0065) */
  div?: 1;
  /** 寬度來源:gov = 臺中市政府路寬換算(0011),default = 依道路等級預設,override = 手動 */
  widthFrom: 'gov' | 'default' | 'override';
  /** 每向車道數、速限(km/h;臺中市道路圖,decisions/0046);沒對到就沒有 */
  lanes?: number;
  spd?: number;
  /** 單行道左側緊貼對向時,車道從中心線往右多遠開始排(公尺;0046 驗收) */
  ls?: number;
  /** 立體層級:0(預設)= 地面,1+ = 高架橋/高速公路,-1 = 地下道 */
  layer?: number;
  /** 各折點高度 y × QUANT(0.1 m 整數);長度為 pts.length / 2;未提供時視為貼地(0) */
  elev?: number[];
  /** [x0, z0, x1, z1, ...],世界座標 × 10 的整數,已裁切到區域內 */
  pts: number[];
}

export interface WorldBuilding {
  id: number;
  h: number; // 高度 × 10(整數)
  /** 細分類(src/config/buildings.ts 的 KIND);外牆色在執行端依 id 從該類色票選 */
  t: number;
  /** 1 = 一樓畫店面(臨大路或本身有商店標籤);沒有這個欄位 = 不畫 */
  s?: 1;
  /** 和隔壁建築相接、不做圓角的外環頂點索引(對應 rings[0]);沒有這個欄位 = 全部做圓角 */
  c?: number[];
  /** 知名地點的外牆色(#RRGGBB;decisions/0031);有這個欄位就不用色票 */
  k?: string;
  /** 1 = 建置時補的虛構建築(不是 OSM 的實際建築;decisions/0027) */
  f?: 1;
  /** 1 = 來自臺中市建物圖(decisions/0039;高度 = 地上樓層數 × 層高) */
  g?: 1;
  /** 建物圖的房屋結構（decisions/0067）：1 木造、2 磚造；沒有這個欄位 = 其他結構或不是建物圖的建築 */
  m?: 1 | 2;
  /** rings[0] 外環,其餘為中庭(內環);座標量化同道路 */
  rings: number[][];
}

/** 面狀地物:0 綠地,1 運動場,2 水面 */
export interface WorldArea {
  k: 0 | 1 | 2;
  ring: number[];
}

export interface WorldWaterway {
  w: number; // 寬度(公尺)
  pts: number[];
}

/** 地標(decisions/0013):外框用於碰撞與模型未載入時的替代量體;模型原點 = 外框形心 (x, z) */
export interface WorldLandmark {
  id: string;
  name: string;
  model: string; // 相對於 public/ 的 GLB 路徑
  x: number; // 世界座標(公尺)
  z: number;
  h: number; // 高度 × 10(整數),用於碰撞與替代量體
  /** 下沉深度(公尺,decisions/0035):有的話地面在外框挖洞,模型往地面下凹;h 只是周圍欄杆高 */
  sink?: number;
  /** 外框(可多個),座標量化同道路 */
  rings: number[][];
}

/**
 * 街道細節(decisions/0015):標線、枕木紋、分隔島。座標量化同道路。
 * 只在 meta.detailRect 範圍內產生(樣張區;Cooper 確認後擴大到整區)。
 */
export interface WorldStreet {
  /**
   * 縱向標線(車道線、中線、邊線、快慢分隔線)與停止線:沿中心折線 pts(量化)平移 o 公分畫線。
   * 平移在執行端算,雙黃線兩條線的 10 cm 間距才不會被 0.1 m 的座標量化吃掉。
   * c 0 白 / 1 黃;d 1 = 虛線(4 m 畫、6 m 空,從 pts 起點開始);w 線寬(公分);o 往左平移(公分,負值往右)
   */
  strips: { pts: number[]; m: { c: 0 | 1; d: 0 | 1; w: number; o: number }[] }[];
  /**
   * 枕木紋行人穿越道:中心 p(量化);枕木線沿穿越方向 v 排列,範圍 ±h(公寸);
   * 枕木線本身沿行車方向 u,長度固定(src/config/street.ts BAR_LEN)。v、u 為 atan2(z, x) 角度(毫弧度)
   */
  crosswalks: { p: [number, number]; v: number; u: number; h: number }[];
  /** 分隔島:中心折線(量化)與各點寬度(公寸) */
  medians: { pts: number[]; ws: number[] }[];
  /**
   * 路口鋪面:每個路口一個凸多邊形(量化),蓋住各路面之間沒鋪到的地方
   * (分隔幹道交叉時,兩條路的分隔帶空隙在路口中央重疊,會露出下面的人行道色)
   */
  junctions?: number[][];
}

/**
 * 街道傢俱(decisions/0015 第四批):位置在建置端算好(tools/map-build/lib/furniture.ts),幾何在執行端生成。
 * 座標量化同道路;角度為 atan2(z, x) 毫弧度。只在 meta.detailRect 範圍內。
 */
export interface WorldFurniture {
  /** 行道樹 [x, z, 樹種(src/config/furniture.ts 的 TREE_SPECIES), ...] */
  trees: number[];
  /** 路燈 [x, z, 懸臂朝向, ...] */
  lights: number[];
  /** 號誌桿 [x, z, 懸臂朝向, 懸臂長(公寸), ...] */
  signals: number[];
  /** 機車排 [第一台 x, z, 排列方向, 台數, 車頭朝向, ...];第 i 台沿排列方向 i × SCOOTER_SLOT(src/config/furniture.ts) */
  scooters: number[];
  /** 直式招牌 [貼牆處 x, z, 伸出方向, 底高(公寸), 頂高(公寸), 底色編號, ...] */
  signs: number[];
  /** 公車站 [x, z, 朝向車道, 1 = 候車亭 / 0 = 只有站牌, ...] */
  busStops: number[];
}

export interface MapMeta {
  area: string;
  origin: Origin;
  originLonLat: [number, number];
  /** 區域邊界(世界座標,公尺)[minX, minZ, maxX, maxZ] */
  bounds: [number, number, number, number];
  chunkSize: number;
  osmTimestamp: string;
  builtAt: string;
  stats: Record<string, number>;
  /** 街道細節的範圍(世界座標)[minX, minZ, maxX, maxZ];沒有就是不產生(decisions/0015) */
  detailRect?: [number, number, number, number];
}

export interface WorldJson {
  version: 2;
  meta: MapMeta;
  spawn: { x: number; z: number; headingDeg: number; label: string };
  /** 分隔幹道外側綠帶及步道，與道路骨架一起載入。 */
  verges?: { green: boolean; ring: number[] }[];
  /** 臺中市實際人行道範圍的外環(decisions/0065),座標量化同道路 */
  walks?: number[][];
  roads: WorldRoad[];
  buildings: WorldBuilding[];
  areas: WorldArea[];
  waterways: WorldWaterway[];
  landmarks: WorldLandmark[];
  street?: WorldStreet;
  furniture?: WorldFurniture;
  viaduct?: WorldViaduct;
  places?: WorldPlace[];
}

/**
 * 知名地點(decisions/0031):(x, z) = 地點本身(建築或公園的形心、捷運站位);(px, pz) = 接送點(路邊);road = 接送點所在路名。
 * b = 對應的建築 id(有才有;執行端用 color 調外牆色、在樓頂立招牌);h = 那棟建築的高度(公尺);
 * landmark = 已有專屬模型的地標 id(外框與高度從地標取);sign = 0 表示不立招牌(歌劇院等不需要寫名字的)。
 */
export interface WorldPlace {
  id: string;
  name: string;
  glyph: string;
  color: string;
  x: number;
  z: number;
  px: number;
  pz: number;
  road: string;
  b?: number;
  h?: number;
  landmark?: string;
  sign?: 0;
  /** 分區載入(index.json)時保留該地點對應建築的外環(量化座標),讓開場尚未載入該區建築 Tile 時也能在樓頂立招牌 */
  ring?: number[];
}

/**
 * 高架捷運(decisions/0030):橋中心線(座標量化同道路,可能有好幾段)、
 * 墩柱 [x, z, 橋的方向(毫弧度), ...]、車站(位置在中心線上,a = 橋的方向,毫弧度)。
 */
export interface WorldViaduct {
  lines: number[][];
  piers: number[];
  /** b = 空橋 [站體端 x, z, 建築端 x, z](公尺;decisions/0033) */
  stations: { name: string; x: number; z: number; a: number; b?: number[][] }[];
}

/** 路名索引用的道路(座標為公尺) */
export interface RoadWay {
  osmId: number;
  name: string;
  nameEn: string;
  highway: string;
  oneway: boolean;
  width: number;
  /** 每向車道數、速限(km/h;0046) */
  lanes?: number;
  spd?: number;
  ls?: number;
  /** 立體層級:0(預設)= 地面,1+ = 高架橋/高速公路,-1 = 地下道 */
  layer?: number;
  /** 各折點高度(公尺);長度為 points.length / 2;未提供時視為貼地(0) */
  elev?: number[];
  /** 執行期高架橋斷面，和 points 一一對應，不寫回原始圖資 */
  bridge?: BridgeStation[];
  /** 世界座標折線 [x0, z0, x1, z1, ...] */
  points: number[];
}

/** 一組可渲染的網格:位置、法向量、頂點色(sRGB u8)、索引 */
export interface MeshArrays {
  position: Float32Array;
  normal: Float32Array;
  color: Uint8Array;
  index: Uint32Array;
  /** 建築才有:每頂點 [沿牆距離, 建築代碼, 相對高度](src/world/gen/mesh.ts 的 packBuildingCode) */
  wall?: Float32Array;
  /** 3D 地形模式下的地面圖層才有:每頂點貼地前的相對圖層高度(0.01–0.045),供著色器做與海拔無關的深度偏移 */
  layer?: Float32Array;
}

export function dequant(pts: number[]): number[] {
  return pts.map((v) => v / QUANT);
}

export function roadWayOf(r: WorldRoad): RoadWay {
  let points = dequant(r.pts);
  let elev = r.elev ? dequant(r.elev) : undefined;
  if (elev && elev.some((y) => y > 0)) {
    const pts: [number, number][] = [];
    for (let i = 0; i + 1 < points.length; i += 2) pts.push([points[i], points[i + 1]]);
    const sub = subdivideElevatedPolyline(pts, elev, undefined, 8);
    r = { ...r, ...bridgeProfile(r) };
    points = sub.pts.flatMap((p) => [p[0], p[1]]);
    elev = sub.elev;
  }
  return {
    osmId: r.osmId,
    name: r.name,
    nameEn: r.nameEn,
    highway: r.highway,
    oneway: r.oneway,
    width: r.width,
    ...(r.lanes && { lanes: r.lanes }),
    ...(r.spd && { spd: r.spd }),
    ...(r.ls !== undefined && { ls: r.ls }),
    ...(r.layer !== undefined && { layer: r.layer }),
    ...(elev && { elev }),
    points,
  };
}
