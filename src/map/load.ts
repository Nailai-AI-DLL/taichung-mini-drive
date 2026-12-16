// 瀏覽器端與雲端載入地圖(優先載入輕量骨架 index.json + 出生點附近分區 Tile;若無 index.json 或設 ?tiles=off 則退回載入單一 world.json)。
// 支援三種來源優先序:網址參數 ?mapUrl= → 環境變數 VITE_MAP_URL(Cloudflare R2 等外部雲端)→ 同站 ${BASE_URL}map(GitHub Pages / 本機)。
import type { WorldJson } from './types';
import {
  applyWorldTile,
  CHUNK_LOAD_RADIUS,
  DEFAULT_TILE_SIZE,
  distToTile,
  parseTileKey,
  tileKey,
  type WorldIndexJson,
  type WorldTileJson,
} from './tiles';
import { decodeWorld, type World } from '../world/chunks';
import { GridElevationSampler, type ElevationSampler } from '../world/surface';
import { fetchJson, HttpError, type RetryOptions } from './fetch-retry';

/** 程式能讀的地圖資料格式版本(world.json / index.json 的 version);改格式時兩邊一起加 1(decisions/0057) */
export const MAP_FORMAT_VERSION = 2;

/** 地圖格式與程式不符時丟出清楚的錯誤,而不是載到一半壞掉 */
export function assertMapVersion(json: { version?: unknown }, url: string): void {
  if (json.version !== MAP_FORMAT_VERSION) {
    throw new Error(
      `地圖資料格式 ${String(json.version)} 與程式支援的 ${MAP_FORMAT_VERSION} 不符(${url});本機請執行 npm run map:pull`,
    );
  }
}

export interface WorldElevationJson {
  minX: number;
  minZ: number;
  step: number;
  cols: number;
  rows: number;
  datum?: number;
  quant?: number;
  heights: number[];
  riverSpans?: number[][];
}

/** 選用載入 DTM 地形高程網格(elevation.json);檔案不存在或設 ?terrain=off 時回傳 undefined(退回平面模式) */
export async function fetchElevation(
  area: string,
  opts: MapUrlOptions & { fetchFn?: typeof fetch; retry?: RetryOptions } = {},
): Promise<ElevationSampler | undefined> {
  const search = opts.search ?? (typeof location !== 'undefined' ? location.search : '');
  if (new URLSearchParams(search).get('terrain') === 'off') return undefined;
  const doFetch: typeof fetch = opts.fetchFn ?? ((u, i) => fetch(u, i)); // 每次呼叫時才取全域 fetch(方便除錯時模擬斷線)
  const url = mapAssetUrl(area, 'elevation.json', opts);
  try {
    const raw = await fetchJson<WorldElevationJson>(doFetch, url, { retries: 1, ...opts.retry });
    const q = raw.quant ?? 1;
    if (!Array.isArray(raw.heights) || !Number.isInteger(raw.cols) || !Number.isInteger(raw.rows) ||
        raw.cols < 2 || raw.rows < 2 || raw.cols * raw.rows !== raw.heights.length ||
        ![q, raw.step, raw.minX, raw.minZ].every(Number.isFinite) || q <= 0 || raw.step <= 0 ||
        !raw.heights.every(Number.isFinite)) return undefined;
    const heights = new Float32Array(raw.heights.length);
    for (let i = 0; i < raw.heights.length; i++) heights[i] = raw.heights[i] / q;
    return new GridElevationSampler({
      riverSpans: raw.riverSpans,
      minX: raw.minX,
      minZ: raw.minZ,
      step: raw.step,
      cols: raw.cols,
      rows: raw.rows,
      heights,
    });
  } catch {
    return undefined;
  }
}

export interface MapUrlOptions {
  /** 網址查詢字串(預設讀 location.search) */
  search?: string;
  /** 建置期雲端地圖網址(預設讀 import.meta.env.VITE_MAP_URL) */
  envMapUrl?: string;
  /** 網站基底路徑(預設讀 import.meta.env.BASE_URL) */
  baseUrl?: string;
}

