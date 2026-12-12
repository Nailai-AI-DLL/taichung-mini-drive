import { describe, expect, it } from 'vitest';
import type { Pt } from '../../src/world/gen/geom';
import { alignService } from '../../tools/map-build/lib/service-alignments';
import { clearBuildingsOffRoads } from '../../tools/map-build/lib/building-footprint';

describe('5A-1 市府配對服務道路', () => {
  const run = (line: Pt[], shared: number[] = []) => {
    let id = -1;
    return alignService(
      line,
      line.map((_, i) => i),
      [
        [-40, 0],
        [40, 0],
      ],
      new Set(shared),
      () => id--,
    );
  };
  it('雙向都保留端點、共享路口和原節點，新增導引點不共用 ID', () => {
    const path: Pt[] = [
      [-40, 4],
      [0, 4],
      [40, 4],
    ];
    for (const points of [path, [...path].reverse()]) {
      const { line, nodes } = run(points, [1]);
      expect(line.filter((_, i) => nodes[i] >= 0)).toEqual(points);
      expect(new Set(nodes).size).toBe(line.length);
      expect(line).toContainEqual([20, 0]);
      expect(line).toContainEqual([-20, 0]);
      for (let i = 1; i < line.length; i++) expect(Math.abs(line[i][1] - line[i - 1][1])).toBeLessThan(2);
    }
  });
  it('不吸附橫向街道、遠處平行街或超出參照範圍的延長線', () => {
    for (const line of [
      [
        [-40, 9],
        [40, 9],
      ],
      [
        [0, -20],
        [0, 20],
      ],
      [
        [42, 2],
        [60, 2],
      ],
    ] as Pt[][])
      expect(run(line).clear.size).toBe(0);
  });
  it('只在已核對路段以差集清出通路，保留兩旁及未核對的穿樓道路', () => {
    const source: Pt[] = [
      [-8, -10],
      [8, -10],
      [8, 10],
      [-8, 10],
    ];
    const road = {
      highway: 'service',
      width: 4,
      pts: [
        [-20, 0],
        [20, 0],
      ] as Pt[],
    };
    expect(clearBuildingsOffRoads([source], [road])[0].status).toBe('through-service');
    const [result] = clearBuildingsOffRoads([source], [{ ...road, surveyed: new Set([0]) }]);
    expect(result.status).toBe('clipped');
    expect(result.extra.length).toBe(1);
    expect([...result.ring, ...result.extra[0][0]].every(([, z]) => Math.abs(z) >= 2.2)).toBe(true);
  });
});

it('locks the turning point of a hairpin instead of pulling it across the return leg', () => {
  const line: Pt[] = [
    [0, 45],
    [0, 1],
    [4, 3],
    [28, 3],
  ];
  let id = -1;
  const fit = alignService(
    line,
    [10, 11, 12, 13],
    [
      [0, 7],
      [40, 7],
    ],
    new Set(),
    () => id--,
  );
  expect(fit.line[fit.nodes.indexOf(11)]).toEqual([0, 1]);
});
