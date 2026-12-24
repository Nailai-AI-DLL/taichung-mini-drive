// 實際人行道(docs/decisions/0065)
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { hexToRgb, PALETTE } from '../../src/config/palette';
import type { WorldJson, WorldRoad } from '../../src/map/types';
import { applyWorldTile, splitWorldIntoTiles, unloadWorldTile } from '../../src/map/tiles';
import { buildChunk, decodeWorld } from '../../src/world/chunks';
import type { Pt } from '../../src/world/gen/geom';
import { markDividers, overlaps, sideProfile, trimToWalks, WalkIndex } from '../../tools/map-build/lib/sidewalks';
import { placeFurniture } from '../../tools/map-build/lib/furniture';
import { generateStreet, lanePlan, type StreetWay } from '../../tools/map-build/lib/street';
import { addRoadCap, addShoulder, GAP_FILL, type Soft } from '../../src/world/gen/walks';
import { MeshBuilder } from '../../src/world/gen/mesh';

const box = (x0: number, z0: number, x1: number, z1: number): Pt[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
const road = (id: number, pts: Pt[], width: number, more: Partial<WorldRoad> = {}): WorldRoad => ({
  osmId: id, name: 'A', nameEn: '', highway: 'primary', oneway: true, width, sidewalk: 4, widthFrom: 'gov',
  pts: pts.flat().map(v => Math.round(v * 10)), ...more,
});
const way = (r: WorldRoad, line: Pt[], nodes: number[]) => ({ id: r.osmId, nodes, line, pieces: [r] });

describe('人行道量測', () => {
  const walks = new WalkIndex([box(0, 7, 100, 10), box(100, 7, 200, 10)]);
  it('往外量到內緣與外緣,接縫不斷開;另一側沒有', () => {
    expect(walks.span([50, 0], [0, 1], 12)).toEqual({ from: 7, to: 10 });
    expect(walks.span([50, 0], [0, -1], 12)).toBeUndefined();
    expect(walks.span([50, 0], [0, 1], 6)).toBeUndefined();
  });
  it('起點已在人行道上就不採用', () => expect(walks.span([50, 8], [0, 1], 12)).toBeUndefined());
  it('右側覆蓋完整、左側是零', () => {
    const line: Pt[] = [[0, 0], [200, 0]];
    expect(sideProfile(walks, line, 12, 1)).toMatchObject({ cover: 1, inner: 7 });
    expect(sideProfile(walks, line, 12, -1).cover).toBe(0);
  });
});

describe('車道讓出實際人行道', () => {
  const walks = new WalkIndex([box(-10, 4, 210, 8)]);
  const line: Pt[] = [[0, 0], [100, 0], [200, 0]];
  it('只收外側,內側路緣不動,側街跟著共用節點移', () => {
    const r = road(1, line, 14), side = road(2, [[100, 0], [100, -60]], 6, { highway: 'residential', name: 'B' });
    const ways = [way(r, line, [1, 2, 3]), way(side, [[100, 0], [100, -60]], [2, 9])];
    const { audit } = trimToWalks(ways, walks, [], () => false);
    expect(audit).toHaveLength(1);
    expect(r.width).toBeCloseTo(11);
    expect(r.pts[3] / 10).toBeCloseTo(-1.5);
    expect(r.pts[3] / 10 + r.width / 2).toBeCloseTo(4);
    expect(r.pts[3] / 10 - r.width / 2).toBeCloseTo(-7);
    expect(side.pts.slice(0, 2)).toEqual([r.pts[2], r.pts[3]]);
  });
  it('車道數夠多時不縮到開不了,排除的路和高架不動', () => {
    const wide = road(1, line, 14, { lanes: 4 });
    trimToWalks([way(wide, line, [1, 2, 3])], walks, [], () => false);
    expect(wide.width).toBeCloseTo(11.2);
    for (const more of [{ elev: [0, 50, 50] }, { highway: 'trunk_link' }]) {
      const r = road(1, line, 14, more);
      trimToWalks([way(r, line, [1, 2, 3])], walks, [], () => false);
      expect(r.width).toBe(14);
    }
    const fixed = road(1, line, 14);
    trimToWalks([way(fixed, line, [1, 2, 3])], walks, [], () => true);
    expect(fixed.width).toBe(14);
  });
  it('不收窄的路所接的節點不移,側街端點照舊', () => {
    const r = road(1, line, 14), side = road(2, [[100, 0], [100, -60]], 6, { highway: 'residential', name: 'B' });
    trimToWalks([way(r, line, [1, 2, 3]), way(side, [[100, 0], [100, -60]], [2, 9])], walks, [], q => q.osmId === 2);
    expect(side.pts.slice(0, 2)).toEqual([1000, 0]);
    expect(r.width).toBeLessThan(14);
  });
  it('路口之間的短段跟著相鄰同名路收', () => {
    const r = road(1, line, 14), bit = road(6, [[200, 0], [212, 0]], 14);
    trimToWalks([way(r, line, [1, 2, 3]), way(bit, [[200, 0], [212, 0]], [3, 4])], walks, [], () => false);
    expect(bit.width).toBe(r.width);
    expect(bit.pts.slice(0, 2)).toEqual(r.pts.slice(4));
  });
  it('短段不縮破車道下限,Y 字合流與接匝道的短段不收', () => {
    const at = (pts: Pt[], o: object, id: number, nodes: number[]) => ({ r: road(id, pts, 14, o), pts, nodes });
    const run = (bitOpt: object, extra: ReturnType<typeof at>[] = [], skip = (_: WorldRoad) => false) => {
      const r = road(1, line, 14, { lanes: 1 }), bit = road(6, [[200, 0], [212, 0]], 14, bitOpt);
      trimToWalks([way(r, line, [1, 2, 3]), way(bit, [[200, 0], [212, 0]], [3, 4]), ...extra.map(e => way(e.r, e.pts, e.nodes))], walks, [], skip);
      return { bit: bit.width, r: r.width };
    };
    const narrow = run({ lanes: 4 });
    expect(narrow.r).toBeLessThan(11.2);
    expect(narrow.bit).toBeCloseTo(11.2);
    const beyond: Pt[] = [[212, 0], [300, 0]];
    expect(run({}, [at(beyond, { oneway: false }, 7, [4, 5])]).bit).toBe(14);
    expect(run({}, [at(beyond, {}, 7, [4, 5])], w => w.osmId === 7).bit).toBe(14);
  });
  it('三成以上長度有人行道就讓開,零星的不算', () => {
    const at = (x: number) => { const r = road(1, line, 14); trimToWalks([way(r, line, [1, 2, 3])], new WalkIndex([box(-10, 4, x, 8)]), [], () => false); return r.width; };
    expect(at(84)).toBeLessThan(12);
    expect(at(40)).toBe(14);
  });
  it('雙向路留得下中線', () => {
    const r = road(1, line, 9, { oneway: false });
    trimToWalks([way(r, line, [1, 2, 3])], new WalkIndex([box(-10, 2.5, 210, 8)]), [], () => false);
    expect(r.width).toBeGreaterThanOrEqual(8);
  });
  it('原本就沒有中線的雙向窄路照樣讓開,不因中線下限卡住', () => {
    const r = road(1, line, 7, { oneway: false, lanes: 1 });
    trimToWalks([way(r, line, [1, 2, 3])], new WalkIndex([box(-10, 2.3, 210, 5)]), [], () => false);
    expect(r.width).toBeCloseTo(5.8, 1);
  });
  it('列出仍壓到人行道的路側與原因', () => {
    const r = road(1, line, 14);
    expect(overlaps([way(r, line, [1, 2, 3])], walks, () => '匝道承接路')).toMatchObject([{ osmId: 1, side: 1, over: 3, why: '匝道承接路' }]);
  });
  it('接到高架的節點不移', () => {
    const r = road(1, line, 14), ramp = road(5, [[200, 0], [300, 0]], 6, { elev: [0, 60] });
    trimToWalks([way(r, line, [1, 2, 3]), way(ramp, [[200, 0], [300, 0]], [3, 4])], walks, [], () => false);
    expect(ramp.pts.slice(0, 2)).toEqual([2000, 0]);
    expect(r.pts.slice(4)).toEqual([2000, 0]);
  });
});

describe('路樹與路燈', () => {
  const r = { id: 1, name: 'A', highway: 'primary', width: 16, sidewalk: 4, lit: true, bridge: false, pts: [[0, 0], [900, 0]] as Pt[] };
  const place = (more: object) => placeFurniture([r], { rings: [], water: [], ...more }, []);
  it('只在實際人行道上推估種樹;路肩側的路燈靠外緣', () => {
    const f = place({ walks: new WalkIndex([box(0, 9, 900, 12)]) });
    expect(f.trees.length).toBeGreaterThan(5);
    expect(f.trees.every(([, z]) => z > 9 && z < 12)).toBe(true);
    expect(f.lights.length).toBeGreaterThan(3);
    for (const { p: [, z] } of f.lights) expect(z > 0 ? z > 9 && z < 12 : z < -11).toBe(true);
  });
  it('分隔島照舊種樹', () => {
    const f = place({ walks: new WalkIndex([]), medians: [{ pts: [[0, -10], [900, -10]], ws: [4, 4] }] });
    expect(f.trees.length).toBeGreaterThan(5);
    expect(f.trees.every(([, z]) => Math.abs(z + 10) < 2)).toBe(true);
  });
  it('沒有資料的地圖兩側都種', () => {
    const f = place({});
    expect(f.trees.some(([, z]) => z > 0) && f.trees.some(([, z]) => z < 0)).toBe(true);
  });
});

it('右側緊鄰同名同向車道才算快慢分隔帶,對向與外側車道不算', () => {
  const east = (id: number, z: number) => road(id, [[0, z], [200, z]], 10);
  const west = road(3, [[200, -12], [0, -12]], 10);
  const all = [east(1, 0), east(2, 12), west];
  const { count, single } = markDividers(all);
  expect(count).toBe(1);
  expect([...single]).toEqual([]);
  expect([...markDividers([east(9, 0)]).single]).toEqual([9]);
  expect(all.map(r => r.div)).toEqual([1, undefined, undefined]);
});

it('沒有人行道的一側才畫邊線', () => {
  const at = (edges: [boolean, boolean]) => lanePlan({ width: 10, oneway: false, sidewalk: 2, lanes: 1, edges }).filter(m => m.c === 0 && !m.d && Math.abs(m.o) > 4.5).map(m => Math.sign(m.o));
  expect(at([true, false])).toEqual([1]);
  expect(at([false, true])).toEqual([-1]);
  expect(at([false, false])).toEqual([]);
});

it('收窄到 7 m 以下的路,停止線與進路口照樣保留', () => {
  const cross = (over: Partial<StreetWay>): StreetWay[] => [
    { id: 1, name: '甲路', highway: 'tertiary', oneway: true, sidewalk: 4, width: 6.68, nodes: [1, 2, 3], line: [[-100, 0], [0, 0], [100, 0]], ...over },
    { id: 2, name: '乙路', highway: 'tertiary', oneway: false, sidewalk: 4, width: 12, nodes: [4, 2, 5], line: [[0, -100], [0, 0], [0, 100]] },
  ];
  const at = (over: Partial<StreetWay>) => generateStreet(cross(over), []).approaches!.filter(a => a.way === 1).length;
  expect(at({ width: 10 })).toBe(1);
  expect(at({ fullWidth: 10 })).toBe(1);
  expect(at({})).toBe(0);
  // 收窄後一條縱向標線都排不出來,停止線也不能跟著消失
  const bare = { edges: [false, false] as [boolean, boolean], lanes: 1 };
  expect(lanePlan({ width: 5.8, oneway: true, sidewalk: 4, ...bare })).toEqual([]);
  expect(at({ ...bare, width: 5.8, fullWidth: 7.2 })).toBe(1);
  // 收窄的是橫交道路時,另一條路的停止線也要留著
  const ways = cross({ width: 10 }); Object.assign(ways[0], { width: 6, fullWidth: 10 });
  expect(generateStreet(ways, []).approaches!.filter(a => a.way === 2)).toHaveLength(2);
});

it('節點微移讓夾角跨過門檻時,路口判斷不變', () => {
  const at = (deg: number): Pt[] => [[0, 0], [100 * Math.cos(deg * Math.PI / 180), 100 * Math.sin(deg * Math.PI / 180)]];
  const stops = (deg: number, base?: number) => generateStreet([
    { id: 1, name: '甲路', highway: 'tertiary', oneway: true, sidewalk: 4, width: 14, nodes: [1, 2], line: [[-100, 0], [0, 0]] },
    { id: 2, name: '甲路', highway: 'tertiary', oneway: true, sidewalk: 4, width: 14, nodes: [2, 3], line: at(deg), ...(base && { baseLine: at(base) }) },
  ], []).approaches!.length;
  expect([stops(31), stops(28), stops(28, 31), stops(31, 28)]).toEqual([1, 0, 1, 0]);
});
it('同一編號的道路只收其中一段時,另一段不帶收窄前寬度', () => {
  const l1: Pt[] = [[0, 0], [100, 0], [200, 0]], l2: Pt[] = [[200, 0], [300, 0], [400, 0]];
  const a = road(1, l1, 14), b = road(1, l2, 7);
  const { widths } = trimToWalks([way(a, l1, [1, 2, 3]), way(b, l2, [3, 4, 5])], new WalkIndex([box(-10, 4, 205, 8)]), [], () => false);
  expect([widths.get(a), widths.has(b)]).toEqual([14, false]);
});

describe('柏油補到人行道邊(0066)', () => {
  const line: Pt[] = [[0, 0], [100, 0]];
  const cover = (m: MeshBuilder, p: Pt) => {
    const { index, position } = m.toArrays();
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map(k => [position[index[i + k] * 3], position[index[i + k] * 3 + 2]]);
      const s = [[a, b], [b, c], [c, a]].map(([u, v]) => (v[0] - u[0]) * (p[1] - u[1]) - (v[1] - u[1]) * (p[0] - u[0]));
      if (s.every(v => v >= 0) || s.every(v => v <= 0)) return true;
    }
    return false;
  };
  const shoulder = (walk: Pt[], soft?: (p: Pt) => Soft) => {
    const m = new MeshBuilder();
    addShoulder(m, line, 10, 2, 0, [0, 0, 0], [walk], true, false, soft);
    return m;
  };
  it('空隙在範圍內就補滿,起訖處不拉長斜邊,太遠或隔著水面就不補', () => {
    const near = shoulder(box(30, 9, 70, 12));
    expect(cover(near, [50, 8.8])).toBe(true);
    expect(cover(near, [28.7, 8.4])).toBe(false);
    expect(cover(near, [50, -7.5])).toBe(false);
    expect(cover(shoulder(box(30, 10.5 + GAP_FILL, 70, 18)), [50, 8])).toBe(false);
    expect(cover(shoulder(box(30, 9, 70, 12), p => (p[1] > 7.5 && p[1] < 8.5 ? 'water' : undefined)), [50, 7.3])).toBe(false);
    const green = shoulder(box(30, 11, 70, 12), p => (p[1] > 9 ? 'green' : undefined));
    expect([cover(green, [50, 8.8]), cover(green, [50, 9.3])]).toEqual([true, false]);
    // 剛過門檻時漸縮,不硬切
    expect(cover(shoulder(box(30, 7.3 + GAP_FILL, 70, 18)), [50, 11])).toBe(true);
  });
  it('轉角的半圓補到人行道為止', () => {
    const m = new MeshBuilder();
    addShoulder(m, line, 10, 2, 0, [0, 0, 0], [box(109, -20, 112, 20)], true, true);
    expect([cover(m, [108.5, 0]), cover(m, [110, 0])]).toEqual([true, false]);
  });
  it('折線轉彎處不留破口', () => {
    const m = new MeshBuilder();
    addShoulder(m, [[0, 0], [50, 0], [50, 50]], 10, 2, 0, [0, 0, 0], [], true, false);
    for (const p of [[55.5, -5.5], [44, 6], [20, 6], [56, 30]] as Pt[]) expect(cover(m, p)).toBe(true);
  });
  it('路面圓頭不蓋掉對面的人行道', () => {
    const m = new MeshBuilder();
    expect(addRoadCap(m, [0, 0], 11, 0, [0, 0, 0], [box(-50, 5, 50, 9)])).toBe(true);
    expect(cover(m, [0, 4.8])).toBe(true);
    expect(cover(m, [0, 6])).toBe(false);
    expect(cover(m, [0, -10])).toBe(true);
    expect(addRoadCap(m, [0, 0], 11, 0, [0, 0, 0], [box(-50, 25, 50, 29)])).toBe(false);
  });
});

