import { addRoofProps, type RoofPropColors } from '../../src/world/gen/roof-props';
import { ROOF_BOX_H } from '../../src/config/buildings';
import { it, expect } from 'vitest';
import { KIND } from '../../src/config/buildings';
import { DISTRICT, districtAt, districtFacade } from '../../src/world/gen/district';
import { CODE_DISTRICT, packBuildingCode, unpackBuildingCode } from '../../src/world/gen/mesh';
import { extrudeBuilding } from '../../src/world/chunks';
import { MeshBuilder } from '../../src/world/gen/mesh';

it('區域核心、漸變與中性地帶', () => {
  expect(districtAt([-1600, 430])?.zone.id).toBe(DISTRICT.seventh);
  expect(districtAt([-1500, -1240])?.zone.id).toBe(DISTRICT.fengjia);
  expect(districtAt([-400, -2800])?.zone.id).toBe(DISTRICT.shuinan);
  expect(districtAt([1930, 2650])?.zone.id).toBe(DISTRICT.central);
  expect(districtAt([2850, 2730])?.weight).toBeLessThan(1);
  expect(districtAt([5700, 2450])).toBeUndefined();
  expect(districtFacade([-1600, 420], KIND.House, 9, 123, [240, 232, 211])?.style).toBe(0);
  expect(districtFacade([1930, 2650], KIND.Temple, 9, 123, [240, 232, 211])).toBeUndefined();
});

it('換區域不會改變種類、種子、店面、建築輪廓或指定外牆色', () => {
  for (const style of Object.values(DISTRICT)) {
    const code = packBuildingCode(KIND.Commercial, true, 245) + style * CODE_DISTRICT;
    expect(unpackBuildingCode(code)).toEqual({ kind: KIND.Commercial, shop: true, seed: 245 });
  }
  const a = new MeshBuilder({ wall: true }),
    b = new MeshBuilder({ wall: true });
  const rings: [number, number][][] = [
    [
      [2030, 2640],
      [2045, 2640],
      [2045, 2650],
      [2030, 2650],
    ],
  ];
  const building = { id: 123, t: KIND.House, h: 10, s: false, rings };
  extrudeBuilding(a, building);
  extrudeBuilding(b, { ...building, col: [200, 230, 240] });
  expect(a.pos).toEqual(b.pos);
  expect(a.idx).toEqual(b.idx);
  expect(a.wall!.some((u, i) => i % 3 === 1 && u >= CODE_DISTRICT)).toBe(true);
  expect(b.wall!.every((u, i) => i % 3 !== 1 || u < CODE_DISTRICT)).toBe(true);
});

it('區外一般住宅和區域外緣沒有明顯色階，低樓與高樓保留不同材質', () => {
  const base: [number, number, number] = [220, 184, 164];
  const at = (x: number, kind: 0 | 1 | 2 | 3, h: number) => districtFacade([x, 2730], kind, h, 7021, base);
  expect(at(3069.99, KIND.House, 10)).toEqual(at(3070, KIND.House, 10));
  expect(at(3070, KIND.Commercial, 55)).toBeUndefined();
  expect(at(3070, KIND.House, 10)?.color).not.toEqual(base);
  expect(at(2070, KIND.House, 10)?.color).not.toEqual(at(2070, KIND.Apartment, 40)?.color);
  expect(districtFacade([-1700, 540], KIND.Apartment, 38, 7021, base)?.style).toBe(DISTRICT.seventh);
  expect(districtFacade([-1700, 540], KIND.House, 10, 7021, base)?.style).toBe(DISTRICT.neutral);
});

it('高樓設備罩在屋面內且不超原屋突，窄屋面與其他街區仍採原配置', () => {
  const colors = {
    wall: [125, 139, 155],
    shed: [[180, 188, 190]],
    roof: [167, 171, 178],
    tank: [235, 235, 232],
  } as RoofPropColors;
  function draw(w: number, style: number) {
    const mb = new MeshBuilder({ wall: true });
    addRoofProps(
      mb,
      {
        ring: [
          [0, 0],
          [35, 0],
          [35, w],
          [0, w],
        ],
        y: 48,
      },
      KIND.Apartment,
      15,
      15,
      colors,
      style,
    );
    return mb;
  }
  const metal = draw(23, DISTRICT.seventh);
  expect(metal.idx.length / 3).toBe(42);
  expect(metal.pos).not.toEqual(draw(23, DISTRICT.neutral).pos);
  expect(draw(8, DISTRICT.seventh).pos).toEqual(draw(8, DISTRICT.neutral).pos);
  for (let i = 0; i < metal.pos.length; i += 3) {
    const [x, y, z] = metal.pos.slice(i, i + 3);
    expect(x > 0 && x < 35 && z > 0 && z < 23 && y >= 48 && y <= 48 + ROOF_BOX_H).toBe(true);
  }
});
