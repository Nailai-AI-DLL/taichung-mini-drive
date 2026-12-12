import R from '@dimforge/rapier3d-compat';
import { Vector2, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { ChaseCamera } from '../../src/camera/chase-camera';
import { PerfTracker } from '../../src/core/perf-tracker';
import { unloadWorldTile } from '../../src/map/tiles';
import type { WorldJson } from '../../src/map/types';
import { createPhysicsWorld } from '../../src/physics/world';
import { decodeWorld } from '../../src/world/chunks';
import { ChunkStreamer } from '../../src/world/streamer';
import { GridElevationSampler } from '../../src/world/surface';
import { readMapJson } from '../helpers/load-map';

const grid = new GridElevationSampler({
  minX: -250, minZ: -250, cols: 2, rows: 2, step: 500, heights: [-142, 350, 200, 375],
});

it('邊界牆涵蓋地形極值、橋面及四個方向', async () => {
  await R.init();
  const { world } = createPhysicsWorld(R, [-250, -250, 250, 250], true, grid.range);
  world.step();
  for (const y of [-142, 389]) {
    for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ray = new R.Ray({ x: 0, y, z: 0 }, { x, y: 0, z });
      expect(world.castRay(ray, 300, true)?.timeOfImpact).toBeCloseTo(250);
    }
  }
  world.free();
});

it('空白區仍有地形，分區更新延後到替換網格完成時才移除舊碰撞', () => {
  const world = decodeWorld(readMapJson<WorldJson>('m0', 'world.json'));
  world.json.meta.bounds = [-250, -250, 250, 250];
  world.chunks.clear();
  world.chunkSize = 250;
  world.elevation = grid;
  const log: string[] = [];
  const streamer = new ChunkStreamer(world, {
    onLoad: (c, m) => { expect(m.terrain?.index.length).toBeGreaterThan(0); log.push('+' + c.key); },
    onUnload: (c) => { log.push('-' + c.key); },
  });
  streamer.loadAll(0, 0);
  expect(streamer.loaded.size).toBe(4);
  log.length = 0;
  streamer.invalidateChunks(unloadWorldTile(world, 0, 0));
  streamer.update(0, 0, 0, false);
  expect(log).toEqual([]);
  expect(streamer.isReady('0,0')).toBe(false);
  streamer.loadAll(0, 0);
  expect(log).toEqual(['-0,0', '+0,0']);
  expect(streamer.isReady('0,0')).toBe(true);
});

it('低地和丘陵的追尾視角相對車高一致', () => {
  for (const h of [-45, 0, 340]) {
    const camera = new ChaseCamera(16 / 9, () => h);
    camera.update(1 / 60, new Vector3(10, h + 0.8, 10), new Vector2(0, -1), 0);
    expect(camera.camera.position.y - h).toBeCloseTo(4);
  }
});

it('物理步進上限不會截掉實測的長幀', () => {
  const perf = new PerfTracker(0);
  expect(perf.beginFrame(500)).toBe(0.1);
  expect(perf.avgFps()).toBe(2);
  expect(perf.p1LowFps()).toBe(2);
  expect(perf.p95FrameMs()).toBe(500);
  expect(perf.fps).toBe(2);
});