describe('畫面', () => {
  const world = (walks?: number[][]): WorldJson => ({
    version: 2,
    meta: { area: 'test', origin: { e: 0, n: 0 }, originLonLat: [0, 0], bounds: [0, 0, 250, 250], chunkSize: 250, osmTimestamp: '', builtAt: '', stats: {}, detailRect: [0, 0, 250, 250] },
    spawn: { x: 0, z: 0, headingDeg: 0, label: '' },
    roads: [road(1, [[10, 100], [240, 100]], 10, { oneway: false })],
    buildings: [], areas: [], waterways: [], landmarks: [], ...(walks && { walks }),
  } as unknown as WorldJson);
  const colors = (w: WorldJson) => {
    const c = [...decodeWorld(w).chunks.values()].find(c => c.roads.length)!;
    const g = buildChunk(c).ground!, out = new Set<string>();
    for (let i = 0; i < g.color.length; i += 3) out.add([0, 1, 2].map(k => Math.round(g.color[i + k])).join());
    return out;
  };
  const raw = (hex: string) => hexToRgb(hex).map(Math.round).join();
  it('沒有資料的地圖維持原樣;有資料但這條路沒有人行道時只有柏油', () => {
    expect(colors(world()).has(raw(PALETTE.sidewalk))).toBe(true);
    const bare = colors(world([]));
    expect(bare.has(raw(PALETTE.sidewalk))).toBe(false);
    expect(bare.has(raw(PALETTE.curb))).toBe(false);
    expect(bare.has(raw(PALETTE.road))).toBe(true);
  });
  it('人行道隨分區載入,重複套用不重複,卸載後清空', () => {
    const w = world([box(20, 105, 200, 108).flat().map(v => v * 10)]);
    const { index, tiles } = splitWorldIntoTiles(w);
    expect(index.walks).toEqual([]);
    const live = decodeWorld(index), tile = [...tiles.values()][0];
    const count = () => [...live.chunks.values()].reduce((n, c) => n + (c.walks?.length ?? 0), 0);
    expect(count()).toBe(0);
    applyWorldTile(live, tile);
    applyWorldTile(live, tile);
    expect(count()).toBe(1);
    unloadWorldTile(live, tile.tx, tile.tz);
    expect(count()).toBe(0);
  });
  it('格線兩側都畫同一段人行道,誰後畫都不會被路肩蓋掉', () => {
    const w = world([box(240, 105, 260, 108).flat().map(v => v * 10)]);
    w.meta.bounds = [0, 0, 500, 250];
    w.roads = [road(1, [[10, 100], [490, 100]], 10, { oneway: false })];
    const { index, tiles } = splitWorldIntoTiles(w);
    const live = decodeWorld(index);
    for (const t of tiles.values()) applyWorldTile(live, t);
    for (const chunks of [decodeWorld(w).chunks, live.chunks]) for (const key of ['0,0', '1,0']) {
      const xs = chunks.get(key)!.walks!.flat().map(p => p[0]);
      expect([Math.min(...xs), Math.max(...xs)]).toEqual([240, 260]);
    }
  });
  it('人行道比路側帶窄時,背後不露出柏油;沒有人行道的一側照鋪', () => {
    const w = world([box(0, 105, 250, 106.5).flat().map(v => v * 10)]);
    w.roads = [road(1, [[10, 100], [240, 100]], 10, { oneway: false })];
    const g = buildChunk([...decodeWorld(w).chunks.values()][0]).ground!;
    const asphalt = raw(PALETTE.road), zs: number[] = [];
    for (let i = 0; i < g.color.length; i += 3) if ([0, 1, 2].map(k => Math.round(g.color[i + k])).join() === asphalt && g.position[i] > 30 && g.position[i] < 220) zs.push(g.position[i + 2]);
    expect(Math.max(...zs)).toBeLessThan(106.5);
    expect(Math.min(...zs)).toBeLessThan(92);
  });
  // 路在 x < 250 的格子到格線為止,路肩圓頭與補滿的部分會伸進鄰格
  const topColor = (g: { index: ArrayLike<number>; position: ArrayLike<number>; color: ArrayLike<number> }, p: Pt) => {
    let out: string | undefined;
    for (let i = 0; i < g.index.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map(k => [g.position[g.index[i + k] * 3], g.position[g.index[i + k] * 3 + 2]]);
      const d = [[a, b], [b, c], [c, a]].map(([u, v]) => (v[0] - u[0]) * (p[1] - u[1]) - (v[1] - u[1]) * (p[0] - u[0]));
      if (d.every(v => v >= 0) || d.every(v => v <= 0)) out = [0, 1, 2].map(k => Math.round(g.color[g.index[i] * 3 + k])).join();
    }
    return out;
  };
  it('柏油不越過格線蓋掉鄰格的水面和公園,整圖與分區載入一致', () => {
    // 南北向的路離格線 x = 250 只有 9 m,人行道在格線另一側
    const build = (extra: object) => {
      const w = world([box(257, 0, 260, 250).flat().map(v => v * 10)]);
      w.meta.bounds = [0, 0, 500, 250];
      w.roads = [road(1, [[241, 10], [241, 240]], 10, { oneway: false })];
      Object.assign(w, extra);
      const { index, tiles } = splitWorldIntoTiles(w), live = decodeWorld(index);
      for (const t of tiles.values()) applyWorldTile(live, t);
      return [decodeWorld(w), live].map(d => buildChunk(d.chunks.get('0,0')!).ground!);
    };
    const asphalt = raw(PALETTE.road);
    for (const g of build({})) expect(topColor(g, [254, 120])).toBe(asphalt);
    for (const g of build({ waterways: [{ pts: [2540, 0, 2540, 2500], w: 3, kind: 'canal' }] })) expect(topColor(g, [254, 120])).toBeUndefined();
    for (const g of build({ areas: [{ ring: box(253, 0, 256, 250).flat().map(v => v * 10), k: 0 }] })) {
      expect(topColor(g, [254, 120])).toBeUndefined();
      expect(topColor(g, [252, 120])).toBe(asphalt);
    }
  });
  it('遊戲生成的路面圓頭不蓋掉 T 字路口對面的人行道', () => {
    const w = world([box(80, 106, 120, 112).flat().map(v => v * 10)]);
    w.roads = [road(1, [[10, 100], [240, 100]], 10, { oneway: false }), road(2, [[100, 20], [100, 100]], 22, { oneway: false })];
    const g = buildChunk([...decodeWorld(w).chunks.values()][0]).roadSurface!;
    expect([topColor(g, [100, 104]) !== undefined, topColor(g, [100, 108])]).toEqual([true, undefined]);
  });
  it('相接兩筆之間不畫路緣', () => {
    const curbs = (walks: Pt[][]) => {
      const g = buildChunk([...decodeWorld(world(walks.map(r => r.flat().map(v => v * 10)))).chunks.values()][0]).ground!;
      const curb = raw(PALETTE.curb), xs: number[] = [];
      for (let i = 0; i < g.color.length; i += 3) if ([0, 1, 2].map(k => Math.round(g.color[i + k])).join() === curb) xs.push(g.position[i]);
      return xs.filter(x => x > 99 && x < 101).length;
    };
    expect(curbs([box(50, 105, 100, 108)])).toBeGreaterThan(4);
    expect(curbs([box(50, 105, 100, 108), box(100, 105, 150, 108)])).toBeLessThanOrEqual(8);
  });
  it('有實際人行道就畫鋪面和路緣', () => {
    const c = colors(world([box(20, 105, 200, 108).flat().map(v => v * 10)]));
    expect(c.has(raw(PALETTE.sidewalk)) && c.has(raw(PALETTE.curb))).toBe(true);
  });
});

