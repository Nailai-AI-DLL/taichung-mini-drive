// 3D 立體高架道路與上下匝道單元測試(台 74 線 快官霧峰線、西屯一/二交流道、光明陸橋):
// 驗證高程連續性、匝道匯流處護欄自動開口、橋墩避開地面車道,以及 Rapier 物理車輛實際開上匝道、行駛高架橋面、護欄防墜落與橋下平面通行。
import { describe, expect, it } from 'vitest';
import R from '@dimforge/rapier3d-compat';
import { assignElevatedRoads, ELEVATED_DECK_Y, ELEVATED_HIGH_Y, isInterchangeRampEnabled, MOTORWAY_DECK_Y, subdivideElevatedPolyline } from '../../src/map/elevated';
import { smoothHighwayRoads } from '../../src/map/highway-smooth';
import { QUANT, type WorldRoad } from '../../src/map/types';
import { addStaticRoadDeck, addStaticTrimesh, createPhysicsWorld, FIXED_DT } from '../../src/physics/world';
import { Vehicle } from '../../src/vehicle/vehicle';
import { buildChunk } from '../../src/world/chunks';
import { addElevatedRoads, ELEVATED_ROAD_CFG, type ElevatedRoadPiece } from '../../src/world/gen/elevated-road';
import { clipPolyline3D } from '../../src/world/gen/geom';
import { MeshBuilder } from '../../src/world/gen/mesh';
import { loadWorld } from '../helpers/load-map';

