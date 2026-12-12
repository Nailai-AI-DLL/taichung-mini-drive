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
  expect(districtFacade([-1600, 420], KIND.House, 9, 123, [240,232,211])?.style).toBe(0);
  expect(districtFacade([1930, 2650], KIND.Temple, 9, 123, [240,232,211])).toBeUndefined();
});

it('換區域不會改變種類、種子、店面、建築輪廓或指定外牆色', () => {
  for (const style of Object.values(DISTRICT)) {
    const code = packBuildingCode(KIND.Commercial, true, 245) + style * CODE_DISTRICT;
    expect(unpackBuildingCode(code)).toEqual({kind:KIND.Commercial, shop:true, seed:245});
  }
  const a = new MeshBuilder({wall:true}), b = new MeshBuilder({wall:true});
  const rings: [number,number][][] = [[[2030,2640],[2045,2640],[2045,2650],[2030,2650]]];
  const building = {id:123,t:KIND.House,h:10,s:false,rings};
  extrudeBuilding(a, building);
  extrudeBuilding(b, {...building,col:[200,230,240]});
  expect(a.pos).toEqual(b.pos);
  expect(a.idx).toEqual(b.idx);
  expect(a.wall!.some((u,i) => i%3===1 && u>=CODE_DISTRICT)).toBe(true);
  expect(b.wall!.every((u,i) => i%3!==1 || u<CODE_DISTRICT)).toBe(true);
});
