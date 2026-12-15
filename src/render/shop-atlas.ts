import * as THREE from 'three';
import { DISTRICT } from '../world/gen/district';
import { ATLAS_SIZE, SHOPS, SHOP_DISTRICTS, signRect } from '../world/gen/shop-signs';

type Ink = readonly [background: string, text: string, accent: string];
const palettes: Record<number, readonly Ink[]> = {
  [DISTRICT.neutral]: [
    ['#ffdb7f','#3a2018','#bd3824'], ['#15554e','#fffde9','#fbd46e'], ['#1b4171','#f6fcff','#e96849'],
    ['#eff9fc','#0e4665','#18a6b7'], ['#912b22','#fffae5','#f6bf4e'], ['#fdf4dc','#563228','#225c90'],
  ],
  [DISTRICT.seventh]: [
    ['#1a2c37','#fff0c9','#cca368'], ['#f1e8d9','#282324','#a87944'], ['#352739','#ffe7b2','#c79561'],
    ['#163e3b','#fff4de','#cfac71'], ['#272731','#ead6a1','#aa976a'],
  ],
  [DISTRICT.fengjia]: [
    ['#872042','#fff3b0','#6afce1'], ['#fee461','#541228','#dc1e52'], ['#342054','#ffffe9','#ff70b7'],
    ['#073d52','#89ffe7','#ffde63'], ['#a42513','#fffcdc','#ffca45'], ['#4d193d','#ffea8d','#fb6082'],
  ],
  [DISTRICT.shuinan]: [
    ['#ddeae4','#154b44','#2f9283'], ['#1b475a','#f1fcf3','#7cdace'],
    ['#ebf4f9','#254059','#5299b0'], ['#1d4644','#ecfadb','#b9d780'],
  ],
  [DISTRICT.central]: [
    ['#762b24','#ffedb4','#dda551'], ['#183d32','#ffe7a9','#ba913f'], ['#eed2a0','#4b211b','#aa371e'],
    ['#472723','#ffe6ac','#daa755'], ['#21374b','#ffeed1','#c99456'], ['#ffedbc','#861c1b','#ac7133'],
  ],
};

export function signInk(id: number) {
  const palette = palettes[SHOP_DISTRICTS[id]];
  return palette[id % palette.length];
}

// 底板和飾邊共用 512×128 的局部座標。直招只旋轉飾邊，中文字保持直立。
function trim(c: CanvasRenderingContext2D, district: number, accent: string, ink: string) {
  c.strokeStyle = c.fillStyle = accent;
  if (district === DISTRICT.fengjia) {
    // 燈泡列與兩側四角星，底色保留緩衝以免夜裡小字糊成一片。
    for (const side of [-1,1]) {
      for (let x = -231; x <= 231; x += 22) {
        c.fillStyle = (x + 231) % 44 ? ink : accent;
        c.beginPath();
        c.arc(x,side*51,4,0,Math.PI*2);
        c.fill();
      }
      c.fillStyle = accent;
      const x = side * 221;
      c.beginPath();
      c.moveTo(x,-25);
      for (const [u,v] of [[5,-6],[16,0],[5,6],[0,25],[-5,6],[-16,0],[-5,-6]]) c.lineTo(x+u,v);
      c.fill();
    }
  } else if (district === DISTRICT.seventh) {
    // 留白、黃銅線及菱形端飾。
    for (const side of [-1,1]) {
      c.fillRect(-210,side*49-1.5,420,3);
      const x = side * 221;
      c.beginPath();
      c.moveTo(x,-15); c.lineTo(x+7,0); c.lineTo(x,15); c.lineTo(x-7,0);
      c.fill();
    }
  } else if (district === DISTRICT.central) {
    c.lineWidth = 4;
    c.strokeRect(-242,-51,484,102);
    for (const sx of [-1,1]) for (const sy of [-1,1]) {
      c.save();
      c.scale(sx,sy);
      c.beginPath();
      c.moveTo(202,51); c.lineTo(202,20); c.lineTo(228,20); c.lineTo(228,38);
      c.lineTo(215,38); c.lineTo(215,31);
      c.stroke();
      c.restore();
    }
  } else if (district === DISTRICT.shuinan) {
    for (const side of [-1,1]) {
      c.fillRect(217*side-10,-45,20,90);
      c.fillRect(197*side-3,-45,6,90);
    }
  } else {
    c.fillRect(-245,-53,490,8);
    c.fillRect(-245,45,490,8);
    c.fillStyle = ink;
    for (const side of [-1,1]) {
      c.fillRect(side*225-4,-23,8,46);
      c.fillRect(side*211-2,-23,4,46);
    }
  }
}

// Keep every glyph inside the ornamental frame in both atlas orientations.
export function signLayout(id: number) {
  const district = SHOP_DISTRICTS[id];
  const size = district === DISTRICT.seventh ? 72 : district === DISTRICT.fengjia ? 84 : 80;
  const spacing = district === DISTRICT.seventh ? 126 : district === DISTRICT.central ? 105 :
    district === DISTRICT.fengjia ? 96 : 114;
  const step = Math.min(spacing, (378-size)/Math.max(1,SHOPS[id].length-1));
  return { size, step };
}

let shared: THREE.CanvasTexture | undefined;

/** 所有店招只排版一次，共用一張圖集，沿用系統中文字型。 */
export function shopAtlas() {
  if (shared || typeof document === 'undefined') return shared ?? null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS_SIZE;
  const c = canvas.getContext('2d')!;
  SHOPS.forEach((name, id) => {
    const district = SHOP_DISTRICTS[id];
    const [back, ink, accent] = signInk(id);
    const serif = district === DISTRICT.seventh || district === DISTRICT.central;
    const font = serif ? '"Songti TC", "Noto Serif TC", serif' : '"PingFang TC", "Microsoft JhengHei", sans-serif';
    const { size, step } = signLayout(id);
    for (const horizontal of [false, true]) {
      const { x, y, w, h } = signRect(id, horizontal);
      c.fillStyle = back;
      c.fillRect(x, y, w, h);
      c.save();
      c.translate(x+w/2,y+h/2);
      if (!horizontal) c.rotate(Math.PI/2);
      trim(c,district,accent,ink);
      c.restore();
      c.fillStyle = ink;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.font = (district === DISTRICT.seventh ? '700 ' : '800 ') + size + 'px ' + font;
      for (let i = 0; i < name.length; i++) {
        const offset = step * (i - (name.length - 1) / 2);
        c.fillText(name[i], x + w / 2 + (horizontal ? offset : 0), y + h / 2 + (horizontal ? 0 : offset) + 4);
      }
    }
  });
  shared = new THREE.CanvasTexture(canvas);
  shared.colorSpace = THREE.SRGBColorSpace;
  shared.anisotropy = 4;
  return shared;
}
