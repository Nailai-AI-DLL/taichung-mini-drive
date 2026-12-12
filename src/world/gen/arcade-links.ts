// 跨圖磚只索引邊緣角點及格子鍵。不保存建築、網格或規劃結果，換磚時一起清除。
import type { ChunkSrc, World } from '../chunks';
import type { FurnitureCollision } from '../../physics/world';
import type { FrontageIndex } from './frontage';
import type { Pt } from './geom';

const BAND = 24;
interface Corner {
  x: number;
  z: number;
  cells: Set<string>;
}
interface Borders {
  world: World;
  size: number;
  corners: Map<string, Corner>;
  shared: Set<Corner>;
  tiles: Map<string, Map<string, string[]>>;
  catalog?: Set<string>;
}
const worlds = new WeakMap<World, Borders>();
const sources = new WeakMap<ChunkSrc, Borders>();
const tileAt = (x: number, z: number, size: number) => Math.floor(x / size) + '_' + Math.floor(z / size);

// 接點可能位於其中一磚的內部。若靠近四磚交界，也須等待旁邊兩磚的遮擋資料。
function support({x, z}: Corner, size: number) {
  const keys: string[] = [];
  for (let i = Math.floor((x - BAND) / size); i <= Math.floor((x + BAND) / size); i++)
    for (let j = Math.floor((z - BAND) / size); j <= Math.floor((z + BAND) / size); j++)
      keys.push(i + '_' + j);
  return keys;
}

/** 替換一磚的候選角點。回傳有可能需要重新封牆或開通的鄰格，包含新舊兩組相依。 */
export function replaceArcadeTile(world: World, size: number, tx: number, tz: number, cells?: ChunkSrc[]) {
  let state = worlds.get(world);
  if (!state) {
    const catalog = 'tiles' in world.json && Array.isArray(world.json.tiles) ? new Set<string>(world.json.tiles) : undefined;
    state = { world, size, catalog, corners: new Map(), shared: new Set(), tiles: new Map() };
    worlds.set(world, state);
  }
  const { corners, shared, tiles } = state;
  const tile = tx + '_' + tz;
  const affected = new Set<string>();
  const collect = () => {
    for (const corner of shared) {
      if (Math.max(tx * size - corner.x, corner.x - (tx + 1) * size,
        tz * size - corner.z, corner.z - (tz + 1) * size) > BAND) continue;
      for (const key of corner.cells) affected.add(key);
    }
  };
  collect();
  for (const [key, points] of tiles.get(tile) ?? []) {
    const old = world.chunks.get(key);
    if (old) sources.delete(old);
    for (const p of points) {
      const corner = corners.get(p);
      if (!corner) continue;
      corner.cells.delete(key);
      if (corner.cells.size < 2) shared.delete(corner);
      if (!corner.cells.size) corners.delete(p);
    }
  }
  tiles.delete(tile);
  if (!cells) return affected;
  const contents = new Map<string, string[]>();
  tiles.set(tile, contents);
  for (const c of cells) {
    const points: string[] = [];
    contents.set(c.key, points);
    for (const b of c.buildings) {
      if (!b.s || b.rings.length !== 1) continue;
      for (const [x, z] of b.rings[0]) {
        const distance = Math.min(x - tx * size, (tx + 1) * size - x, z - tz * size, (tz + 1) * size - z);
        if (Math.abs(distance) > BAND) continue;
        const p = x + ',' + z;
        let corner = corners.get(p);
        if (!corner) corners.set(p, corner = { x, z, cells: new Set() });
        if (corner.cells.has(c.key)) continue;
        points.push(p);
        corner.cells.add(c.key);
        if (corner.cells.size > 1 && [...corner.cells].some(k => !contents.has(k))) shared.add(corner);
      }
    }
    if (points.length) sources.set(c, state);
  }
  collect();
  return affected;
}

export function registerArcadeWorld(world: World, size: number) {
  const groups = new Map<string, ChunkSrc[]>();
  for (const c of world.chunks.values()) {
    const tile = tileAt(c.rect.minX, c.rect.minZ, size);
    let group = groups.get(tile);
    if (!group) groups.set(tile, group = []);
    group.push(c);
  }
  for (const [key, cells] of groups) {
    const [tx, tz] = key.split('_').map(Number);
    replaceArcadeTile(world, size, tx, tz, cells);
  }
}