const file = 'public/map/range-a/world.json';
describe.skipIf(!existsSync(file))('台中地圖', () => {
  const w = JSON.parse(readFileSync(file, 'utf8')) as WorldJson;
  const walks = new WalkIndex((w.walks ?? []).map(r => { const p: Pt[] = []; for (let i = 0; i < r.length; i += 2) p.push([r[i] / 10, r[i + 1] / 10]); return p; }));
  it('臺灣大道與文心路的外側車道不再壓到人行道 1 m 以上', () => {
    let over = 0, all = 0;
    for (const r of w.roads) {
      if (!/^(臺灣大道[二三]段|文心路[一二三]段)$/.test(r.name) || !r.oneway || r.elev || r.pts.length < 4) continue;
      const pts: Pt[] = [];
      for (let i = 0; i < r.pts.length; i += 2) pts.push([r.pts[i] / 10, r.pts[i + 1] / 10]);
      const s = sideProfile(walks, pts, r.width, 1);
      if (s.cover < 0.5 || s.samples < 3) continue;
      all++;
      // 已縮到車道數下限的路段不再縮
      if (r.width / 2 - s.inner > 1 && r.width > (r.lanes ?? 1) * 2.8 + 0.05) over++;
    }
    expect(all).toBeGreaterThan(30);
    expect(over / all).toBeLessThan(0.1);
  });
});
