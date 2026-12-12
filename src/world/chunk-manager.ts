// 分塊場景與物理管理器:橋接 ChunkStreamer 與 Three.js 場景 / Rapier 物理世界,並預留地形與高架橋路面碰撞掛載。
import type * as THREE from 'three';
import {
  addStaticFurniture,
  addStaticRoadDeck,
  addStaticTrimesh,
  removeBody,
  type PhysicsWorld,
} from '../physics/world';
import { addChunkFurniture, addChunkMeshes, addLandmark, removeChunkMeshes } from '../render/scene';
import type { TrafficSignals } from '../traffic/signals';
import { signalPainter } from '../render/signal-lamps';
import type { FrameWork } from '../core/perf-tracker';
import { colliderMeshes, furnitureCollision, type ChunkMeshes, type World } from './chunks';
import { ChunkStreamer, distToChunk } from './streamer';
import { distToTile, parseTileKey, TileStreamer } from '../map/tiles';
import type { MeshArrays } from '../map/types';

export interface LiveChunk {
  objects: THREE.Object3D[][];
  bodies: ReturnType<typeof addStaticTrimesh>[];
}

export class WorldChunkManager {
  readonly streamer: ChunkStreamer;
  readonly tileStreamer: TileStreamer;
  readonly live = new Map<string, LiveChunk>();

  constructor(
    readonly world: World,
    readonly scene: THREE.Scene,
    readonly pw: PhysicsWorld,
    private readonly work?: FrameWork,
    /** 未來擴充:從單格網格抽出地形或高架橋路面碰撞網格(摩擦係數 1.0) */
    private readonly roadDeckMeshes?: (m: ChunkMeshes) => MeshArrays[],
    signals?: TrafficSignals,
  ) {
    this.streamer = new ChunkStreamer(world, {
      onLoad: (src, m) => {
        const t0 = performance.now();
        const objects = [
          addChunkMeshes(scene, m, world.elevation),
          ...src.landmarks.map((lm, i) => addLandmark(scene, lm, m.landmarkSolids[i], world.elevation?.sampleY(lm.x, lm.z) ?? 0)),
        ];
        const t1 = performance.now();
        const bodies = colliderMeshes(m).map((a) => addStaticTrimesh(pw, a.position, a.index));
        if (m.terrain?.index.length) {
          bodies.push(addStaticRoadDeck(pw, m.terrain.position, m.terrain.index));
        }
        if (m.roadDeck && m.roadDeckCollision?.length) {
          bodies.push(addStaticRoadDeck(pw, m.roadDeck.position, m.roadDeckCollision));
        }
        if (this.roadDeckMeshes) {
          for (const d of this.roadDeckMeshes(m)) bodies.push(addStaticRoadDeck(pw, d.position, d.index));
        }
        if (this.work) {
          this.work.meshes += t1 - t0;
          this.work.colliders += performance.now() - t1;
          this.work.chunks++;
        }
        this.live.set(src.key, { objects, bodies });
      },
      // 兩段生成(0015 §11.10):街道傢俱晚一幀以上才生成,接到這一格的建築網格與物理
      onFurniture: (src, f) => {
        const l = this.live.get(src.key);
        if (!l) return;
        const t0 = performance.now();
        addChunkFurniture(scene, l.objects[0], f, world.elevation);
        if (signals && f.signalStarts) signals.setChunk(src.key, src.furniture.signals, signalPainter(l.objects[0], f));
        const t1 = performance.now();
        l.bodies.push(addStaticFurniture(pw, furnitureCollision(src, world.elevation)));
        if (this.work) {
          this.work.meshes += t1 - t0;
          this.work.colliders += performance.now() - t1;
        }
      },
      onUnload: (src) => {
        const l = this.live.get(src.key);
        if (!l) return;
        signals?.setChunk(src.key);
        for (const o of l.objects) removeChunkMeshes(scene, o);
        for (const b of l.bodies) removeBody(pw, b);
        this.live.delete(src.key);
      },
    });
    this.tileStreamer = new TileStreamer(world, {
      onChunksChanged: (keys) => this.streamer.invalidateChunks(keys),
    });
  }