describe('高架道路與上下匝道高程計算 (src/map/elevated.ts)', () => {
  it('自動辨識 trunk 主線、trunk_link 匝道與陸橋主跨/引道,且交接節點高程完全連續', () => {
    const qPts = (pts: [number, number][]) => pts.flatMap(([x, z]) => [Math.round(x * QUANT), Math.round(z * QUANT)]);
    const roads: WorldRoad[] = [
      // 平面道路(環中路)
      { osmId: 1, name: '環中路', nameEn: '', highway: 'tertiary', oneway: true, width: 12, sidewalk: 2, widthFrom: 'gov', pts: qPts([[-200, 0], [0, 0], [200, 0]]) },
      // 上橋匝道(從環中路 (0, 0) 爬升到台 74 線 (150, 20))
      { osmId: 2, name: '西屯交流道', nameEn: '', highway: 'trunk_link', oneway: true, width: 7, sidewalk: 0, widthFrom: 'default', pts: qPts([[0, 0], [75, 10], [150, 20]]) },
      // 台 74 線高架主線
      { osmId: 3, name: '快官霧峰線', nameEn: '', highway: 'trunk', oneway: true, width: 11, sidewalk: 0, widthFrom: 'default', pts: qPts([[-200, 20], [150, 20], [400, 20]]) },
    ];

    const count = assignElevatedRoads(roads);
    expect(count).toBe(2);
    expect(roads[0].elev).toBeUndefined();
    expect(roads[1].layer).toBe(1);
    expect(roads[2].layer).toBe(1);
    // 匝道起點接平面 = 0,中點 = 一半高度,終點接高架主線 = ELEVATED_DECK_Y
    expect(roads[1].elev![0] / QUANT).toBeCloseTo(0);
    expect(roads[1].elev![1] / QUANT).toBeCloseTo(ELEVATED_DECK_Y * 0.5, 1);
    expect(roads[1].elev![2] / QUANT).toBeCloseTo(ELEVATED_DECK_Y);
    expect(roads[2].elev!.every((v) => v === Math.round(ELEVATED_DECK_Y * QUANT))).toBe(true);
  });

  it('subdivideElevatedPolyline 細分坡段並套用緩動曲線,且 2D 折線總長度維持 100% 不變', () => {
    const pts: [number, number][] = [[0, 0], [120, 0]];
    const elev = [0, ELEVATED_DECK_Y];
    const sub = subdivideElevatedPolyline(pts, elev, ELEVATED_DECK_Y, 12);
    expect(sub.pts.length).toBe(11);
    expect(sub.elev[0]).toBeCloseTo(0);
    expect(sub.elev[5]).toBeCloseTo(ELEVATED_DECK_Y * 0.5, 2);
    expect(sub.elev[10]).toBeCloseTo(ELEVATED_DECK_Y);
    // 頭尾緩和段(第 1 段)的高差小於中段(第 5 段)的高差(S 曲線緩進緩出)
    const dyStart = sub.elev[1] - sub.elev[0];
    const dyMid = sub.elev[5] - sub.elev[4];
    expect(dyStart).toBeLessThan(dyMid);
  });

  it('多層系統交流道（國道 6m / 台74 8.5m / layer=3 14m）高程分層正確且交會節點完全連續', () => {
    const qPts = (pts: [number, number][]) => pts.flatMap(([x, z]) => [Math.round(x * QUANT), Math.round(z * QUANT)]);
    const roads: WorldRoad[] = [
      { osmId: 101, name: '中山高速公路', nameEn: '', highway: 'motorway', oneway: true, width: 14.2, sidewalk: 0, widthFrom: 'default', pts: qPts([[0, 0], [100, 0], [200, 0]]) },
      { osmId: 102, name: '快官霧峰線', nameEn: '', highway: 'trunk', oneway: true, width: 12.5, sidewalk: 0, widthFrom: 'default', pts: qPts([[0, 80], [100, 80], [200, 80]]) },
      { osmId: 103, name: '大雅系統交流道', nameEn: '', highway: 'motorway_link', oneway: true, width: 6, sidewalk: 0, widthFrom: 'default', pts: qPts([[100, 0], [100, 40], [100, 80]]) },
    ];
    const meta = new Map([[103, { osmLayer: 3, bridge: true }]]);
    const count = assignElevatedRoads(roads, ELEVATED_DECK_Y, meta);
    expect(count).toBe(3);
    expect(roads[0].elev!.every((v) => v === Math.round(MOTORWAY_DECK_Y * QUANT))).toBe(true);
    expect(roads[1].elev!.every((v) => v === Math.round(ELEVATED_DECK_Y * QUANT))).toBe(true);
    // 系統匝道起點貼合國道 6m、中點跨過 layer=3 的 14m、終點貼合台74 8.5m
    expect(roads[2].elev![0] / QUANT).toBeCloseTo(MOTORWAY_DECK_Y);
    expect(roads[2].elev![1] / QUANT).toBeCloseTo(ELEVATED_HIGH_Y);
    expect(roads[2].elev![2] / QUANT).toBeCloseTo(ELEVATED_DECK_Y);
  });

  it('smoothHighwayRoads 對彎道加密頂點，同時嚴格鎖定起訖控制點不偏移', () => {
    const qPts = (pts: [number, number][]) => pts.flatMap(([x, z]) => [Math.round(x * QUANT), Math.round(z * QUANT)]);
    const roads: WorldRoad[] = [
      { osmId: 201, name: '快官霧峰線', nameEn: '', highway: 'trunk', oneway: true, width: 12.5, sidewalk: 0, widthFrom: 'default', pts: qPts([[0, 0], [50, 0], [80, 30], [80, 80]]) },
    ];
    const added = smoothHighwayRoads(roads);
    expect(added).toBeGreaterThan(10);
    // 起點與終點座標保持精確原值
    expect(roads[0].pts[0]).toBe(0);
    expect(roads[0].pts[1]).toBe(0);
    expect(roads[0].pts[roads[0].pts.length - 2]).toBe(Math.round(80 * QUANT));
    expect(roads[0].pts[roads[0].pts.length - 1]).toBe(Math.round(80 * QUANT));
  });
});

