import { expect, it } from 'vitest';
import { KIND } from '../../src/config/buildings';
import {
  addPassages,
  cutPassage,
  cutPortal,
  matchPassages,
  passageHeader,
  passageKey,
  type PassageRule,
} from '../../src/world/gen/front-passage';
import { signature } from '../../src/world/gen/entry-routes';
import type { ShopFront } from '../../src/world/gen/frontage';
import type { Pt } from '../../src/world/gen/geom';
import { MeshBuilder } from '../../src/world/gen/mesh';
import { addShopHeaders } from '../../src/world/gen/shop-signs';

const shop: ShopFront = {
  id: 7,
  roadId: 10,
  a: [0, 0],
  b: [8, 0],
  normal: [0, -1],
  bays: 2,
  depth: 1.75,
  baseY: 1,
  code: 1,
};
const ring: Pt[] = [
  [0, -1],
  [8, -1],
  [8, 0],
  [0, 0],
];
const b = { id: 8, t: KIND.Low, s: false, h: 2.9, rings: [ring] };
const rule: PassageRule = {
  id: 8,
  ring: passageKey(ring),
  cell: '0,0',
  shopCell: '1,0',
  targets: [1, 0].map((bay) => ({ front: signature(shop), bay })),
};

it('只挖臨街的兩道牆，沿法線對準原開間，左右保留支撐', () => {
  const cut = cutPassage(ring, shop, 0)!;
  expect(cut.depth).toBe(1);
  expect(cut.outer.left[0]).toBeCloseTo(1.32);
  expect(cut.outer.right[0]).toBeCloseTo(2.68);
  expect(cut.inner!.left[0]).toBeCloseTo(1.32);
  expect(cut.inner!.right[1]).toBe(0);
  expect(cut.inner!.edge).toBe(2);
  expect(
    cutPassage(
      [
        [0, -1],
        [8, -2],
        [8, 0],
        [0, 0],
      ],
      shop,
      1,
    )?.depth,
  ).toBeCloseTo(1.75);
  for (const bay of [2, -1, 0.5, NaN]) expect(cutPassage(ring, shop, bay)).toBeUndefined();
});

it('不穿越第三道牆、凹角、分離的後牆、外推道路和過窄開間', () => {
  const bad: Pt[][] = [
    [
      [0, -1],
      [8, -1],
      [8, 0],
      [0, 0],
      [0, -0.4],
      [6, -0.4],
      [6, -0.6],
      [0, -0.6],
    ],
    [
      [0, -1],
      [2, -1],
      [8, -1],
      [8, 0],
      [0, 0],
    ],
    [
      [0, -1],
      [8, -1],
      [8, -0.15],
      [0, -0.15],
    ],
    [
      [0, -1],
      [8, -5],
      [8, 0],
      [0, 0],
    ],
    [
      [0, -3],
      [8, -3],
      [8, 0],
      [0, 0],
    ],
    [
      [0, -0.2],
      [8, -0.2],
      [8, 0],
      [0, 0],
    ],
    [...ring].reverse(),
  ];
  for (const poly of bad) expect(cutPassage(poly, shop, 0)).toBeUndefined();
  expect(cutPassage(ring, { ...shop, bays: 4 }, 0)).toBeUndefined();
});

it('店面、附屬物、首層高差、配對與重複開間任一失配時，整棟維持原牆', () => {
  expect(matchPassages(rule, b, ring, 1, [shop])).toHaveLength(2);
  for (const patch of [
    { h: 5.8 },
    { s: true },
    { id: 10 },
    { t: KIND.Temple },
    { rings: [ring, ring] },
    { col: [1, 2, 3] as [number, number, number] },
  ])
    expect(matchPassages(rule, { ...b, ...patch }, ring, 1, [shop])).toBeUndefined();
  for (const shops of [[], [shop, shop], [{ ...shop, bays: 3 }], [{ ...shop, roadId: 11 }], [{ ...shop, baseY: 1.32 }]])
    expect(matchPassages(rule, b, ring, 1, shops)).toBeUndefined();
  expect(matchPassages(rule, b, ring.slice(1), 1, [shop])).toBeUndefined();
  expect(matchPassages({ ...rule, targets: [rule.targets[1], rule.targets[1]] }, b, ring, 1, [shop])).toBeUndefined();
});