  /** 遠距預載與切換目的地時，原地地形、街景資料及碰撞都留在車旁。 */
  retainOrigin(origin: { x: number; z: number } | null, keepView = false) {
    // 可取消的降落預載保留原地完整視野。獨立觀景鏡頭只需保留原地安全圈。
    const radius = keepView ? this.streamer.opts.unloadRadius : 350;
    this.streamer.origin = this.tileStreamer.origin = origin && { ...origin, radius };
  }

  /** 開場載入出生點周圍所有格子 */
  loadAll(x: number, z: number) {
    return this.streamer.loadAll(x, z);
  }

  prepareLanding(x: number, z: number) {
    return this.streamer.prepareLanding(x, z);
  }

  /** 每幀依目標位置更新分區 Tile 下載/卸載與 250 m 格子串流並記錄耗時 */
  update(x: number, z: number, budgetMs = this.streamer.opts.budgetMs, radius = this.streamer.opts.loadRadius) {
    const t0 = performance.now();
    const tileState = this.tileStreamer.update(x, z);
    const built = this.streamer.totalBuildMs;
    // 若本幀剛套用了 1 個 1 km 分區 Tile,將 3D 網格生成讓到下一幀,避免單幀耗時疊加
    const res = this.streamer.update(x, z, budgetMs, !tileState.applied, radius);
    if (this.work) {
      this.work.stream = performance.now() - t0;
      this.work.build = this.streamer.totalBuildMs - built;
    }
    return res;
  }

  /** 高空俯視鏡頭（Camera 3）行經文心路高架捷運下方時，暫時隱藏鄰近的捷運橋面與站體屋頂，避免遮蔽路面與主角車（BUG-016） */
  setMrtOverheadHidden(hidden: boolean, px: number, pz: number) {
    for (const [key, l] of this.live) {
      const c = this.world.chunks.get(key);
      const hide = hidden && !!c && distToChunk(c, px, pz) < 160;
      for (const o of l.objects[0]) {
        if (o.userData.mrtOverhead) o.visible = !hide;
      }
    }
  }

  /** 檢查目標位置半徑 radius 公尺內的分區 Tile 與 250 m 格子（含街道傢俱碰撞）是否皆已載入完畢(大地圖快速移動預載用) */
  isAreaReady(x: number, z: number, radius = 350): boolean {
    const cat = this.world.tiles;
    if (cat) {
      for (const tk of cat.unavailable ?? []) {
        const [tx, tz] = parseTileKey(tk);
        if (distToTile(tx, tz, x, z, cat.tileSize) <= radius) return false;
      }
      for (const tk of cat.available) {
        const [tx, tz] = parseTileKey(tk);
        if (distToTile(tx, tz, x, z, cat.tileSize) <= radius && !cat.loaded.has(tk)) return false;
      }
    }
    const centerKey = `${Math.floor(x / this.world.chunkSize)},${Math.floor(z / this.world.chunkSize)}`;
    if ((this.world.elevation || this.world.chunks.has(centerKey)) && !this.streamer.isReady(centerKey, true)) return false;
    for (const c of this.world.chunks.values()) {
      if (distToChunk(c, x, z) <= radius && !this.streamer.isReady(c.key, true)) return false;
    }
    return true;
  }

  get loadedCount(): number {
    return this.streamer.loaded.size;
  }

  get totalCount(): number {
    return this.world.chunks.size;
  }

  get maxChunkMs(): number {
    return this.streamer.maxChunkMs;
  }

  get tilesLoaded(): number {
    return this.world.tiles?.loaded.size ?? 0;
  }

  get tilesTotal(): number {
    return this.world.tiles?.available.size ?? 0;
  }
}