export interface FetchWorldOptions extends MapUrlOptions {
  /** 載入狀態回報(給開場畫面顯示) */
  onStatus?: (text: string) => void;
  /** 自訂 fetch(單元測試注入用) */
  fetchFn?: typeof fetch;
  /** 開場預載半徑，預設涵蓋出生點 800 m 內所有格子。可傳 Infinity 載入全部分區。 */
  initialTileRadius?: number;
  /** 是否啟用分區按需載入(預設為 true;網址帶 ?tiles=off 時為 false) */
  tiled?: boolean;
  /** 逾時與重試設定(單元測試可把等待縮到 0) */
  retry?: RetryOptions;
}

/** 解析地圖資料的基底網址(不含結尾斜線) */
export function resolveMapBaseUrl(opts: MapUrlOptions = {}): string {
  const search = opts.search ?? (typeof location !== 'undefined' ? location.search : '');
  const fromQuery = new URLSearchParams(search).get('mapUrl')?.trim();
  if (fromQuery) return fromQuery.replace(/\/+$/, '');
  const envUrl = (opts.envMapUrl ?? (import.meta.env?.VITE_MAP_URL as string | undefined))?.trim();
  if (envUrl) return envUrl.replace(/\/+$/, '');
  const base = opts.baseUrl ?? import.meta.env?.BASE_URL ?? '/';
  const prefix = base.endsWith('/') ? base : `${base}/`;
  return `${prefix}map`;
}

/** 組合指定區域的地圖資源網址(例如 world.json、skyline.json) */
export function mapAssetUrl(area: string, file = 'world.json', opts: MapUrlOptions = {}): string {
  const cleanFile = file.replace(/^\/+/, '');
  const revision = import.meta.env?.VITE_MAP_REVISION;
  const suffix = revision && area === 'range-a' ? '?rev=' + encodeURIComponent(revision) : '';
  return `${resolveMapBaseUrl(opts)}/${encodeURIComponent(area)}/${cleanFile}${suffix}`;
}

/** 組合未來大範圍分區(Region Tile)的雲端網址 */
export function regionTileUrl(area: string, rx: number, rz: number, opts: MapUrlOptions = {}): string {
  return mapAssetUrl(area, `tiles/${rx}_${rz}.json`, opts);
}

function validateWorld(json: WorldJson, area: string, url: string) {
  assertMapVersion(json, url);
  const b = json.meta?.bounds;
  const size = json.meta?.chunkSize;
  if (json.meta?.area !== area || !Array.isArray(b) || b.length !== 4 || !b.every(Number.isFinite) ||
      b[2] <= b[0] || b[3] <= b[1] || !(size > 0) || !Number.isFinite(size) ||
      Math.ceil((b[2] - b[0]) / size) * Math.ceil((b[3] - b[1]) / size) > 100_000 ||
      ![json.spawn?.x, json.spawn?.z, json.spawn?.headingDeg].every(Number.isFinite) ||
      !Array.isArray(json.roads) || !Array.isArray(json.buildings) || !Array.isArray(json.areas) ||
      !Array.isArray(json.waterways)) throw new Error('地圖資料結構或範圍錯誤 ' + url);
}