it('同一牆上多個孔洞可反序產生，所有三角形繞向與法線相符，遮簷面積與洞口一致', () => {
  const cuts = matchPassages(rule, b, ring, 1, [shop])!;
  const mesh = new MeshBuilder({ wall: true });
  mesh.code = 42;
  const masked = addPassages(mesh, ring, 2.9, [195, 201, 200], cuts);
  expect([...masked.keys()]).toEqual([0, 2]);
  expect(mesh.code).toBe(42);
  let ceiling = 0;
  for (let j = 0; j < mesh.idx.length; j += 3) {
    const [a, b, c] = mesh.idx.slice(j, j + 3).map((i) => 3 * i);
    const delta = (i: number) => mesh.pos.slice(i, i + 3).map((n, k) => n - mesh.pos[a + k]);
    const [x, y, z] = delta(b),
      [u, v, w] = delta(c);
    const area = (y * w - z * v) * mesh.nor[a] + (z * u - x * w) * mesh.nor[a + 1] + (x * v - y * u) * mesh.nor[a + 2];
    expect(area).toBeGreaterThan(1e-6);
    if (mesh.nor[a + 1] === -1) ceiling += area / 2;
  }
  expect(ceiling).toBeCloseTo(2 * 1.36);
});

it('遷移橫招保留原字面、數量及長寬比，遇號誌桿時仍在牆段內偏移', () => {
  const cut = cutPassage(ring, shop, 0)!;
  const h = passageHeader(cut, 1, []);
  expect(h.center[0]).toBeCloseTo(2);
  expect(h.center[1]).toBeCloseTo(-1.025);
  const moved = passageHeader(cut, 1, [{ p: [2.18, -3] }]);
  expect(moved.center[0]).toBeLessThan(2);
  expect(moved.center[0]).toBeGreaterThan(1.5);
  const make = (f: ShopFront) => {
    const m = new MeshBuilder({ wall: true });
    addShopHeaders(m, [f], []);
    return m;
  };
  const a = make(shop),
    c = make({ ...shop, passageHeaders: { 0: moved } });
  expect(c.wall).toEqual(a.wall);
  expect(c.col).toEqual(a.col);
  expect(c.pos.slice(12)).toEqual(a.pos.slice(12));
  expect(c.idx).toEqual(a.idx);
  expect(c.pos[2]).toBeCloseTo(-1.025);
  expect(Math.abs((c.pos[3] - c.pos[0]) / (c.pos[7] - c.pos[1]))).toBeCloseTo(502 / 118);
});

it('12B 共面基座門洞只切開首層臨街外牆，保留上層立面代碼與繞向', () => {
  const podium: Pt[] = [
    [0, 0],
    [8, 0],
    [8, 6],
    [0, 6],
  ];
  const podiumBlock = { id: 99, t: KIND.House, s: true, h: 9.6, rings: [podium] };
  const cut = cutPortal(podium, shop, 0)!;
  expect(cut.portal).toBe(true);
  expect(cut.depth).toBe(0);
  expect(cut.outer.edge).toBe(0);
  expect(cut.outer.left[0]).toBeCloseTo(1.32);
  expect(cut.outer.right[0]).toBeCloseTo(2.68);
  const pRule: PassageRule = {
    id: 99,
    kind: 'portal',
    ring: passageKey(podium),
    cell: '0,0',
    shopCell: '0,0',
    targets: [0, 1].map((bay) => ({ front: signature(shop), bay })),
  };
  const stepped = { ...pRule, stepped: true };
  const lower = matchPassages(stepped, podiumBlock, podium, 2, [shop])!;
  expect(lower[0].outer.head! + 2 - shop.baseY).toBeCloseTo(2.4);
  expect(matchPassages(pRule, podiumBlock, podium, 2, [shop])).toBeUndefined();
  expect(matchPassages(stepped, podiumBlock, podium, 2.3, [shop])).toBeUndefined();
  expect(matchPassages({...stepped, shopCell:'0,1'}, podiumBlock, podium, 2, [shop])).toBeUndefined();
  const cuts = matchPassages(pRule, podiumBlock, podium, 1, [shop])!;
  expect(cuts).toHaveLength(2);
  expect(matchPassages(pRule, { ...podiumBlock, h: 2.9 }, podium, 1, [shop])).toBeUndefined();
  const mesh = new MeshBuilder({ wall: true });
  mesh.code = 42;
  const masked = addPassages(mesh, podium, 9.6, [195, 201, 200], cuts);
  expect([...masked.keys()]).toEqual([0]);
  expect(mesh.code).toBe(42);
  for (let j = 0; j < mesh.idx.length; j += 3) {
    const [a, b, c] = mesh.idx.slice(j, j + 3).map((i) => 3 * i);
    const delta = (i: number) => mesh.pos.slice(i, i + 3).map((n, k) => n - mesh.pos[a + k]);
    const [x, y, z] = delta(b),
      [u, v, w] = delta(c);
    const area = (y * w - z * v) * mesh.nor[a] + (z * u - x * w) * mesh.nor[a + 1] + (x * v - y * u) * mesh.nor[a + 2];
    expect(area).toBeGreaterThan(1e-6);
  }
});
