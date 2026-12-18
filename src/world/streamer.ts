// 分塊串流:依車子位置決定哪些格子要生成、哪些要卸載(docs/decisions/0012)。
// 只管「哪一格、何時」;實際加進場景與物理世界由 hooks 負責,方便在 Node 測試。
import { CHUNK_LOAD_RADIUS, chunkTileKey, ensureTerrainChunks, type TileStreamer } from '../map/tiles';
import { buildChunk, buildFurniture, type ChunkMeshes, type ChunkSrc, type FurnitureMeshes, type World } from './chunks';
import { sunkHolesOf } from './surface';

export interface StreamerOptions {
  /** 格子最近點距車子小於這個距離就生成(公尺) */
  loadRadius: number;
  /** 大於這個距離就卸載(公尺);比 loadRadius 大,避免在邊界來回生成 */
  unloadRadius: number;
  /** 每次 update 最多花多少毫秒生成(至少生成一格) */
  budgetMs: number;
}

export interface StreamerHooks {
  onLoad(src: ChunkSrc, meshes: ChunkMeshes): void;
  /**
   * 有這個 hook 時分兩段生成:onLoad 只帶地面、建築(meshes.furniture 是空的),
   * 街道傢俱留到之後的 update 再生成、用這個 hook 交出去(同一幀不會又生成格子又生成傢俱,除非預算還有剩)。
   * 格子在傢俱生成前就被卸載的話,不會呼叫。
   */
  onFurniture?(src: ChunkSrc, furniture: FurnitureMeshes): void;
  onUnload(src: ChunkSrc): void;
}

export const DEFAULT_STREAMER: StreamerOptions = { loadRadius: CHUNK_LOAD_RADIUS, unloadRadius: 950, budgetMs: 4 };

/** 未下載分區時也要建置的地形與高架橋支撐範圍，含相鄰格與跨格護欄。 */
const LANDING_RADIUS = 250;

/** 點到格子矩形的最近距離 */
export function distToChunk(c: ChunkSrc, x: number, z: number): number {
  const dx = Math.max(c.rect.minX - x, 0, x - c.rect.maxX);
  const dz = Math.max(c.rect.minZ - z, 0, z - c.rect.maxZ);
  return Math.hypot(dx, dz);
}

export class ChunkStreamer {
  origin: { x: number; z: number; radius?: number } | null = null;
  readonly loaded = new Set<string>();
  /** 最近一次 update 的生成耗時與格數(效能量測用) */
  lastStats = { generated: 0, unloaded: 0, ms: 0 };
  /** 單格生成的最長耗時(毫秒) */
  maxChunkMs = 0;
  /** buildChunk(純計算,不含加進場景與物理)的累計耗時(毫秒) */
  totalBuildMs = 0;
  /** 12D 分幀預建的跨格群組峰值與目前暫存格數(監控新舊資源共存) */
  maxStagedChunks = 0;
  get stagedChunks() {
    return this.stagedGroup?.built.size ?? 0;
  }
  /** 已載入、還沒生成街道傢俱的格子(兩段生成時) */
  private furniturePending = new Set<string>();
  private reserveBuildFrame = false;
  private lastX = NaN;
  private lastZ = NaN;
  private version = 0;
  private stagedGroup: {
    version: number;
    queue: string[];
    group: Set<string>;
    built: Map<ChunkSrc, { m: ChunkMeshes; buildMs: number }>;
  } | null = null;
  private readonly sunkHoles: [number, number][][];

  constructor(
    private world: World,
    private hooks: StreamerHooks,
    readonly opts: StreamerOptions = DEFAULT_STREAMER,
    private now: () => number = () => performance.now(),
  ) {
    ensureTerrainChunks(world);
    this.sunkHoles = sunkHolesOf(world.json.landmarks);
  }

  /** 單格是否已具備完整的分區 Tile 資料(非分區模式一律為 true;分區模式下等待所屬 1 km Tile 載入完再建 3D 網格) */
  private isChunkReady(c: ChunkSrc): boolean {
    const cat = this.world.tiles;
    if (!cat) return true;
    const tk = chunkTileKey(c.cx, c.cz, this.world.chunkSize, cat.tileSize);
    return !cat.available.has(tk) || cat.loaded.has(tk);
  }

  /**
   * 單格是否含有已就緒於 index.json 骨架中的 3D 高架道路/匝道碰撞網格:
   * 若傳送至尚未下載完 1 km 分區 Tile 的高架橋上,仍須先建立含高架橋路面與護欄的骨架 Chunk,
   * 否則物理引擎在 Tile 下載完成前沒有高架橋碰撞體,車子會在第一幀直接墜落地面;
   * 待 1 km Tile 下載完成後,TileStreamer 會自動呼叫 invalidateChunks 重建完整含建築與傢俱的 Chunk。
   */
  private hasElevatedDeck(c: ChunkSrc): boolean {
    return c.roads.some((r) => r.elev && r.elev.some((e) => e > 0.05));
  }

  private readonly dirty = new Set<string>();
  /** 只存場上實際開通的跨磚格子鍵，讓原有牆與新牆能一起替換。 */
  private readonly arcadePeers = new Map<string, Set<string>>();