export async function fetchWorld(area: string, opts: FetchWorldOptions = {}): Promise<World> {
  opts.onStatus?.('下載地圖資料…');
  const doFetch: typeof fetch = opts.fetchFn ?? ((u, i) => fetch(u, i)); // 每次呼叫時才取全域 fetch(方便除錯時模擬斷線)
  const search = opts.search ?? (typeof location !== 'undefined' ? location.search : '');
  const useTiles = opts.tiled ?? new URLSearchParams(search).get('tiles') !== 'off';

  // A missing tile index falls back to the same terrain, including flat maps.
  let terrain: ReturnType<typeof fetchElevation> | undefined;
  const loadTerrain = () => terrain ??= fetchElevation(area, opts);
  if (useTiles) {
    const indexUrl = mapAssetUrl(area, 'index.json', opts);
    const [indexJson, elevation] = await Promise.all([
      // 逾時 + 重試;404(沒有分區版)才退回 world.json,其他失敗直接回報網路問題
      fetchJson<WorldIndexJson>(doFetch, indexUrl, opts.retry).then(json => {
        if (!json) throw new Error("地圖索引為空");
        return json;
      }).catch((e: unknown) => {
        if (e instanceof HttpError && e.status === 404) return null;
        throw new Error(`網路不穩，地圖骨架下載失敗，請重新整理(${indexUrl}):${e instanceof Error ? e.message : String(e)}`);
      }),
      loadTerrain(),
    ]);
    if (indexJson !== null) {
      validateWorld(indexJson, area, indexUrl);
      const tileSize = indexJson.tileSize ?? DEFAULT_TILE_SIZE;
      if (!Array.isArray(indexJson.tiles) || !indexJson.tiles.every(k => /^-?\d+_-?\d+$/.test(k)) ||
          new Set(indexJson.tiles).size !== indexJson.tiles.length ||
          !(tileSize > 0) || !Number.isInteger(tileSize / indexJson.meta.chunkSize) ||
          tileSize / indexJson.meta.chunkSize > 64) throw new Error('地圖分區索引錯誤 ' + indexUrl);
      const available = new Set(indexJson.tiles);
      const loaded = new Set<string>();
      // 單一分區只做逾時;失敗的重試交給 TileStreamer(指數退避)
      const fetchTile = async (tx: number, tz: number, signal?: AbortSignal): Promise<WorldTileJson> => {
        const u = regionTileUrl(area, tx, tz, opts);
        const tile = await fetchJson<WorldTileJson>(doFetch, u, { signal, timeoutMs: opts.retry?.timeoutMs, retries: 0 });
        if (!validTile(tile, tx, tz))
          throw new Error('地圖分區內容或座標錯誤 ' + u);
        return tile;
      };

      const world = decodeWorld(indexJson, elevation);
      world.tiles = { area, tileSize, available, loaded, fetchTile };

      const initRadius = opts.initialTileRadius ?? CHUNK_LOAD_RADIUS;
      const sp = indexJson.spawn;
      const initialKeys = indexJson.tiles.filter((k) => {
        const [tx, tz] = parseTileKey(k);
        return distToTile(tx, tz, sp.x, sp.z, tileSize) <= initRadius;
      });

      if (initialKeys.length > 0) {
        opts.onStatus?.(`載入出生點周圍街區 (${initialKeys.length} 區)…`);
        // 任一區失敗不擋開場:沒載到的留給 TileStreamer 進遊戲後重試
        const results = await Promise.allSettled(
          initialKeys.map((k) => {
            const [tx, tz] = parseTileKey(k);
            return fetchTile(tx, tz);
          }),
        );
        for (const r of results) {
          if (r.status === 'rejected') {
            console.warn('開場分區載入失敗,進遊戲後重試', r.reason);
            continue;
          }
          applyWorldTile(world, r.value, tileSize);
          loaded.add(tileKey(r.value.tx, r.value.tz));
        }
      }
      return world;
    }
  }

  const url = mapAssetUrl(area, 'world.json', opts);
  const [json, elevation] = await Promise.all([
    fetchJson<WorldJson>(doFetch, url, { timeoutMs: 120000, ...opts.retry }).catch((e: unknown) => {
      if (e instanceof HttpError) throw new Error(`地圖載入失敗 (${e.status}): ${url}`);
      throw new Error(`網路不穩，地圖下載失敗，請重新整理(${url}):${e instanceof Error ? e.message : String(e)}`);
    }),
    loadTerrain(),
  ]);
  opts.onStatus?.('解析地圖資料…');
  validateWorld(json, area, url);
  return decodeWorld(json, elevation);
}

// Validate packed arrays before applyWorldTile can partially mutate live chunks.
export function validTile(tile: WorldTileJson, tx: number, tz: number) {
  const packed = (a: number[], stride: number) =>
    Array.isArray(a) && a.length % stride === 0 && a.every(Number.isFinite);
  if (tile?.tx !== tx || tile.tz !== tz || !Array.isArray(tile.buildings)) return false;
  const f = tile.furniture, s = tile.street;
  if (f && !(packed(f.trees,3) && packed(f.lights,3) && packed(f.signals,4) &&
      packed(f.scooters,5) && packed(f.signs,6) && packed(f.busStops,4))) return false;
  if (s && !(Array.isArray(s.strips) && Array.isArray(s.crosswalks) && Array.isArray(s.medians) &&
      s.strips.every(row => packed(row?.pts,2) && row.pts.length >= 4 && Array.isArray(row.m) && row.m.length) &&
      s.medians.every(row => packed(row?.pts,2) && packed(row.ws,1) && row.ws.length*2 === row.pts.length))) return false;
  return tile.buildings.every(b => Number.isFinite(b?.id) && Number.isFinite(b.h) &&
    Array.isArray(b.rings) && b.rings.length && b.rings.every(r=>packed(r,2) && r.length>=6));
}
