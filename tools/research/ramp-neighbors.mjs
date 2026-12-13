// node --import tsx tools/research/ramp-neighbors.mjs <out>
// 前後以同一組既有車道為基準。量測新橋體與主線結構改變有沒有侵入鄰近車道。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import R from '@dimforge/rapier3d-compat';
import { rampChains } from '../../src/map/elevated.ts';
import { RoadIndex } from '../../src/map/road-index.ts';
import { decodeWorld, buildChunk } from '../../src/world/chunks.ts';
import { GridElevationSampler } from '../../src/world/surface.ts';
import { addStaticTrimesh, addStaticRoadDeck } from '../../src/physics/world.ts';
import { Traffic } from '../../src/traffic/traffic.ts';
import { DEFAULT_PARAMS } from '../../src/vehicle/params.ts';

import { TRAFFIC_PARTS, trafficPose } from '../../src/traffic/traffic-pose.ts';
const [out, dir = 'public/map/range-a'] = process.argv.slice(2);
assert(out, '請指定輸出目錄');
const hashes = {};
const read = (name) => {
  const bytes = readFileSync(join(dir, name + '.json'));
  hashes[name] = createHash('sha256').update(bytes).digest('hex');
  return JSON.parse(bytes);
};
const index = read('index'),
  grid = read('elevation');
const dtm = new GridElevationSampler({ ...grid, heights: grid.heights.map((y) => y / grid.quant) });
// 以所有逐段開放的路線為基準。移除這些路線後另建碰撞世界，對照組保留原有太原交流道。
const newIds = new Set(rampChains.flatMap((r) => r.ids));
const old = decodeWorld({ ...index, roads: index.roads.filter((r) => !newIds.has(r.osmId)) }, dtm);
const current = decodeWorld(index, dtm);
const newWays = current.roads.filter((r) => newIds.has(r.osmId));
assert.equal(newWays.length, newIds.size);
const search = new RoadIndex(newWays);
const mask = new Set();
for (const r of newWays) {
  for (let i = 0; i < r.points.length; i += 2) {
    const x = r.points[i],
      z = r.points[i + 1];
    for (const a of [-50, 0, 50])
      for (const b of [-50, 0, 50])
        mask.add(Math.floor((x + a) / current.chunkSize) + ',' + Math.floor((z + b) / current.chunkSize));
  }
}
await R.init();
function structures(w) {
  const pw = { R, world: new R.World({ x: 0, y: 0, z: 0 }) },
    labels = new Map();
  for (const c of w.chunks.values()) {
    if (!mask.has(c.key)) continue;
    const m = buildChunk(c, false, dtm, [], index.meta.bounds);
    if (m.roadDeckCollision?.length)
      labels.set(addStaticRoadDeck(pw, m.roadDeck.position, m.roadDeckCollision).handle, 'deck');
    if (m.roadBarrier.index.length)
      labels.set(addStaticTrimesh(pw, m.roadBarrier.position, m.roadBarrier.index).handle, 'barrier');
  }
  pw.world.step();
  return { world: pw.world, labels };
}
// 只比較橋板和橋體。車身在坡上依照遊戲實際偏航與俯仰，小客車另含車頂。
const prev = structures(old),
  next = structures(current);
const traffic = new Traffic(current.roads, undefined, undefined, (x, z) => dtm.sampleY(x, z));
const [length, , width] = DEFAULT_PARAMS.halfExtents;
const box = new R.Cuboid(width, 0.55, length);
const cuboid = ({ size: [x, y, z] }) => new R.Cuboid(x / 2, y / 2, z / 2);
const car = cuboid(TRAFFIC_PARTS.body),
  bus = cuboid(TRAFFIC_PARTS.bus),
  cabin = cuboid(TRAFFIC_PARTS.cabin);