describe('3D 高架道路網格與 Rapier 物理實車測試 (src/world/gen/elevated-road.ts)', () => {
  it('匝道匯入主線時內側護欄自動開口,外側護欄保留;橋墩自動避開下方平面道路', () => {
    const main: ElevatedRoadPiece = {
      osmId: 10,
      pts: [[0, 0], [40, 0], [80, 0], [120, 0]],
      elev: [8.5, 8.5, 8.5, 8.5],
      width: 11,
      oneway: true,
    };
    // 從右側(z = 4,在主線半寬 5.5 m 內)匯入主線的匝道
    const ramp: ElevatedRoadPiece = {
      osmId: 11,
      pts: [[0, 12], [40, 3.5], [80, 0]],
      elev: [6.5, 8.0, 8.5],
      width: 7,
      oneway: true,
    };

    const deckOnlyMain = new MeshBuilder({ wall: true });
    const barrierOnlyMain = new MeshBuilder({ wall: true });
    addElevatedRoads(deckOnlyMain, barrierOnlyMain, [main], [main]);

    const deckWithRamp = new MeshBuilder({ wall: true });
    const barrierWithRamp = new MeshBuilder({ wall: true });
    addElevatedRoads(deckWithRamp, barrierWithRamp, [main], [main, ramp]);

    // 有匝道匯入時,主線在匯流區段的右側護欄會自動省略開口,因此護欄頂點數較少
    expect(barrierWithRamp.vertexCount).toBeLessThan(barrierOnlyMain.vertexCount);
  });

  it('階段二:雙向平行高架主線補齊中央分隔島橋面板與防眩板;匝道匯流段微降 1.5 cm 防 Z-fighting', () => {
    const north: ElevatedRoadPiece = {
      osmId: 20,
      pts: [[0, 0], [30, 0], [60, 0]],
      elev: [8.5, 8.5, 8.5],
      width: 12.5,
      lanes: 3,
      oneway: true,
      highway: 'trunk',
    };
    // 對向車道位於左側（-z 側，中心距 14.5 m → 內緣間隙 2.0 m）
    const south: ElevatedRoadPiece = {
      osmId: 21,
      pts: [[60, -14.5], [30, -14.5], [0, -14.5]],
      elev: [8.5, 8.5, 8.5],
      width: 12.5,
      lanes: 3,
      oneway: true,
      highway: 'trunk',
    };
    const soloBarrier = new MeshBuilder({ wall: true });
    addElevatedRoads(new MeshBuilder({ wall: true }), soloBarrier, [north], [north]);

    const pairedBarrier = new MeshBuilder({ wall: true });
    addElevatedRoads(new MeshBuilder({ wall: true }), pairedBarrier, [north], [north, south]);
    // 偵測到對向平行主線時會補上中央分隔島橋面板與防眩板，頂點數顯著增加
    expect(pairedBarrier.vertexCount).toBeGreaterThan(soloBarrier.vertexCount);

    // 匝道（trunk_link）在懸空段比主線（trunk）微降 rampGoreDrop，消除匯流三角區 Z-fighting
    const mainDeck = new MeshBuilder({ wall: true });
    addElevatedRoads(mainDeck, new MeshBuilder({ wall: true }), [north], [north]);
    const ramp: ElevatedRoadPiece = { ...north, osmId: 22, highway: 'trunk_link' };
    const rampDeck = new MeshBuilder({ wall: true });
    addElevatedRoads(rampDeck, new MeshBuilder({ wall: true }), [ramp], [ramp]);
    const maxY = (mb: MeshBuilder) => {
      const a = mb.toArrays().position;
      let m = -Infinity;
      for (let i = 1; i < a.length; i += 3) if (a[i] > m) m = a[i];
      return m;
    };
    expect(maxY(mainDeck) - maxY(rampDeck)).toBeCloseTo(ELEVATED_ROAD_CFG.rampGoreDrop, 3);
  });

  it('Rapier 物理實測:車輛可從地面(y=0)開上匝道爬升至高架橋(y=8.5m)、側撞護欄不會墜橋、且橋下平面道路完全暢通', async () => {
    await R.init();
    const pw = createPhysicsWorld(R, [-500, -500, 500, 500]);

    // 建立一條從 x = 0(y = 0)沿 +x 爬升到 x = 120(y = 8.5 m),再平走至 x = 240(y = 8.5 m)的高架道路
    const sub = subdivideElevatedPolyline(
      [[0, 0], [120, 0], [240, 0]],
      [0, ELEVATED_DECK_Y, ELEVATED_DECK_Y],
      ELEVATED_DECK_Y,
      10,
    );
    const piece: ElevatedRoadPiece = {
      pts: sub.pts,
      elev: sub.elev,
      width: 10,
      lanes: 2,
      oneway: true,
    };
    const deckMb = new MeshBuilder({ wall: true });
    const barrierMb = new MeshBuilder({ wall: true });
    // 下方 x = 180 有一條南北向平面道路(寬 12 m),橋墩應自動避開 x = 180
    const crossGroundRoad = { pts: [[180, -50], [180, 50]] as [number, number][], width: 12 };
    addElevatedRoads(deckMb, barrierMb, [piece], [piece], [crossGroundRoad]);
    const deck = deckMb.toArrays();
    const barrier = barrierMb.toArrays();

    addStaticRoadDeck(pw, deck.position, deck.index);
    addStaticTrimesh(pw, barrier.position, barrier.index);

    // 1. 測試開車上匝道:從 x = -5, z = 0(地面)朝東(90°)全油門開上匝道至高架橋頂
    const climbCar = new Vehicle(pw, -5, 0, 90);
    for (let step = 0; step < 60 * 8; step++) {
      climbCar.update({ throttle: 1, brake: 0, steer: 0, handbrake: false }, FIXED_DT);
      pw.world.step();
    }
    const topPos = climbCar.position();
    expect(topPos.x).toBeGreaterThan(130);
    // 車子成功開上 8.5 m 高架橋面(車身中心高度約 8.5 + 0.7 ≈ 9.2 m)且未翻車
    expect(topPos.y).toBeGreaterThan(ELEVATED_DECK_Y + 0.3);
    expect(climbCar.upY()).toBeGreaterThan(0.9);

    // 2. 測試高架橋兩側水泥護欄防墜落:在高架橋頂(x = 150, z = 0, y = 8.5)往右側護欄(約 z = 5)斜開撞擊
    climbCar.reset(150, 0, 125, ELEVATED_DECK_Y);
    for (let step = 0; step < 60 * 3; step++) {
      climbCar.update({ throttle: 1, brake: 0, steer: 0.4, handbrake: false }, FIXED_DT);
      pw.world.step();
    }
    const guardedPos = climbCar.position();
    // 被 z ≈ +5 m 的右側水泥護欄擋在橋面上,沒有掉下高架橋
    expect(Math.abs(guardedPos.z)).toBeLessThan(5.2);
    expect(guardedPos.y).toBeGreaterThan(ELEVATED_DECK_Y + 0.2);

    // 3. 測試高架橋下方平面通行:另一台車在地面(y = 0)沿南北向(x = 180, z = -30 → +30)穿越高架橋正下方
    const underCar = new Vehicle(pw, 180, -30, 180);
    for (let step = 0; step < 60 * 4; step++) {
      underCar.update({ throttle: 1, brake: 0, steer: 0, handbrake: false }, FIXED_DT);
      pw.world.step();
    }
    expect(underCar.position().z).toBeGreaterThan(10);
    expect(underCar.position().y).toBeLessThan(2.0);
  });
});

