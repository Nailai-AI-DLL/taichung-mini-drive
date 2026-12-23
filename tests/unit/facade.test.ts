import { describe, it, expect } from 'vitest';
import { KIND, SHOP_PILLAR_GAP, FLOOR_HEIGHT } from '../../src/config/buildings';
import { FACADE_STRIDE, STREET_FACE, facadeCode, garagePanels, frontageBays } from '../../src/world/gen/facade';
import { packBuildingCode, CODE_DISTRICT, MeshBuilder } from '../../src/world/gen/mesh';
import { FrontageIndex } from '../../src/world/gen/frontage';
import { extrude } from '../../src/world/gen/extrude';
import { FRAGMENT } from '../../src/render/building-material';
import type { Pt } from '../../src/world/gen/geom';

describe('街面、窗格與實體柱距', () => {
  it('高位層數與街面識別通過 Float32 傳輸，低位不變', () => {
    for (const n of [1, 2, 12, 50, 63])
      for (const street of [true, false]) {
        for (const style of [0, 7, 18, 31]) {
        const code = style * CODE_DISTRICT + packBuildingCode(KIND.House, street, 255);
        const packed = Math.fround(facadeCode(code, n * FLOOR_HEIGHT + 0.6, street));
        expect(packed % FACADE_STRIDE).toBe(code);
        expect(Math.floor(packed / FACADE_STRIDE)).toBe(n + (street ? STREET_FACE : 0));
        }
      }
    expect(facadeCode(1, 999, true)).toBe(1);
    expect(FRAGMENT).toContain('fl >= vFacade.x');
    expect(FRAGMENT).toContain('inner *= windows');
    expect(FRAGMENT).toContain('sill *= sillOn * windows');
  });

  it('住宅門板分片不超過 4.3 公尺，商店窗組跟隨柱數', () => {
    expect([2.55, 6, 6.1, 10.98, 12].map(garagePanels)).toEqual([1, 1, 2, 3, 3]);
    expect(frontageBays(10.98, { shop: false, bays: 1 })).toBe(2);
    expect(frontageBays(10.98, { shop: true, bays: 3 })).toBe(3);
  });

  it.each([false, true])('上層不切窗、女兒牆只保留四層並維持原始輪廓與頂面 shop=%s', (shop) => {
    const mb = new MeshBuilder({ wall: true });
    const code = (mb.code = packBuildingCode(KIND.House, shop, 13));
    const index = new FrontageIndex([
      {
        pts: [
          [-60, 0],
          [90, 0],
        ],
        width: 10,
        sidewalk: 2.5,
        osmId: 1,
      },
    ]);
    const ring: Pt[] = [
      [0, 8],
      [10.98, 8],
      [10.98, 28],
      [0, 28],
    ];
    const roof = extrude(mb, ring, 12.8, [128, 108, 88], [130, 100, 80], [], [true, true, true, true], true, {
      index,
      id: 3,
      baseY: 0,
    });
    expect(roof?.y).toBe(12.8);
    const walls = mb.wall!;
    const u = (packed: number) => walls.filter((_, i) => i % 3 === 0 && walls[i + 1] === packed);
    const pitch = (shop ? index.shopfronts[0].bays : 2) * SHOP_PILLAR_GAP;
    expect(u(facadeCode(code, 12.8, true))).toEqual([0, 0, pitch, pitch]);
    expect(u(facadeCode(code & ~8, 12.8, false)).length).toBeGreaterThan(0);
    expect(Math.max(...mb.pos.filter((_, i) => i % 3 === 1))).toBeCloseTo(13.4);
    expect(mb.code).toBe(code);
  });
});