function test(env, p, rot, box) {
  const obs = new Set();
  env.world.intersectionsWithShape(p, rot, box, (c) => {
    obs.add(env.labels.get(c.parent()?.handle));
    return true;
  });
  return [...obs].sort().join('+');
}
const summary = { existingWays: old.roads.length, changed: newWays.length, mask: mask.size };
const conflicts = [],
  counts = new Map(),
  round = (n) => +n.toFixed(3);
for (const [way, r] of current.roads.entries()) {
  const novel = newIds.has(r.osmId);
  const q = r.points;
  const lanes = traffic.lanes(way);
  const kind = r.bridge ? 'elevated' : traffic.usable[way] ? 'ground' : 'narrow';
  for (let j = 0; j + 3 < q.length; j += 2) {
    const len = Math.hypot(q[j + 2] - q[j], q[j + 3] - q[j + 1]);
    if (len < 0.01 || !search.near((q[j + 2] + q[j]) / 2, (q[j + 3] + q[j + 1]) / 2, len / 2 + r.width + 15).length)
      continue;
    // 保留折點前後的兩種方向，長段之間每公尺取樣。
    const n = Math.ceil(len);
    for (const dir of r.oneway ? [1] : [1, -1])
      for (let k = 0; k < lanes.count; k++) {
        const lane = lanes.start + lanes.width * (k + 0.5);
        for (let z = 0; z <= n; z++) {
          const from = dir === 1 ? j / 2 : j / 2 + 1;
          const p = traffic.target({ way, dir, from, s: (z * len) / n, lane });
          const near = search.near(p.x, p.z, 10).sort((a, b) => a.distance - b.distance)[0];
          if (!near) continue;
          const id = near.way.osmId;
          const a = Math.atan2(p.dx, p.dz) * 0.5;
          const rot = { x: 0, y: Math.sin(a), z: 0, w: Math.cos(a) };
          for (const [shape, body] of [
            ...(novel ? [] : [[kind, box]]),
            ...(traffic.usable[way] ? [['car', car]] : []),
            ...(traffic.busOk[way] ? [['bus', bus]] : []),
          ]) {
            const type = novel ? 'ramp-' + shape : shape;
            const pose =
              shape === kind
                ? { center: { x: p.x, y: p.y + 0.92, z: p.z }, rotation: rot }
                : trafficPose({ ...p, heading: Math.atan2(p.dz, p.dx), kind: shape });
            function hit(env) {
              const b = test(env, pose.center, pose.rotation, body);
              if (b || shape !== 'car') return b;
              const { x, y } = TRAFFIC_PARTS.cabin;
              const t = x * Math.cos(p.pitch) - y * Math.sin(p.pitch);
              return test(
                env,
                {
                  x: pose.center.x + p.dx * t,
                  z: pose.center.z + p.dz * t,
                  y: pose.center.y + y * Math.cos(p.pitch) + x * Math.sin(p.pitch),
                },
                pose.rotation,
                cabin,
              );
            }
            const before = novel ? '' : hit(prev),
              after = hit(next);
            const stats = (summary[type] ??= { tested: 0, before: 0, after: 0, added: 0, removed: 0 });
            stats.tested++;
            if (before) stats.before++;
            if (after) stats.after++;
            if (before && !after) stats.removed++;
            if (!before && after) {
              stats.added++;
              const key = id + '/' + r.osmId + '/' + type;
              counts.set(key, (counts.get(key) ?? 0) + 1);
              conflicts.push([
                id,
                r.osmId,
                r.name,
                kind,
                dir,
                k,
                round(p.x),
                round(p.z),
                round(p.y),
                round(near.distance),
                round(near.y),
                after,
                type,
              ]);
            }
          }
        }
      }
  }
}
prev.world.free();
next.world.free();
mkdirSync(out, { recursive: true });
writeFileSync(
  join(out, 'ramp-neighbors.json'),
  JSON.stringify({ hashes, ids: [...newIds], summary, hits: Object.fromEntries(counts), conflicts }, null, 2) + '\n',
);
console.log(summary, [...counts].sort((a, b) => b[1] - a[1]).slice(0, 17));
