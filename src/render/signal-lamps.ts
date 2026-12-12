// 號誌燈面沿用合併的建築網格。切換燈色才改六個八邊形的頂點色與夜間發光代碼。
import { Color, type BufferAttribute, type Mesh, type Object3D } from 'three';
import { PALETTE } from '../config/palette';
import type { SignalPainter } from '../traffic/signals';
import type { FurnitureMeshes } from '../world/chunks';
import { PLAIN_CODE } from '../world/gen/extrude';
import { LENS_VERTICES } from '../world/gen/furniture';
import { GLOW_CODE } from '../world/gen/mesh';

const lamps = PALETTE.signalLamps.map((hex) => new Color(hex));
const index = { red: 0, yellow: 1, green: 2 };

function update(attribute: BufferAttribute, start: number) {
  // 視錐外的幾何暫時不會上傳，同一燈面的待上傳範圍只保留一個。
  if (!attribute.updateRanges.some((r) => r.start === start)) attribute.addUpdateRange(start, 6 * LENS_VERTICES * 3);
  attribute.needsUpdate = true;
}

/** 兩段式串流的第二段將傢俱接在建築與橋面之後。以合併後實際長度找出這批燈片的位置。 */
export function signalPainter(objects: Object3D[], f: FurnitureMeshes): SignalPainter | undefined {
  const starts = f.signalStarts;
  const mesh = objects.find((o) => o.userData.solid) as Mesh | undefined;
  if (!mesh || !starts) return;
  const color = mesh.geometry.getAttribute('color') as BufferAttribute;
  const wall = mesh.geometry.getAttribute('aWall') as BufferAttribute;
  const base = color.count - f.furniture.position.length / 3;
  return (i, light) => {
    const start = base + starts[i];
    for (let lens = 0; lens < 6; lens++) {
      const rgb = lamps[lens % 3];
      const on = lens % 3 === index[light];
      const gain = on ? 1 : 0.055;
      for (let j = 0; j < LENS_VERTICES; j++) {
        const v = start + lens * LENS_VERTICES + j;
        color.setXYZ(v, rgb.r * gain, rgb.g * gain, rgb.b * gain);
        wall.setY(v, on ? GLOW_CODE : PLAIN_CODE);
      }
    }
    update(color, start * 3);
    update(wall, start * 3);
  };
}
