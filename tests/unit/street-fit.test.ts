import { describe, expect, it } from 'vitest';
import { buildChunk, type ChunkSrc } from '../../src/world/chunks';
import { dashes, offsetLine } from '../../src/world/gen/polyline';
import { drapePavement, terrainSurface } from '../../src/world/gen/terrain';
import { MeshBuilder } from '../../src/world/gen/mesh';
import type { Pt } from '../../src/world/gen/geom';
import { generateStreet, type StreetWay } from '../../tools/map-build/lib/street';

function road(id: number, line: Pt[], attrs: Partial<StreetWay> = {}): StreetWay {
  return {
    id, line, name: '測試路', highway: 'secondary', width: 10, oneway: true, sidewalk: 2,
    nodes: line.map((_, i) => id * 100 + i), ...attrs,
  };
}
const yellow = (ways: StreetWay[]) => generateStreet(ways, []).strips.filter((s) => s.m.some((m) => m.c && !m.d));

describe('標線端點與匯流', () => {
  it('路口極短折角固定兩端，消除偏移後的逆折', () => {
    const line: Pt[] = [[0, 0], [0.4, 0.3], [53, -1]];
    const w = road(1, line, { width: 14, oneway: false });
    const s = yellow([w])[0];
    expect(s.pts).toEqual([line[0], line.at(-1)]);
    const off = offsetLine(s.pts, 3.45);
    expect(off[1][0]).toBeGreaterThan(off[0][0]);
    expect(line).toHaveLength(3);
  });

  it('保留真實彎道的走向，局部細分，白線與雙黃線共用一條軸', () => {
    const line: Pt[] = [[0, 0], [30, 0], [60, 9]];
    const s = yellow([road(1, line, { width: 18, oneway: false })])[0];
    expect(s.m.some((m) => !m.c)).toBe(true);
    expect(s.pts.length).toBeGreaterThan(3);
    expect(s.pts[0]).toEqual([0, 0]);
    expect(s.pts.at(-1)).toEqual([60, 9]);
    for (const [x, z] of s.pts) expect(Math.abs(z - Math.max(0, x - 30) * 0.3)).toBeLessThan(0.5);
  });

  it('兩端都匯流時，白線在內側車道變窄前收尾，中間完整路段保留', () => {
    const a = road(1, [[0, 0], [200, 0]], { width: 9, lanes: 1, nodes: [1, 2] });
    const b = road(2, [[200, 0], [150, -12], [50, -12], [0, 0]], { width: 8, lanes: 1, nodes: [2, 3, 4, 1] });
    const s = generateStreet([a, b], []).strips.find((s) => s.way === 1 && s.m[0].c === 0)!;
    expect(s.pts[0][0]).toBeGreaterThan(10);
    expect(s.pts.at(-1)![0]).toBeLessThan(190);
    expect(s.pts.at(-1)![0] - s.pts[0][0]).toBeGreaterThan(120);
  });

  it('同一道路分段取樣可補齊端點，無共用路網節點則不相吸', () => {
    const a = road(1, [[0, 0], [49.6, 0]], { nodes: [1, 2] });
    const b = road(2, [[49.6, 0], [100, 0]], { nodes: [2, 3] });
    const c = road(3, [[100, -10.5], [0, -10.5]]);
    const joined = yellow([a, b, c]);
    expect(joined).toHaveLength(2);
    expect(joined[0].pts.at(-1)).toEqual(joined[1].pts[0]);
    const separate = yellow([a, { ...b, nodes: [4, 3] }, c]);
    expect(separate[0].pts.at(-1)).not.toEqual(separate[1].pts[0]);
  });

  it('只略過短暫寬度雜訊，保留實際分隔島', () => {
    const a = road(1, [[0, 0], [100, 0]]);
    const b = (d: number, span: number) => road(2, [[100, -10.5], [50 + span, -10.5], [50, -d], [50 - span, -10.5], [0, -10.5]]);
    expect(yellow([a, b(10.65, 3)])).toHaveLength(1);
    expect(yellow([a, b(12, 12)])).toHaveLength(2);
    expect(generateStreet([a, b(12, 12)], []).medians.length).toBeGreaterThan(0);
  });

  it('不在停止線旁留下孤立短點或一公尺的配對雙黃線', () => {
    const runs = dashes([[0, 0], [20.3, 0]], 4, 6);
    expect(runs).toHaveLength(2);
    expect(runs[0][1][0]).toBeCloseTo(4);
    expect(runs[1][1][0]).toBeCloseTo(14);
    expect(dashes([[0, 0], [20.5, 0]], 4, 6).at(-1)).toEqual([[20, 0], [20.5, 0]]);
    expect(yellow([road(1, [[0, 0], [1, 0]]), road(2, [[1, -10], [0, -10]])])).toHaveLength(0);
  });
});