/** 兩端各自用相同的輸入重播，不以格子的生成先後決定哪一側開洞。 */
export function connectArcadeLinks(
  cell: ChunkSrc,
  buildings: readonly ChunkSrc['buildings'][number][],
  streets: FrontageIndex,
  replay: (c: ChunkSrc) => FrontageIndex,
  furniture: (c: ChunkSrc) => FurnitureCollision,
  canJoin?: (key: string) => boolean,
) {
  const state = sources.get(cell);
  if (!state) return;
  const { size, corners, world, tiles } = state;
  const own = tileAt(cell.rect.minX, cell.rect.minZ, size);
  const plans = new Map<string, FrontageIndex>();
  for (const f of streets.shopfronts) for (const end of ['openStart', 'openEnd'] as const) {
    if (f[end]) continue;
    const p = (end === 'openStart' ? f.a : f.b).join(',');
    const corner = corners.get(p);
    if (!corner || corner.cells.size !== 2 || !corner.cells.has(cell.key)) continue;
    const key = [...corner.cells].find(k => k !== cell.key)!;
    const other = world.chunks.get(key);
    if (!other || tileAt(other.rect.minX, other.rect.minZ, size) === own || (canJoin && !canJoin(key))) continue;
    const required = support(corner, size);
    if (required.some(k => world.tiles ? world.tiles.available.has(k) && !world.tiles.loaded.has(k)
      : state.catalog?.has(k) && !tiles.has(k))) continue;
    let index = plans.get(key);
    if (!index) plans.set(key, index = replay(other));
    if (!index.shopfronts.some(g => g.depth === f.depth && g.roadId === f.roadId &&
      (end === 'openStart' ? !g.openEnd && g.b.join(',') === p : !g.openStart && g.a.join(',') === p))) continue;
    // 完整的兩側房屋及第三磚建物，包含中心在別格的大樓。篩外框後再精確檢查共牆。
    const blocks: { rings: Pt[][] }[] = [];
    const { x, z } = corner;
    // 柱、樹、候車亭與機車排也可能進入通道。先剔除遠格，再用各物件的保守外接框檢查。
    const obstacle = (cx: number, cz: number, rx: number, rz: number) => {
      if (Math.abs(x - cx) > 3 + rx || Math.abs(z - cz) > 3 + rz) return;
      blocks.push({rings: [[[cx-rx,cz-rz],[cx+rx,cz-rz],[cx+rx,cz+rz],[cx-rx,cz+rz]]]});
    };
    const near = (ring: Pt[]) => {
      let left = true, right = true, above = true, below = true;
      for (const [a, b] of ring) {
        left &&= a < x - 3; right &&= a > x + 3;
        above &&= b < z - 3; below &&= b > z + 3;
      }
      return !(left || right || above || below);
    };
    for (const tk of required) for (const k of tiles.get(tk)?.keys() ?? []) {
      const c = world.chunks.get(k);
      if (!c) continue;
      for (const b of c === cell ? buildings : c.buildings) if (near(b.rings[0])) blocks.push(b);
      for (const l of c.landmarks) for (const ring of l.rings)
        blocks.push({ rings: [ring.map(([a,b]) => [a + l.x, b + l.z])] });
      const r = c.rect;
      if (Math.max(r.minX - x, x - r.maxX, r.minZ - z, z - r.maxZ) > 50) continue;
      const obstacles = furniture(c);
      for (const post of obstacles.posts) obstacle(post.x, post.z, post.r, post.r);
      for (const box of obstacles.boxes) {
        const u = Math.abs(Math.cos(box.a)), v = Math.abs(Math.sin(box.a));
        obstacle(box.x, box.z, box.hx * u + box.hz * v, box.hx * v + box.hz * u);
      }
    }
    streets.connectAcross(index, blocks, p);
    if (f[end]) (streets.arcadePeers ??= new Set()).add(key);
  }
}
