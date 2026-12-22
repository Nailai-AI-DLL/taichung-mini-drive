import * as THREE from 'three';
import { MARKET_ATLAS, MARKET_SHOPS, MARKET_UPSTAIRS, marketRect, type MarketShop, type MarketStyle } from '../world/gen/market-catalog';
import { CITY_SHOPS, CITY_UPSTAIRS } from '../world/gen/city-catalog';
import { drawArt, drawPrice } from './market-art';

const FONT = '"PingFang TC", "Microsoft JhengHei", "Noto Sans TC", sans-serif';
/** edge 為貼字描邊，halo 為最外圈描邊。 */
interface Look { back: string; ink: string; edge?: string; halo?: string; band: string; bandInk: string }
/** 每種燈箱兩組配色，依店家編號輪替。 */
export const MARKET_LOOKS: Record<MarketStyle, readonly [Look, Look]> = {
  white: [
    { back: '#fbf8ee', ink: '#c3141c', band: '#1c4d9c', bandInk: '#ffffff' },
    { back: '#fbf8ee', ink: '#174a9a', band: '#d3222a', bandInk: '#ffffff' },
  ],
  yellow: [
    { back: '#ffd21f', ink: '#c8101a', edge: '#ffffff', halo: '#1d1a18', band: '#b50d14', bandInk: '#fff3b8' },
    { back: '#ffdc3a', ink: '#1d1a18', edge: '#ffffff', halo: '#c8161d', band: '#c8161d', bandInk: '#ffffff' },
  ],
  red: [
    { back: '#b8141b', ink: '#ffe45c', edge: '#3a0305', halo: '#ffffff', band: '#ffd63d', bandInk: '#98090f' },
    { back: '#b3131b', ink: '#ffffff', edge: '#5a0508', band: '#fff6dd', bandInk: '#a50d14' },
  ],
  green: [
    { back: '#0c5f3c', ink: '#ffffff', band: '#ffd83f', bandInk: '#0a4a2f' },
    { back: '#0c5f3c', ink: '#ffe66b', edge: '#06331f', halo: '#ffffff', band: '#ffffff', bandInk: '#0a5636' },
  ],
  blue: [
    { back: '#12469a', ink: '#ffffff', band: '#ffd62e', bandInk: '#0f3576' },
    { back: '#12469a', ink: '#ffe95e', edge: '#081f4a', halo: '#ffffff', band: '#f7f7f2', bandInk: '#12469a' },
  ],
  led: [
    { back: '#120d0c', ink: '#ff8a2b', band: '#2a0f0c', bandInk: '#ff6a5a' },
    { back: '#120d0c', ink: '#ffb347', band: '#0f2416', bandInk: '#6df58d' },
  ],
  canvas: [
    { back: '#e2571a', ink: '#fffdf2', edge: '#6a1405', halo: '#ffd63d', band: '#fff0b5', bandInk: '#a02a08' },
    { back: '#d8354e', ink: '#fffbe8', edge: '#5c0a1c', halo: '#ffffff', band: '#ffe27a', bandInk: '#8a1230' },
  ],
  neon: [
    { back: '#17131f', ink: '#ff86c4', band: '#231a33', bandInk: '#7be7ff' },
    { back: '#151a22', ink: '#8df0ff', band: '#2a1626', bandInk: '#ff9ad0' },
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
  } else if (style !== 'led' && style !== 'neon' && id % 3 === 0) {
    // 少數舊燈箱從上緣往下的水痕，維持低反差。
    c.fillStyle = 'rgba(94,76,44,.10)';
    for (let i = 0; i < 5; i++) c.fillRect((id * 37 + i * 61) % w, 0, 5 + i % 3 * 3, h * (0.12 + 0.05 * i));
  }
}

function frame(c: CanvasRenderingContext2D, look: Look, style: MarketStyle, w: number, h: number) {
  c.lineWidth = 6;
  c.strokeStyle = style === 'led' || style === 'neon' ? '#4a4340' : look.band;
  c.strokeRect(3, 3, w - 6, h - 6);
}

/** 貼滿板面的粗字：外圈、描邊、字身三層。空間不足時整行縮小，不裁字。 */
function write(c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, max: number,
  ink: string, edge?: string, halo?: string, neon = false, turn = 0) {
  c.font = `800 ${size}px ${FONT}`;
  const fit = Math.min(1, max / (c.measureText(text).width + (halo ? size * 0.26 : edge ? size * 0.14 : 0)));
  c.save();
  c.translate(x, y);
  c.rotate(turn);
  c.scale(fit, Math.max(fit, 0.86));
  c.lineJoin = 'round';
  if (halo) {
    c.strokeStyle = halo;
    c.lineWidth = size * 0.29;
    c.strokeText(text, 0, 0);
  }
  if (edge) {
    c.strokeStyle = edge;
    c.lineWidth = size * 0.18;
    c.strokeText(text, 0, 0);
  }
  c.strokeStyle = c.fillStyle = ink;
  if (neon) {
    // 霓虹管：外暈、管身，中心留一條近白的亮線。
    c.shadowColor = ink;
    c.shadowBlur = size * 0.22;
    c.lineWidth = size * 0.1;
    c.strokeText(text, 0, 0);
    c.shadowBlur = 0;
    c.fillText(text, 0, 0);
    c.strokeStyle = '#fff6fb';
    c.lineWidth = size * 0.022;
    c.strokeText(text, 0, 0);
  } else {
    c.lineWidth = size * 0.065;
    c.strokeText(text, 0, 0);
    c.fillText(text, 0, 0);
  }
  c.restore();
}