describe('平面柏油與地形', () => {
  const rect = { minX: 0, minZ: 0, maxX: 160, maxZ: 160 };
  const sampleNormal = (): [number, number, number] => [0, 1, 0];

  it('配對黃線中間由柏油接合，兩筆各 10 cm、中央淨空 10 cm，補面不延伸到端點外', () => {
    const chunk: ChunkSrc = {
      key: '0,0', cx: 0, cz: 0, rect, roads: [], buildings: [], areas: [], waterways: [], landmarks: [],
      furniture: { trees: [], treeKinds: [], lights: [], signals: [], scooters: [], signs: [], busStops: [] },
      street: { medians: [], junctions: [], crosswalks: [], strips: [
        { line: [[20, 20], [80, 20]], m: [{ c: 1, d: 0, w: 10, o: 10 }, { c: 1, d: 0, w: 10, o: -10 }] },
      ] },
    };
    const mesh = buildChunk(chunk, false);
    const asphalt = mesh.roadSurface!.position, marks = mesh.roadMarks!.position;
    const zs = [marks[2], marks[5], marks[14], marks[17]].sort((a, b) => a - b);
    for (let i = 1; i < 4; i++) expect(zs[i] - zs[i - 1]).toBeCloseTo(0.1, 4);
    expect(asphalt.length).toBeGreaterThan(0);
    expect(Math.min(asphalt[2], asphalt[5])).toBeLessThan(zs[0]);
    expect(Math.max(asphalt[2], asphalt[5])).toBeGreaterThan(zs[3]);
    for (let i = 0; i < asphalt.length; i += 3) expect(asphalt[i] === 20 || asphalt[i] === 80).toBe(true);
  });

  it('依實際地形對角線取高，跨格延伸也與鄰格一致', () => {
    const grid = { sampleY: (x: number, z: number) => x * z / 100, sampleNormal };
    const surface = terrainSurface(rect, grid);
    expect(surface.sampleY(2.5, 2.5)).toBeCloseTo(0);
    expect(surface.sampleY(7.5, 7.5)).toBeCloseTo(0.5);
    const east = terrainSurface({ ...rect, minX: 160, maxX: 320 }, grid);
    expect(surface.sampleY(164, 13)).toBeCloseTo(east.sampleY(164, 13));
  });

  it('陡坡上跨越山脊的共用邊局部二分，平坦區不加點', () => {
    const build = (sampleY: (x: number) => number) => {
      const mesh = new MeshBuilder();
      mesh.flatPolygon([[0, 0], [20, 0], [20, 10], [0, 10]], 0.03, [1, 2, 3]);
      drapePavement(mesh, terrainSurface(rect, { sampleY, sampleNormal }), 0.03);
      return mesh;
    };
    expect(build(() => 0).vertexCount).toBe(4);
    const ridge = build((x) => 1 - Math.abs(10 - x) / 10);
    const points = ridge.pos.filter((x, i) => i % 3 === 0 && x === 10 && ridge.pos[i + 2] === 5);
    expect(points).toHaveLength(1);
    for (let i = 0; i < ridge.idx.length; i += 3) {
      const [a, b, c] = ridge.idx.slice(i, i + 3);
      expect(ridge.isUpward(a, b, c)).toBe(true);
      const x = (ridge.pos[a * 3] + ridge.pos[b * 3] + ridge.pos[c * 3]) / 3;
      const y = (ridge.pos[a * 3 + 1] + ridge.pos[b * 3 + 1] + ridge.pos[c * 3 + 1]) / 3;
      expect(y).toBeGreaterThanOrEqual(1 - Math.abs(10 - x) / 10 - 0.08);
    }
  });
});

it('非中點山脊與路面邊交會時加入共用分點，避免中點取樣漏失', () => {
  const mesh = new MeshBuilder();
  mesh.flatPolygon([[8,0],[18,0],[18,5],[8,5]], 0.03, [1,2,3]);
  const surface = terrainSurface({minX:0,minZ:0,maxX:160,maxZ:160}, {
    sampleY: x => x <= 10 ? 0.02*x : 0.2-0.02*(x-10),
    sampleNormal: () => [0,1,0],
  });
  drapePavement(mesh,surface,0.03);
  expect(mesh.vertexCount).toBeGreaterThan(4);
  for (let i=0;i<mesh.idx.length;i+=3) {
    const [a,b,c] = mesh.idx.slice(i,i+3);
    expect(mesh.isUpward(a,b,c)).toBe(true);
  }
});
