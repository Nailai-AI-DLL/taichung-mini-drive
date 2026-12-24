import { existsSync, readFileSync } from 'node:fs';
import { expect, it, test } from 'vitest';
import { GROUND_CLASS, PAVING_DETAIL } from '../../src/render/paving-detail';
import { GREENWAY_AXES, GREENWAY_COLORS, greenwayFor, plantGreenway } from '../../src/world/gen/greenway';
import { pointInPolygon, type Pt } from '../../src/world/gen/geom';

const INDEX = 'public/map/range-a/index.json', WORLD = 'public/map/range-a/world.json';
const load = (f: string) => JSON.parse(readFileSync(f, 'utf8'));

it('石板與自行車道各有自己的著色分類，方向為單位向量', () => {
  for (const n of ['9.0', '10.0', '11.0']) expect(GROUND_CLASS).toContain(`? ${n}`);
  expect(PAVING_DETAIL).toContain('plankTurn');
  expect(new Set(Object.values(GREENWAY_COLORS).map(String)).size).toBe(4);
  for (const [x, z] of Object.values(GREENWAY_AXES)) expect(Math.hypot(x, z)).toBeCloseTo(1, 3);
});

test.skipIf(!existsSync(WORLD))('實際地圖：版本相符才出現；石椅與樹都在綠地內，不壓到道路', () => {
  const { meta } = load(INDEX), world = load(WORLD);
  const { patches, benches, trees } = greenwayFor(meta);
  expect(patches.length).toBeGreaterThan(100);
  expect(greenwayFor({ ...meta, builtAt: 'other' }).patches).toEqual([]);
  const unpack = (q: number[]) => Array.from({ length: q.length / 2 }, (_, i): Pt => [q[2 * i] / 10, q[2 * i + 1] / 10]);
  const parks = world.areas.filter((a: { k: number }) => a.k === 0).map((a: { ring: number[] }) => unpack(a.ring))
    .filter((r: Pt[]) => r.some(p => p[0] > 290 && p[0] < 530 && p[1] > 1250 && p[1] < 2400));
  const roads = world.roads.map((r: { pts: number[]; width: number }) => ({ pts: unpack(r.pts), half: r.width / 2 }))
    .filter((r: { pts: Pt[] }) => r.pts.some(p => p[0] > 150 && p[0] < 650 && p[1] > 1150 && p[1] < 2500));
  const toRoad = (p: Pt) => Math.min(...roads.flatMap(({ pts, half }: { pts: Pt[]; half: number }) => pts.slice(1).map((b, i) => {
    const a = pts[i], dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t) - half;
  })));
  for (const p of [...benches.map(([x, z]): Pt => [x, z]), ...trees]) {
    expect(parks.some((r: Pt[]) => pointInPolygon(p, r))).toBe(true);
    expect(toRoad(p)).toBeGreaterThan(0.5);
  }
  // 樹不種在石板或自行車道上。
  const covers = (p: Pt, rings: Pt[][]) => pointInPolygon(p, rings[0]) && !rings.slice(1).some(h => pointInPolygon(p, h));
  for (const p of trees) expect(patches.some(([, rings]) => covers(p, rings))).toBe(false);
  // 北段、廣場與南段四塊都有鋪面；廣場中央草坪保留。
  for (const [z0, z1] of [[1260, 1660], [1695, 1870], [1886, 2000], [2015, 2126], [2149, 2262], [2275, 2394]])
    expect(patches.some(([kind, rings]) => kind.startsWith('stone') && rings[0].every(p => p[1] > z0 - 3 && p[1] < z1 + 5)), String(z0)).toBe(true);
  expect(patches.some(([, rings]) => covers([350, 1800], rings))).toBe(false);
  // 和人行道重疊的自行車道、廣場環狀步道必須畫在上層，否則會被人行道蓋掉一半。
  for (const [kind, rings, over] of patches)
    if (kind === 'bike' || kind === 'dash' || rings[0].every(p => p[1] > 1690 && p[1] < 1876)) expect(over).toBe(1);
  const f = { furniture: { trees: [] as Pt[], treeKinds: [] as number[] } };
  plantGreenway(meta, p => p[1] < 1500 ? f : null);
  expect(f.furniture.trees.length).toBe(trees.filter(p => p[1] < 1500).length);
  expect(f.furniture.treeKinds.length).toBe(f.furniture.trees.length);
});