  isReady(key: string, includeFurniture = false) {
    return this.loaded.has(key) && !this.dirty.has(key) && (!includeFurniture || !this.furniturePending.has(key));
  }

  /** 保留舊網格與碰撞，直到同一個物理步驟內能完成替換。 */
  invalidateChunks(keys: Iterable<string>) {
    let changed = false;
    for (const key of keys) {
      this.furniturePending.delete(key);
      if (this.loaded.has(key)) this.dirty.add(key);
      changed = true;
    }
    if (changed) {
      this.version++;
      this.stagedGroup = null;
    }
  }

  /** 在物理恢復前補齊降落圈的地形、道路、建築及傢俱碰撞。遠景仍由每幀串流接續。 */
  prepareLanding(x: number, z: number) {
    return this.update(x, z, Infinity, true, LANDING_RADIUS);
  }

  /** 若套磚後仍有待建的近景，下一幀先讓最近的格子或街道物件開工。空閒時可逐幀套磚。 */
  updateWithTiles(tiles: TileStreamer, x: number, z: number, budgetMs = this.opts.budgetMs, radius = this.opts.loadRadius) {
    const { applied } = tiles.update(x, z, !this.reserveBuildFrame);
    const result = this.update(x, z, budgetMs, !applied, radius);
    this.reserveBuildFrame = applied && (result.pending > 0 || result.furniturePending > 0);
    return result;
  }

