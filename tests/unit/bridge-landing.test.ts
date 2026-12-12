// 引道接地的橫坡必須由物理地形決定。標線保持實際橋板以上 3.5 cm，不加入碰撞。
import { describe, expect, it } from 'vitest';
import { addElevatedRoads, type ElevatedRoadPiece } from '../../src/world/gen/elevated-road';
import { MeshBuilder } from '../../src/world/gen/mesh';
import { FLAT_ELEVATION } from '../../src/world/surface';

const ground = { ...FLAT_ELEVATION, sampleY: (_x: number, z: number) => 0.08 + z * 0.02 };
function build(elev: number[]) {
  const deck = new MeshBuilder({ wall: true }),
    barrier = new MeshBuilder({ wall: true });
  const way: ElevatedRoadPiece = {
    pts: [
      [0, 0],
      [6, 0],
      [12, 0],
    ],
    elev,
    width: 12,
    lanes: 3,
    oneway: true,
    highway: 'trunk',
  };
  const collision = addElevatedRoads(deck, barrier, [way], [way], [], undefined, undefined, FLAT_ELEVATION, ground);
  return { m: deck.toArrays(), collision, barrier: barrier.toArrays().position };
}
describe('接地引道與橫坡', () => {
  it.each([
    [0, 0.12, 0.35],
    [0.35, 0.12, 0],
  ])('護欄起訖兩側的內腳貼合橋板橫坡 (%s, %s, %s)', (a, b, c) => {
    const { m, barrier } = build([a, b, c]);
    const p = m.position;
    // 護欄只在高端一段啟用。由橋板兩邊緣內插至腳點，包含低於 35 cm 的一端。
    const feet = new Set<string>();
    for (let i = 0; i < barrier.length; i += 3) {
      const x = barrier[i], z = barrier[i + 2];
      if (Math.abs(Math.abs(z) - 5.86) > 1e-5) continue;
      const left = (x === 0 ? 0 : x === 6 ? 3 : 7) * 3;
      const right = left + (x === 0 ? 3 : -3);
      const t = (z - p[left + 2]) / (p[right + 2] - p[left + 2]);
      expect(barrier[i + 1]).toBeCloseTo(p[left + 1] + t * (p[right + 1] - p[left + 1]), 5);
      feet.add([x, z].join());
    }
    expect(feet.size).toBe(4);
  });

  it.each([
    [0, 0.12, 0.35],
    [0.35, 0.12, 0],
  ])('車道兩端按物理地形取樣，懸空段回到原高程 (%s, %s, %s)', (a, b, c) => {
    const { m, collision } = build([a, b, c]);
    expect(collision).toHaveLength(12);
    const p = m.position;
    for (const k of [0, 1, 6, 7]) {
      const x = p[3 * k],
        z = p[3 * k + 2],
        rel = x === 0 ? a : c;
      expect(p[3 * k + 1]).toBeCloseTo((rel ? rel : ground.sampleY(x, z)) + 0.03, 5);
    }
    expect(p[7]).toBe(p[16]);
    expect(p[10]).toBe(p[13]);
    // 逐筆重建有碰撞的兩個三角面，檢查實線及虛線的幾何中心。
    expect(p.length / 3).toBeGreaterThan(8);
    for (let k = 8; k < p.length / 3; k += 4) {
      const center = (d: number) => (p[k * 3 + d] + p[k * 3 + d + 3] + p[k * 3 + d + 6] + p[k * 3 + d + 9]) / 4;
      const x = center(0),
        y = center(1),
        z = center(2);
      let height: number | undefined;
      for (let i = 0; i < collision.length; i += 3) {
        const u = 3 * collision[i],
          v = 3 * collision[i + 1],
          w = 3 * collision[i + 2];
        const dx = p[v] - p[u],
          dz = p[v + 2] - p[u + 2],
          ex = p[w] - p[u],
          ez = p[w + 2] - p[u + 2];
        const det = dx * ez - dz * ex;
        const r = ((x - p[u]) * ez - (z - p[u + 2]) * ex) / det,
          s = ((z - p[u + 2]) * dx - (x - p[u]) * dz) / det;
        if (r >= 0 && s >= 0 && r + s <= 1) height = p[u + 1] + r * (p[v + 1] - p[u + 1]) + s * (p[w + 1] - p[u + 1]);
      }
      expect(height).toBeDefined();
      expect(y - height!).toBeCloseTo(0.035, 5);
    }
  });
});
