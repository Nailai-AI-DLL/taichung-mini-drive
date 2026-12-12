import * as THREE from 'three';
import { ATLAS_SIZE, SHOPS, signRect } from '../world/gen/shop-signs';

// 虛構店名。只在瀏覽器首次建立材質時排版，不為各個招牌建立紋理或請求字型。
const inks = [
  ['#134944', '#fff0bb'], ['#fff3d5', '#993323'], ['#9d3227', '#ffefbc'], ['#253653', '#fff8e3'],
  ['#50332b', '#ffdd9b'], ['#e9b746', '#44251f'], ['#bc4027', '#fff9e3'], ['#f7ebc6', '#26372c'],
];
let shared: THREE.CanvasTexture | undefined;

export function shopAtlas() {
  if (shared || typeof document === 'undefined') return shared ?? null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS_SIZE;
  const c = canvas.getContext('2d')!;
  SHOPS.forEach((name, id) => {
    for (const horizontal of [false, true]) {
      const { x, y, w, h } = signRect(id, horizontal);
      const [back, ink] = inks[(id + Math.floor(id / 8) * 3) % inks.length];
      c.fillStyle = back;
      c.fillRect(x, y, w, h);
      c.strokeStyle = ink;
      c.lineWidth = 3;
      c.strokeRect(x + 13, y + 13, w - 26, h - 26);
      c.fillStyle = ink;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      const font = id % 3 === 0 ? '"Songti TC", "Noto Serif TC", serif' : '"PingFang TC", "Microsoft JhengHei", sans-serif';
      c.font = '800 80px ' + font;
      const step = Math.min(120, 408 / name.length);
      for (let i = 0; i < name.length; i++) {
        const offset = step * (i - (name.length - 1) / 2);
        c.fillText(name[i], x + w / 2 + (horizontal ? offset : 0), y + h / 2 + (horizontal ? 0 : offset) + 5);
      }
      for (const side of [-1, 1]) {
        c.beginPath();
        c.arc(x + w / 2 + (horizontal ? 222 * side : 0), y + h / 2 + (horizontal ? 0 : 222 * side), 7, 0, Math.PI * 2);
        c.fill();
      }
    }
  });
  shared = new THREE.CanvasTexture(canvas);
  shared.colorSpace = THREE.SRGBColorSpace;
  shared.anisotropy = 4;
  return shared;
}