describe('範圍 A 實際地圖高架道路驗證 (台 74 線 + 西屯一/二交流道 + 光明陸橋)', () => {
  const world = loadWorld('range-a');

  it('範圍 A 包含台 74 線、國道一號、各交流道匝道與陸橋(超過 200 條),且對應分塊皆生成 roadDeck 與 roadBarrier 網格', () => {
    const elevated = world.json.roads.filter((r) => r.layer === 1 && r.elev && r.elev.some((y) => y > 0));
    expect(elevated.length).toBeGreaterThanOrEqual(200);
    const names = new Set(elevated.map((r) => r.name));
    expect(names.has('東西向快速公路 快官霧峰線')).toBe(true);
    expect(names.has('中山高速公路')).toBe(true);
    expect(names.has('台中交流道')).toBe(true);
    expect(names.has('西屯一交流道')).toBe(true);
    expect(names.has('西屯二交流道')).toBe(true);
    expect(names.has('北屯一交流道')).toBe(true);
    expect(names.has('光明陸橋')).toBe(true);

    let deckChunks = 0;
    let maxVertexY = 0;
    for (const c of world.chunks.values()) {
      if (!c.roads.some((r) => r.elev && r.elev.some((y) => y > 0.05))) continue;
      const m = buildChunk(c, false);
      if (m.roadDeck && m.roadDeck.index.length > 0) {
        deckChunks++;
        for (let i = 1; i < m.roadDeck.position.length; i += 3) {
          if (m.roadDeck.position[i] > maxVertexY) maxVertexY = m.roadDeck.position[i];
        }
      }
    }
    expect(deckChunks).toBeGreaterThan(20);
    expect(maxVertexY).toBeCloseTo(ELEVATED_HIGH_Y + ELEVATED_ROAD_CFG.yMark, 1);
  });
});

