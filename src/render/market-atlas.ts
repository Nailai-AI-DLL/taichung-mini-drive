import * as THREE from 'three';
import { MARKET_ATLAS, MARKET_SHOPS, MARKET_UPSTAIRS, marketRect, type MarketShop, type MarketStyle } from '../world/gen/market-catalog';

const FONT = '"PingFang TC", "Microsoft JhengHei", "Noto Sans TC", sans-serif';
interface Look { back: string; ink: string; edge?: string; band: string; bandInk: string }
/** 每種燈箱兩組配色，依店家編號輪替。 */
export const MARKET_LOOKS: Record<MarketStyle, readonly [Look, Look]> = {
  white: [
    { back: '#fbf8ee', ink: '#c3141c', band: '#1c4d9c', bandInk: '#ffffff' },
    { back: '#fbf8ee', ink: '#174a9a', band: '#d3222a', bandInk: '#ffffff' },
  ],
  yellow: [
    { back: '#ffd21f', ink: '#b50d14', band: '#b50d14', bandInk: '#fff3b8' },
    { back: '#ffdc3a', ink: '#1d1a18', band: '#c8161d', bandInk: '#ffffff' },
  ],
  red: [
    { back: '#b8141b', ink: '#ffe45c', edge: '#5a0508', band: '#ffd63d', bandInk: '#98090f' },
    { back: '#b3131b', ink: '#ffffff', edge: '#5a0508', band: '#fff6dd', bandInk: '#a50d14' },
  ],
  green: [
    { back: '#0c5f3c', ink: '#ffffff', band: '#ffd83f', bandInk: '#0a4a2f' },
    { back: '#0c5f3c', ink: '#ffe66b', band: '#ffffff', bandInk: '#0a5636' },
  ],
  blue: [
    { back: '#12469a', ink: '#ffffff', band: '#ffd62e', bandInk: '#0f3576' },
    { back: '#12469a', ink: '#ffe95e', band: '#f7f7f2', bandInk: '#12469a' },
  ],
  led: [
    { back: '#120d0c', ink: '#ff8a2b', band: '#2a0f0c', bandInk: '#ff6a5a' },
    { back: '#120d0c', ink: '#ffb347', band: '#0f2416', bandInk: '#6df58d' },
  ],
  canvas: [
    { back: '#e2571a', ink: '#fffdf2', edge: '#6a1405', band: '#fff0b5', bandInk: '#a02a08' },
    { back: '#d8354e', ink: '#fffbe8', edge: '#5c0a1c', band: '#ffe27a', bandInk: '#8a1230' },
  ],
};

export const marketLook = (shop: MarketShop, id: number) => MARKET_LOOKS[shop.style][id >> 1 & 1];

/** 燈箱底、鐵框與日曬痕跡。w × h 為該格大小。 */
function panel(c: CanvasRenderingContext2D, look: Look, style: MarketStyle, w: number, h: number, id: number) {
  c.fillStyle = look.back;
  c.fillRect(0, 0, w, h);
  if (style === 'canvas') {
    const g = c.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, 'rgba(255,214,80,.42)');
    g.addColorStop(0.55, 'rgba(255,214,80,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  } else if (style !== 'led' && id % 3 === 0) {
    // 少數舊燈箱從上緣往下的水痕，維持低反差。
    c.fillStyle = 'rgba(94,76,44,.10)';
    for (let i = 0; i < 5; i++) c.fillRect((id * 37 + i * 61) % w, 0, 5 + i % 3 * 3, h * (0.12 + 0.05 * i));
  }
}

function frame(c: CanvasRenderingContext2D, look: Look, style: MarketStyle, w: number, h: number) {
  c.lineWidth = 7;
  c.strokeStyle = style === 'led' ? '#4a4340' : look.band;
  c.strokeRect(6, 6, w - 12, h - 12);
}

/** 粗體字。描邊補足系統字型沒有的招牌粗度；空間不足時整行縮小，不裁字。 */
function write(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, max: number,
  ink: string, edge?: string) {
  c.font = `800 ${size}px ${FONT}`;
  const fit = Math.min(1, max / c.measureText(text).width);
  c.save();
  c.translate(x, y);
  c.scale(fit, Math.max(fit, 0.86));
  c.lineJoin = 'round';
  if (edge) {
    c.strokeStyle = edge;
    c.lineWidth = size * 0.17;
    c.strokeText(text, 0, 0);
  }
  c.strokeStyle = c.fillStyle = ink;
  c.lineWidth = size * 0.045;
  c.strokeText(text, 0, 0);
  c.fillText(text, 0, 0);
  c.restore();
}

let shared: THREE.CanvasTexture | undefined;

/** 逢甲招牌圖集，首次建立材質時排版一次。 */
export function marketAtlas() {
  if (shared || typeof document === 'undefined') return shared ?? null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = MARKET_ATLAS;
  const c = canvas.getContext('2d')!;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const cell = (r: { x: number; y: number; w: number; h: number }, draw: () => void) => {
    c.save();
    c.beginPath();
    c.rect(r.x, r.y, r.w, r.h);
    c.clip();
    c.translate(r.x, r.y);
    draw();
    c.restore();
  };
  MARKET_SHOPS.forEach((shop, id) => {
    const look = marketLook(shop, id);
    for (const kind of ['tall', 'item'] as const) cell(marketRect(id, kind), () => {
      // 直招：字填滿板面。店名版下方加業種色塊，品項版上方加短句。
      const top = kind === 'item';
      const chars = [...(top ? shop.item : shop.name)];
      panel(c, look, shop.style, 128, 512, id);
      const y0 = top ? 82 : 16, room = 512 - 16 - 82, step = room / chars.length;
      const size = Math.min(100, step * 0.97);
      chars.forEach((ch, i) => write(c, ch, 64, y0 + step * (i + 0.5) + size * 0.04, size, 108, look.ink, look.edge));
      c.fillStyle = look.band;
      c.fillRect(0, top ? 0 : 512 - 74, 128, 74);
      write(c, top ? shop.note.split(' ')[0] : shop.item, 64, top ? 41 : 512 - 35, 46, 106, look.bandInk);
      frame(c, look, shop.style, 128, 512);
    });
    cell(marketRect(id, 'wide'), () => {
      // 橫招：店名佔七成，另一側色塊放品項與短句。左右依店家輪替。
      panel(c, look, shop.style, 512, 128, id);
      const flip = id % 2 === 1, box = flip ? 0 : 512 - 142;
      c.fillStyle = look.band;
      c.fillRect(box, 0, 142, 128);
      write(c, shop.item, box + 71, 44, 44, 122, look.bandInk);
      write(c, shop.note, box + 71, 91, 27, 122, look.bandInk);
      write(c, shop.name, flip ? 142 + 185 : 185, 68, 98, 340, look.ink, look.edge);
      frame(c, look, shop.style, 512, 128);
    });
  });
  MARKET_UPSTAIRS.forEach((shop, id) => cell(marketRect(id, 'upstairs'), () => {
    const look = marketLook(shop, id);
    panel(c, look, shop.style, 512, 256, id);
    write(c, shop.name, 256, 92, 122, 468, look.ink, look.edge);
    c.fillStyle = look.band;
    c.fillRect(0, 172, 512, 84);
    write(c, shop.item, 66, 217, 62, 96, look.bandInk);
    write(c, shop.note, 306, 217, 42, 370, look.bandInk);
    frame(c, look, shop.style, 512, 256);
  }));
  shared = new THREE.CanvasTexture(canvas);
  shared.colorSpace = THREE.SRGBColorSpace;
  shared.anisotropy = 4;
  return shared;
}