  /** 每幀呼叫:卸載太遠的格子,依距離由近到遠生成缺少的格子,直到用完時間預算 */
  update(x: number, z: number, budgetMs = this.opts.budgetMs, allowGenerate = true, radius = this.opts.loadRadius) {
    const t0 = this.now();
    let unloaded = 0;
    const close = new Set<string>();
    for (const key of this.loaded) {
      const c = this.world.chunks.get(key);
      const missingTile = c && this.dirty.has(key) && !this.isChunkReady(c);
      if (!c || (missingTile && !this.world.elevation && !this.hasElevatedDeck(c)) || (distToChunk(c, x, z) > this.opts.unloadRadius &&
          (!this.origin || distToChunk(c, this.origin.x, this.origin.z) > (this.origin.radius ?? 350)))) {
        for (const peer of this.arcadePeers.get(key) ?? []) close.add(peer);
        this.arcadePeers.delete(key);
        this.hooks.onUnload(c ?? ({ key } as ChunkSrc));
        this.loaded.delete(key);
        this.dirty.delete(key);
        this.furniturePending.delete(key);
        this.version++;
        this.stagedGroup = null;
        unloaded++;
      } else if (missingTile && this.arcadePeers.has(key)) close.add(key);
    }
    const missing: [number, ChunkSrc][] = [];
    const hasTerrain = !!this.world.elevation;
    for (const c of this.world.chunks.values()) {
      if (this.isReady(c.key)) continue;
      const d = distToChunk(c, x, z);
      if (d > radius) continue;
      if (!this.isChunkReady(c) && !(d <= LANDING_RADIUS && (hasTerrain || this.hasElevatedDeck(c)))) continue;
      missing.push([d, c]);
    }
    for (const key of close) if (!this.loaded.has(key)) close.delete(key);
    if (!allowGenerate && !close.size) {
      this.lastStats = { generated: 0, unloaded, ms: this.now() - t0 };
      return { ...this.lastStats, pending: missing.length, furniturePending: this.furniturePending.size };
    }
    // 只在已有載入半徑內調整遠景順序，短距離移動優先前方最多 60 m。
    // 傳送、開場與降落圈一律保持原距離順序。
    const dx = x - this.lastX, dz = z - this.lastZ;
    this.lastX = x;
    this.lastZ = z;
    const step = Math.hypot(dx,dz);
    if (Number.isFinite(budgetMs) && step > 0.02 && step < 5 && missing.length > 1) {
      const rank = ([distance, c]: [number, ChunkSrc]) => distance <= LANDING_RADIUS ? distance :
        Math.max(LANDING_RADIUS + 0.001, distToChunk(c, x + 60*dx/step, z + 60*dz/step));
      missing.sort((a,b) => rank(a)-rank(b) || a[0]-b[0]);
    } else missing.sort((a,b) => a[0]-b[0]);
    const split = !!this.hooks.onFurniture;
    let generated = 0;
    let furnished = 0;
    const wanted = new Set(missing.map(([, c]) => c.key));
    const canJoin = (key: string) => this.loaded.has(key) || (allowGenerate && wanted.has(key));
    const commitStaged = (built: Map<ChunkSrc, { m: ChunkMeshes; buildMs: number }>) => {
      for (const [c, { m, buildMs }] of built) {
        const start = this.now();
        const k = c.key;
        close.delete(k);
        this.dirty.delete(k);
        if (this.loaded.has(k)) this.hooks.onUnload(c);
        this.hooks.onLoad(c, m);
        this.maxChunkMs = Math.max(this.maxChunkMs, buildMs + (this.now() - start));
        if (m.arcadePeers) this.arcadePeers.set(k, m.arcadePeers);
        else this.arcadePeers.delete(k);
        this.loaded.add(k);
        if (split) this.furniturePending.add(k);
        generated++;
      }
    };
    const buildInto = (
      k: string,
      group: Set<string>,
      queue: string[],
      built: Map<ChunkSrc, { m: ChunkMeshes; buildMs: number }>,
    ) => {
      const c = this.world.chunks.get(k)!;
      const s = this.now();
      const m = buildChunk(c, !split, this.world.elevation, this.sunkHoles, this.world.json.meta.bounds, canJoin);
      const buildMs = this.now() - s;
      this.totalBuildMs += buildMs;
      built.set(c, { m, buildMs });
      const before = this.arcadePeers.get(k);
      for (const peer of before ?? []) {
        if (this.loaded.has(peer) && (!m.arcadePeers?.has(peer) || this.dirty.has(peer)) && !group.has(peer)) {
          group.add(peer);
          queue.push(peer);
        }
      }
      for (const peer of m.arcadePeers ?? []) {
        if ((!before?.has(peer) || !this.isReady(peer)) && !group.has(peer)) {
          group.add(peer);
          queue.push(peer);
        }
      }
    };
    const replace = (key: string, sliceable = false) => {
      // 先完成整組網格再一起切換。新開通的夥伴也可能已在場上，當時鄰磚仍未下載。
      const group = new Set([key]);
      const queue = [key];
      const built = new Map<ChunkSrc, { m: ChunkMeshes; buildMs: number }>();
      while (queue.length) {
        const k = queue.shift()!;
        buildInto(k, group, queue, built);
        // 單格預建也可跨幀，超出預算時讓幾何上傳及碰撞註冊留到下一幀。
        if (sliceable && (queue.length || split) && this.now() - t0 >= budgetMs) {
          this.stagedGroup = { version: this.version, queue, group, built };
          this.maxStagedChunks = Math.max(this.maxStagedChunks, built.size);
          return false;
        }
      }
      commitStaged(built);
      return true;
    };
    // 距離卸載或缺磚時，留在畫面內的另一端要在本次物理步驟前封回。
    if (close.size) {
      this.version++;
      this.stagedGroup = null;
      for (const key of close) replace(key, false);
    }
    // 12D：延續上一幀尚未完成的遠景分組預建；若版本變更、缺磚或已移出卸載半徑則立即取消丟棄。
    if (this.stagedGroup) {
      const st = this.stagedGroup;
      const valid =
        st.version === this.version &&
        [...st.group].every((k) => {
          const c = this.world.chunks.get(k);
          return c && this.isChunkReady(c) && distToChunk(c, x, z) <= this.opts.unloadRadius;
        });
      if (!valid) {
        this.stagedGroup = null;
      } else if (allowGenerate) {
        while (st.queue.length) {
          const k = st.queue.shift()!;
          buildInto(k, st.group, st.queue, st.built);
          this.maxStagedChunks = Math.max(this.maxStagedChunks, st.built.size);
          if (st.queue.length && Number.isFinite(budgetMs) && this.now() - t0 >= budgetMs) break;
        }
        if (!st.queue.length) {
          this.stagedGroup = null;
          commitStaged(st.built);
        }
      }
    }
    const canSlice = Number.isFinite(budgetMs) && budgetMs > 0;
    for (const [d, c] of missing) {
      if (this.stagedGroup || !allowGenerate || (generated > 0 && this.now() - t0 >= budgetMs)) break;
      if (!this.isReady(c.key)) replace(c.key, canSlice && d > LANDING_RADIUS);
    }
    // 遠景預建已用完預算時不疊加另一格街具。保留同步降落與無限預算清空路徑。
    if (allowGenerate && split && this.furniturePending.size && !this.stagedGroup &&
        (!generated || this.now() - t0 < budgetMs)) {
      // 降落、預載只補近處，不能因為 Infinity 順帶清空整個遠景佇列。
      const pend = [...this.furniturePending]
        .map(k => {
          const c = this.world.chunks.get(k)!;
          return { c, distance: distToChunk(c,x,z) };
        })
        .filter(row => radius === this.opts.loadRadius || row.distance <= radius)
        .sort((a,b) => a.distance - b.distance);
      for (const { c } of pend) {
        if ((generated > 0 || furnished > 0) && this.now() - t0 >= budgetMs) break;
        const s = this.now();
        const f = buildFurniture(c, this.world.elevation);
        this.totalBuildMs += this.now() - s;
        this.hooks.onFurniture!(c, f);
        this.maxChunkMs = Math.max(this.maxChunkMs, this.now() - s);
        this.furniturePending.delete(c.key);
        furnished++;
      }
    }
    this.lastStats = { generated, unloaded, ms: this.now() - t0 };
    return { ...this.lastStats, pending: missing.filter(([, c]) => !this.isReady(c.key)).length, furniturePending: this.furniturePending.size };
  }

  /** 開場用:不限時間,把半徑內的格子全部生成 */
  loadAll(x: number, z: number) {
    return this.update(x, z, Infinity);
  }
}