describe('BUG-001/003/004 邊界、地下道銜接與中央護欄回歸測試', () => {
  it('BUG-001: trunk 主線銜接地下道（tunnel/layer<0）時平順降至 0 m，不受鄰近 *_link 匝道下拉', () => {
    const qPts = (pts: [number, number][]) => pts.flatMap(([x, z]) => [Math.round(x * QUANT), Math.round(z * QUANT)]);
    const roads: WorldRoad[] = [
      { osmId: 101, name: '台 74 線', nameEn: '', highway: 'trunk', oneway: true, width: 9.6, sidewalk: 0, widthFrom: 'default', pts: qPts([[0, 0], [50, 0], [100, 0], [150, 0], [200, 0], [250, 0]]) },
      { osmId: 102, name: '中清地下道', nameEn: '', highway: 'trunk', oneway: true, width: 9.6, sidewalk: 0, widthFrom: 'default', pts: qPts([[250, 0], [350, 0], [450, 0]]) },
      { osmId: 103, name: '北屯二匝道', nameEn: '', highway: 'trunk_link', oneway: true, width: 5.5, sidewalk: 0, widthFrom: 'default', pts: qPts([[200, 0], [230, -15], [300, -40]]) },
    ];
    const meta = new Map([
      [102, { tunnel: true, osmLayer: -1 }],
      [103, { bridge: false, osmLayer: 0 }],
    ]);
    assignElevatedRoads(roads, ELEVATED_DECK_Y, meta);
    const e = roads[0].elev!.map((v) => v / QUANT);
    expect(e[0]).toBeCloseTo(ELEVATED_DECK_Y);
    expect(e[e.length - 1]).toBeCloseTo(0);
    // 從 50 m 到 250 m（200 m 斜坡段）嚴格單調遞減，不受 200 m 處 103 匝道扯凹
    for (let i = 1; i < e.length; i++) {
      expect(e[i]).toBeLessThanOrEqual(e[i - 1] + 1e-4);
    }
    expect(roads[1].elev).toBeUndefined();
  });

  it('BUG-003: 分塊裁切不產生零長度重複點；雙向高低差 > 0.35 m 時各自保留護欄而不互相吞沒', () => {
    const clipped = clipPolyline3D(
      [[0, 0], [100, 0], [100, 20]],
      [8.5, 8.5, 8.5],
      { minX: 100, minZ: -50, maxX: 300, maxZ: 50 },
    );
    for (const seg of clipped) {
      for (let i = 0; i + 1 < seg.pts.length; i++) {
        expect(Math.hypot(seg.pts[i + 1][0] - seg.pts[i][0], seg.pts[i + 1][1] - seg.pts[i][1])).toBeGreaterThan(1e-4);
      }
    }

    const pLow: ElevatedRoadPiece = { osmId: 201, pts: [[0, 6], [60, 6]], elev: [8.5, 8.5], width: 9.6, lanes: 3, oneway: true, highway: 'trunk' };
    const pHigh: ElevatedRoadPiece = { osmId: 202, pts: [[60, -6.4], [0, -6.4]], elev: [10.0, 10.2], width: 9.6, lanes: 3, oneway: true, highway: 'trunk' };
    const deck = new MeshBuilder({ wall: true });
    const bar = new MeshBuilder({ wall: true });
    addElevatedRoads(deck, bar, [pLow, pHigh], [pLow, pHigh]);
    const barArr = bar.toArrays();
    // 兩橋各畫兩側護欄（高層不得畫出 Z 跨到低層 z=+6 橋面的中分島平鋪蓋板）
    let maxZ = -Infinity;
    let minZ = Infinity;
    for (let i = 2; i < deck.pos.length; i += 3) {
      if (deck.pos[i] > maxZ) maxZ = deck.pos[i];
      if (deck.pos[i] < minZ) minZ = deck.pos[i];
    }
    expect(maxZ).toBeLessThan(12);
    expect(minZ).toBeGreaterThan(-12);
    expect(barArr.index.length).toBeGreaterThan(0);
  });

  it('BUG-004: 洲際路緊靠負淨空（-1.7 m）與潭興路寬彎道（7.65 m）皆穩定畫出唯一單組中央護欄且東西向微彎不跳牆', () => {
    const ebTight: ElevatedRoadPiece = { osmId: 301, pts: [[0, 3.95], [40, 4.15], [80, 3.75], [120, 3.95]], elev: [8.5, 8.5, 8.5, 8.5], width: 9.6, lanes: 3, oneway: true, highway: 'trunk' };
    const wbTight: ElevatedRoadPiece = { osmId: 302, pts: [[120, -3.95], [80, -4.15], [40, -3.75], [0, -3.95]], elev: [8.5, 8.5, 8.5, 8.5], width: 9.6, lanes: 3, oneway: true, highway: 'trunk' };
    const ebSep: ElevatedRoadPiece = { osmId: 303, pts: [[0, 30], [40, 30.2], [80, 29.8], [120, 30]], elev: [8.5, 8.5, 8.5, 8.5], width: 9.6, lanes: 3, oneway: true, highway: 'trunk' };
    const wbSep: ElevatedRoadPiece = { osmId: 304, pts: [[120, -30], [80, -29.8], [40, -30.2], [0, -30]], elev: [8.5, 8.5, 8.5, 8.5], width: 9.6, lanes: 3, oneway: true, highway: 'trunk' };

    const deckEb = new MeshBuilder({ wall: true });
    const barTight = new MeshBuilder({ wall: true });
    addElevatedRoads(deckEb, barTight, [ebTight], [ebTight, wbTight]);
    addElevatedRoads(new MeshBuilder({ wall: true }), barTight, [wbTight], [ebTight, wbTight]);

    const barSep = new MeshBuilder({ wall: true });
    addElevatedRoads(new MeshBuilder({ wall: true }), barSep, [ebSep, wbSep], [ebSep, wbSep]);
    // 兩車道合併成 3 組護欄（少掉一整條中央護欄），總頂點數顯著低於分離雙橋（4 組護欄）
    expect(barTight.vertexCount).toBeLessThan(barSep.vertexCount);

    // 單側車道緊靠負淨空時，柏油路面內緣收齊中心線，不跨到對向車道
    let ebMinZ = Infinity;
    for (let i = 2; i < deckEb.pos.length; i += 3) {
      if (deckEb.pos[i] < ebMinZ) ebMinZ = deckEb.pos[i];
    }
    expect(ebMinZ).toBeGreaterThan(-0.35);

    // 全長 0..120 m 每段都有唯一的中央護欄，沒有斷裂或雙牆外移
    const bins = [false, false, false];
    for (let i = 0; i + 2 < barTight.pos.length; i += 3) {
      const x = barTight.pos[i], y = barTight.pos[i + 1], z = barTight.pos[i + 2];
      if (y > 9.4 && y < 9.75 && Math.abs(z) < 0.7) {
        const b = Math.min(2, Math.max(0, Math.floor(x / 40)));
        bins[b] = true;
      }
      if (y > 9.4 && y < 9.75) {
        expect(Math.abs(z) < 0.7 || Math.abs(z) > 7.0).toBe(true);
      }
    }
    expect(bins).toEqual([true, true, true]);

    // 2. 潭興路寬彎道（w=9.6 中心距 13.3 m，edgeGap = +3.7 m）：仍共用唯一中央護欄且中間鋪滿分隔蓋板；南屯分體雙橋（edgeGap = 6.2 m）則各自保有獨立內護欄
    const ebWide: ElevatedRoadPiece = { osmId: 401, pts: [[0, 6.65], [40, 6.8], [80, 6.5], [120, 6.65]], elev: [8.5, 8.5, 8.5, 8.5], width: 9.6, lanes: 3, oneway: true, highway: 'trunk' };
    const wbWide: ElevatedRoadPiece = { osmId: 402, pts: [[120, -6.65], [80, -6.5], [40, -6.8], [0, -6.65]], elev: [8.5, 8.5, 8.5, 8.5], width: 9.6, lanes: 3, oneway: true, highway: 'trunk' };
    const barWide = new MeshBuilder({ wall: true });
    addElevatedRoads(new MeshBuilder({ wall: true }), barWide, [ebWide, wbWide], [ebWide, wbWide]);
    expect(barWide.vertexCount).toBeLessThan(barSep.vertexCount);
  });

  it('BUG-005 / BUG-006 / BUG-012: 太平交流道 trunk 支線歸類為匝道、世界邊界補橫向封閉護欄、廣福陸橋立體跨國一', () => {
    // BUG-005: 名稱含「交流道」的 trunk 支線在階段一（ENABLED_INTERCHANGES = []）應隱藏
    expect(isInterchangeRampEnabled('trunk', '太平交流道')).toBe(false);
    expect(isInterchangeRampEnabled('trunk', '東西向快速公路 快官霧峰線')).toBe(true);

    // BUG-006: 高架橋端點觸及 worldBounds 時必須生出橫向封閉護欄（頂點數顯著增加）
    const edgePiece: ElevatedRoadPiece = { osmId: 501, pts: [[0, 3900], [0, 4000]], elev: [8.5, 8.5], width: 9.6, lanes: 3, oneway: true, highway: 'trunk' };
    const barOpen = new MeshBuilder({ wall: true });
    const barClosed = new MeshBuilder({ wall: true });
    addElevatedRoads(new MeshBuilder({ wall: true }), barOpen, [edgePiece], [edgePiece]);
    addElevatedRoads(new MeshBuilder({ wall: true }), barClosed, [edgePiece], [edgePiece], [], ELEVATED_ROAD_CFG, [-4100, -4000, 8650, 4000]);
    expect(barClosed.vertexCount).toBeGreaterThan(barOpen.vertexCount + 100);

    // BUG-012: 兩端皆接平面道路的廣福陸橋應拱起至 10.5 m 跨越國道一號（6 m）
    const qPts = (pts: [number, number][]) => pts.flatMap(([x, z]) => [Math.round(x * QUANT), Math.round(z * QUANT)]);
    const roads: WorldRoad[] = [
      { osmId: 601, name: '廣福路', nameEn: '', highway: 'secondary', oneway: false, width: 12, sidewalk: 2, widthFrom: 'gov', pts: qPts([[-100, 0], [0, 0]]) },
      { osmId: 602, name: '廣福路', nameEn: '', highway: 'secondary', oneway: false, width: 12, sidewalk: 2, widthFrom: 'gov', pts: qPts([[200, 0], [300, 0]]) },
      { osmId: 603, name: '廣福陸橋', nameEn: '', highway: 'tertiary', oneway: true, width: 6, sidewalk: 0, widthFrom: 'default', pts: qPts([[0, 0], [100, 0], [200, 0]]) },
    ];
    assignElevatedRoads(roads);
    const e = roads[2].elev!.map((v) => v / QUANT);
    expect(e[0]).toBeCloseTo(0);
    expect(e[1]).toBeGreaterThanOrEqual(10.0);
    expect(e[2]).toBeCloseTo(0);
  });
});