const atlases = new Map<readonly MarketShop[], THREE.CanvasTexture>();
/** 逢甲與全市招牌圖集，首次建立材質時各排版一次。 */
export const marketAtlas = () => atlas(MARKET_SHOPS, MARKET_UPSTAIRS);
export const cityAtlas = () => atlas(CITY_SHOPS, CITY_UPSTAIRS);

function atlas(shops: readonly MarketShop[], upstairs: readonly MarketShop[]) {
  const done = atlases.get(shops);
  if (done || typeof document === 'undefined') return done ?? null;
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
  const title = (shop: MarketShop, look: Look, text: string, x: number, y: number, size: number, max: number, turn = 0) =>
    write(c, text, x, y, size, max, look.ink, look.edge, look.halo, shop.style === 'neon', turn);
  shops.forEach((shop, id) => {
    const look = marketLook(shop, id);
    const disc = shop.style === 'white' ? undefined : '#fff8e6';
    // 帆布與黃燈箱的手寫感：字交替微傾，仍在同一條中線上。
    const lean = shop.style === 'canvas' || shop.style === 'yellow' ? 0.05 : 0;
    const column = (text: string, y0: number, y1: number) => {
      const chars = [...text], step = (y1 - y0) / chars.length, size = Math.min(112, step * 0.98);
      chars.forEach((ch, i) => title(shop, look, ch, 64, y0 + step * (i + 0.5) + size * 0.04, size, 120, i % 2 ? lean : -lean));
    };
    // 店名直招：字貼滿上方，下方放商品圖，壓一條業種色帶。
    cell(marketRect(id, 'tall'), () => {
      panel(c, look, shop.style, 128, 512, id);
      column(shop.name, 8, 366);
      drawArt(c, shop.art!, 64, 420, 52, disc);
      c.fillStyle = look.band;
      c.fillRect(0, 464, 128, 48);
      write(c, shop.item, 64, 486, 34, 112, look.bandInk);
      frame(c, look, shop.style, 128, 512);
    });
    // 品項直招：上方短句，中間品項大字，下方商品圖與價格。
    cell(marketRect(id, 'item'), () => {
      panel(c, look, shop.style, 128, 512, id);
      c.fillStyle = look.band;
      c.fillRect(0, 0, 128, 48);
      write(c, shop.note.split(' ')[0], 64, 27, 34, 112, look.bandInk);
      column(shop.item, 52, shop.price ? 336 : 384);
      drawArt(c, shop.art!, 64, shop.price ? 392 : 444, 56, disc);
      if (shop.price) drawPrice(c, shop.price, 74, 466, 42, FONT);
      frame(c, look, shop.style, 128, 512);
    });
    // 橫招：一側商品圖，店名貼滿，另有品項短句的色帶。左右、上下依店家輪替。
    cell(marketRect(id, 'wide'), () => {
      panel(c, look, shop.style, 512, 128, id);
      const flip = id % 2 === 1, low = (id >> 1) % 2 === 0;
      c.fillStyle = look.band;
      c.fillRect(0, low ? 88 : 0, 512, 40);
      drawArt(c, shop.art!, flip ? 446 : 66, 64, 60, disc);
      const x = flip ? 194 : 318;
      title(shop, look, shop.name, x, low ? 47 : 84, 80, 366);
      write(c, `${shop.item}　${shop.note}`, x, low ? 106 : 23, 27, 350, look.bandInk);
      if (shop.price && id % 3 === 0) drawPrice(c, shop.price, flip ? 382 : 130, low ? 98 : 30, 30, FONT);
      frame(c, look, shop.style, 512, 128);
    });
  });
  upstairs.forEach((shop, id) => cell(marketRect(id, 'upstairs'), () => {
    const look = marketLook(shop, id);
    panel(c, look, shop.style, 512, 256, id);
    title(shop, look, shop.name, 256, 92, 138, 492);
    c.fillStyle = look.band;
    c.fillRect(0, 176, 512, 80);
    write(c, shop.item, 62, 218, 62, 96, look.bandInk);
    write(c, shop.note, 306, 218, 46, 384, look.bandInk);
    frame(c, look, shop.style, 512, 256);
  }));
  const shared = new THREE.CanvasTexture(canvas);
  shared.colorSpace = THREE.SRGBColorSpace;
  shared.anisotropy = 4;
  atlases.set(shops, shared);
  return shared;
}
