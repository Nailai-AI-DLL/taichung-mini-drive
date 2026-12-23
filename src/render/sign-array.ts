// 全部招牌合成一張陣列貼圖（docs/decisions/0064）。每套 2048² 占一層，材質只用一個取樣器，
// 不受每個材質 16 張貼圖的上限限制。
import * as THREE from 'three';
import { MARKET_ATLAS, SIGN_SETS } from '../world/gen/market-catalog';
import { drawSignSet } from './market-atlas';
import { drawShopSigns } from './shop-atlas';

const DEPTH = SIGN_SETS.length + 1;
let shared: THREE.DataArrayTexture | undefined;

function draw() {
  const layer = MARKET_ATLAS * MARKET_ATLAS * 4;
  const data = new Uint8Array(layer * DEPTH);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = MARKET_ATLAS;
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  for (let i = 0; i < DEPTH; i++) {
    c.reset();
    c.fillStyle = '#000';
    c.fillRect(0, 0, MARKET_ATLAS, MARKET_ATLAS);
    if (i) drawSignSet(c, SIGN_SETS[i - 1]);
    else drawShopSigns(c);
    data.set(c.getImageData(0, 0, MARKET_ATLAS, MARKET_ATLAS).data, i * layer);
  }
  canvas.width = canvas.height = 0;
  return data;
}

/** 首次上傳時才排版，上傳後釋放記憶體中的像素。繪圖環境重建時會再排版一次。 */
export function signArray() {
  if (shared || typeof document === 'undefined') return shared ?? null;
  let pixels: Uint8Array | undefined;
  shared = new THREE.DataArrayTexture(null, MARKET_ATLAS, MARKET_ATLAS, DEPTH);
  Object.defineProperty(shared.image, 'data', { get: () => (pixels ??= draw()), configurable: true });
  shared.onUpdate = () => { pixels = undefined; };
  shared.colorSpace = THREE.SRGBColorSpace;
  shared.magFilter = THREE.LinearFilter;
  shared.minFilter = THREE.LinearMipmapLinearFilter;
  shared.generateMipmaps = true;
  shared.needsUpdate = true;
  return shared;
}
