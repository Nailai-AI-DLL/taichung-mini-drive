import { describe, expect, it } from 'vitest';
import { at, bounds, conflicts, scooterBay, turnMasks } from '../../tools/research/approach-mark-rules';
import data from '../../src/world/gen/approach-marks.json';

describe('OSM 路口候選', () => {
  it('依 OSM 行向取用標記，反向車道也是駕駛視角的左到右', () => {
    const tags = {
      'turn:lanes:forward': 'left;through|through;right',
      'turn:lanes:backward': 'left|through|right',
    };
    expect(turnMasks(tags, false, true, 2)?.masks).toEqual([3, 6]);
    expect(turnMasks(tags, false, false, 3)?.masks).toEqual([1, 2, 4]);
    expect(turnMasks(tags, false, false, 2)).toBeUndefined();
    expect(turnMasks({ 'turn:lanes': 'right' }, false, true, 1)).toBeUndefined();
    expect(turnMasks({ 'turn:lanes': 'right' }, true, true, 1)?.masks).toEqual([4]);
  });

  it('空白、未知、未支援的複合轉向不縮減成另一種箭頭，車道數矛盾則整組跳過', () => {
    expect(turnMasks({ 'turn:lanes': '|none|slight_right;through|through' }, true, true, 4)?.masks).toEqual([
      0, 0, 0, 2,
    ]);
    expect(turnMasks({ 'turn:lanes': 'through|through', lanes: '3' }, true, true, 2)).toBeUndefined();
  });

  it('不侵占汽車道，也不在禁止機車、有公車或腳踏車專用空間的地方畫示意框', () => {
    const road = { name: '測試路', width: 10.5, highway: 'primary', oneway: true, lanes: 2 };
    const bay = scooterBay(road, {});
    expect(typeof bay).toBe('object');
    if (typeof bay === 'string') throw new Error(bay);
    expect(bay.inner).toBeCloseTo(2.55);
    expect(bay.offset - bay.width / 2).toBeGreaterThan(bay.inner);
    expect(bay.offset + bay.width / 2).toBeLessThan(road.width / 2 - 0.3);
    for (const key of ['motorcycle', 'vehicle', 'motor_vehicle', 'access'])
      expect(scooterBay(road, { [key]: 'no' })).toBe('access');
    for (const key of ['bus:lanes', 'cycleway', 'motorcycle:conditional'])
      expect(scooterBay(road, { [key]: 'designated' })).toBe('specialLane');
    expect(scooterBay({ ...road, width: 10.5, ls: -3 }, {})).toBe('noSlowLane');
    expect(scooterBay({ ...road, highway: 'trunk' }, {})).toBe('outsideMainRoads');
    expect(scooterBay(road, { bridge: 'yes' })).toBe('structureOrJunction');
  });

  it('右手車道向量及外框避讓含斜交、完全包覆、邊緣間距', () => {
    const a = { x: 0, z: 0, dx: 1, dz: 0, width: 2, length: 4 };
    expect(at(a, -2, 3)).toEqual([-2, 3]);
    expect(bounds(a)).toEqual([-2, -1, 2, 1]);
    expect(conflicts(a, { ...a, width: 0.1, length: 1 })).toBe(true);
    expect(conflicts(a, { ...a, z: 2.1 })).toBe(true);
    expect(conflicts(a, { ...a, z: 2.2 })).toBe(false);
    const b = { ...a, dx: Math.SQRT1_2, dz: Math.SQRT1_2, z: 3 };
    expect(conflicts(a, b)).toBe(true);
    expect(conflicts(a, b)).toBe(conflicts(b, a));
  });

  it('實際候選的方向及外框有效，任兩符號都保有間隔', () => {
    expect(data.arrows.length).toBeGreaterThan(0);
    expect(data.boxes.length).toBeGreaterThan(0);
    const symbols = [...data.arrows, ...data.boxes].map((row) => {
      const [osmId, x, z, dx, dz] = row;
      expect(osmId).toBeGreaterThan(0);
      expect(Math.hypot(dx, dz)).toBeCloseTo(1, 5);
      if (row.length === 6) expect([1, 2, 3, 4, 5, 6, 7]).toContain(row[5]);
      else {
        expect(row).toHaveLength(7);
        expect(row[5]).toBeGreaterThanOrEqual(1.65);
        expect(row[6]).toBe(4);
      }
      return { x, z, dx, dz, width: row.length === 6 ? 1.9 : row[5], length: row.length === 6 ? 5 : row[6] };
    });
    expect(symbols.some((a, i) => symbols.some((b, j) => j > i && conflicts(a, b, 0.4)))).toBe(false);
  });
});
