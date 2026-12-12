// 把實際開放道路的共同節點連成有向圖。高度只在共點判斷時用，跨橋投影交叉不算路口。
import { wayPointY, type RoadHit, type RoadIndex } from '../map/road-index';
import type { RoadWay } from '../map/types';

interface Edge { to: number; length: number }
interface End { a: number; b: number; length: number; s: number; both: boolean }
interface Point { x: number; z: number; relativeY?: number }
const key = (x: number, z: number) => Math.round(x * 10) + ',' + Math.round(z * 10);

class Queue {
  private queue: Edge[] = [];
  push(item: Edge) {
    let i = this.queue.length;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.queue[parent].length <= item.length) break;
      this.queue[i] = this.queue[parent];
      i = parent;
    }
    this.queue[i] = item;
  }

  pop() {
    if (!this.queue.length) return;
    const head = this.queue[0];
    const last = this.queue.pop()!;
    if (this.queue.length) {
      let i = 0;
      while (i * 2 + 1 < this.queue.length) {
        let child = i * 2 + 1;
        if (child + 1 < this.queue.length && this.queue[child + 1].length < this.queue[child].length) child++;
        if (this.queue[child].length >= last.length) break;
        this.queue[i] = this.queue[child];
        i = child;
      }
      this.queue[i] = last;
    }
    return head;
  }
}

export class DirectedRoutes {
  private graph: Edge[][] = [];
  private ids = new Map<RoadWay, number[]>();

  constructor(private readonly index: RoadIndex) {
    const nodes = new Map<string, { id: number; y: number }[]>();
    for (const road of index.ways) {
      const ids: number[] = [];
      const p = road.points;
      for (let i = 0; i < p.length; i += 2) {
        const k = key(p[i], p[i + 1]);
        const y = wayPointY(road, i / 2);
        const list = nodes.get(k) ?? [];
        let node = list.find(n => Math.abs(n.y - y) < 0.6);
        if (!node) {
          node = { id: this.graph.length, y };
          list.push(node);
          nodes.set(k, list);
          this.graph.push([]);
        }
        const prev = ids.at(-1);
        ids.push(node.id);
        if (prev === undefined || prev === node.id) continue;
        const length = Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]);
        this.graph[prev].push({ to: node.id, length });
        if (!road.oneway) this.graph[node.id].push({ to: prev, length });
      }
      this.ids.set(road, ids);
    }
  }

  private endpoint(hit: RoadHit): End | undefined {
    const p = hit.way.points, ids = this.ids.get(hit.way)!;
    for (let i = 2; i < p.length; i += 2) {
      const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1], length = Math.hypot(dx, dz);
      if (length < 0.01) continue;
      const s = ((hit.x - p[i - 2]) * dx + (hit.z - p[i - 1]) * dz) / length;
      if (s < -0.01 || s > length + 0.01) continue;
      if (Math.hypot(hit.x - p[i - 2] - dx * s / length, hit.z - p[i - 1] - dz * s / length) > 0.01) continue;
      return { a: ids[i / 2 - 1], b: ids[i / 2], s: Math.min(length, Math.max(0, s)), length, both: !hit.way.oneway };
    }
  }

  private nearest({ x, z, relativeY = 0 }: Point) {
    const hit = this.index.near(x, z, 40)
      .filter(h => Math.abs(h.y - relativeY) < 2.5)
      .sort((a, b) => a.distance - b.distance || a.way.osmId - b.way.osmId)[0];
    return hit && this.endpoint(hit);
  }

  /** 反向走訪一次，讓接送點能沿合法車向回到市區。玩家本身仍可從城外或匝道出發。 */
  canReach(destination: Point): (origin: Point) => boolean {
    const end = this.nearest(destination);
    if (!end) return () => false;
    const incoming = this.graph.map(() => [] as number[]);
    this.graph.forEach((edges, from) => {
      for (const e of edges) incoming[e.to].push(from);
    });
    const seen = new Uint8Array(incoming.length);
    const queue = [end.a];
    if (end.both || end.s === end.length) queue.push(end.b);
    for (let i = 0; i < queue.length; i++) {
      const node = queue[i];
      if (seen[node]) continue;
      seen[node] = 1;
      for (const prev of incoming[node]) if (!seen[prev]) queue.push(prev);
    }
    return (origin: Point) => {
      const start = this.nearest(origin);
      if (!start) return false;
      if (start.a === end.a && start.b === end.b && (end.both || start.s <= end.s)) return true;
      return !!seen[start.b] || ((start.both || start.s === 0) && !!seen[start.a]);
    };
  }

  /** 每次挑訂單只展開一次，沿單行方向量到路段內位置，不能逆向從同一段折返。 */
  from(origin: Point, limit = 6000) {
    const start = this.nearest(origin);
    const dist = new Map<number, number>();
    const queue = new Queue();
    const add = (to: number, length: number) => {
      if (length > limit || length >= (dist.get(to) ?? Infinity)) return;
      dist.set(to, length);
      queue.push({ to, length });
    };
    if (start) {
      add(start.b, start.length - start.s);
      if (start.both || start.s === 0) add(start.a, start.s);
    }
    for (let n = queue.pop(); n; n = queue.pop()) {
      if (dist.get(n.to) !== n.length) continue;
      for (const e of this.graph[n.to]) add(e.to, e.length + n.length);
    }
    return (destination: Point) => {
      const end = this.nearest(destination);
      if (!end || !start) return Infinity;
      let d = (dist.get(end.a) ?? Infinity) + end.s;
      if (end.both || end.length === end.s) d = Math.min(d, (dist.get(end.b) ?? Infinity) + end.length - end.s);
      if (start.a === end.a && start.b === end.b && (end.both || end.s >= start.s))
        d = Math.min(d, Math.abs(end.s - start.s));
      return d <= limit ? d : Infinity;
    };
  }
}
