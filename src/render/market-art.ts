// 夜市招牌上的商品圖。全部以程式繪製，不使用照片或品牌圖樣（docs/decisions/0061）。
import type { MarketArt } from '../world/gen/market-catalog';

type C = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

function ball(c: C, x: number, y: number, r: number, light: string, dark: string) {
  const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, light);
  g.addColorStop(1, dark);
  c.fillStyle = g;
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fill();
}
function blob(c: C, x: number, y: number, rx: number, ry: number, turn: number, fill: string) {
  c.fillStyle = fill;
  c.beginPath();
  c.ellipse(x, y, rx, ry, turn, 0, TAU);
  c.fill();
}
function path(c: C, pts: readonly (readonly [number, number])[], fill?: string, stroke?: string, width = 5) {
  c.beginPath();
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
  c.lineJoin = 'round';
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = width; c.stroke(); }
  if (fill) { c.fillStyle = fill; c.fill(); }
}
function bowl(c: C, soup: string, rim: string) {
  c.fillStyle = rim;
  c.beginPath();
  c.arc(0, 4, 50, 0, Math.PI);
  c.fill();
  c.fillRect(-20, 48, 40, 8);
  blob(c, 0, 4, 52, 21, 0, '#fff7e6');
  blob(c, 0, 5, 45, 16, 0, soup);
}
function cup(c: C, drink: string, pearls: boolean) {
  c.strokeStyle = '#e8364a';
  c.lineWidth = 8;
  c.beginPath();
  c.moveTo(4, -20);
  c.lineTo(20, -60);
  c.stroke();
  path(c, [[-32, -30], [32, -30], [24, 54], [-24, 54]], drink, '#ffffff', 8);
  if (pearls) for (let i = 0; i < 11; i++) ball(c, -17 + (i % 4) * 11 + (i >> 2) * 2, 46 - (i >> 2) * 10, 5.5, '#6b4030', '#1d0d08');
  blob(c, 0, -30, 36, 8, 0, '#fffdf4');
  c.fillStyle = 'rgba(255,255,255,.45)';
  c.fillRect(-21, -16, 7, 54);
}
const SPOTS = [[-26, 14], [0, 20], [27, 13], [-14, -6], [14, -8], [0, -27], [-36, -4], [37, -6]] as const;

const DRAW: Record<MarketArt, (c: C) => void> = {
  cutlet(c) {
    path(c, [[-46, -8], [-32, -40], [2, -48], [36, -38], [50, -4], [40, 28], [8, 40], [-30, 34]], '#d98a2b', '#8f4a10', 7);
    for (let i = 0; i < 46; i++) ball(c, Math.cos(i * 2.4) * Math.sqrt(i) * 6.2, Math.sin(i * 2.4) * Math.sqrt(i) * 5.2 - 4, 5, '#ffd98a', '#c9741c');
    path(c, [[-44, 20], [44, 14], [32, 58], [-32, 58]], '#fff6e2', '#d3222a', 4);
  },
  papaya: c => cup(c, '#ff9d3f', false),
  tea: c => cup(c, '#b9763f', true),
  braised(c) {
    bowl(c, '#5b2a12', '#c3221f');
    blob(c, -22, -4, 14, 10, 0.3, '#8a4a22');
    ball(c, 4, -8, 13, '#fff1d6', '#c79a62');
    path(c, [[18, -18], [40, -10], [34, 8], [14, 2]], '#a8622c', '#5b2a12', 3);
    for (const x of [-34, -6, 26]) blob(c, x, 9, 9, 4, x, '#4f9a3c');
  },
  popcorn(c) {
    path(c, [[-38, 2], [38, 2], [28, 58], [-28, 58]], '#fff3d6', '#c8161d', 6);
    for (const [x, y] of SPOTS) ball(c, x, y - 10, 16, '#ffcf7a', '#a8561a');
    for (const [x, y] of [[-20, -30], [18, -22], [2, 2]]) blob(c, x, y, 12, 6, x, '#2f8a3a');
  },
  soup(c) {
    bowl(c, '#c98a3a', '#1f5fae');
    for (const [x, y] of [[-24, 2], [-4, -4], [16, 0], [30, 8]]) blob(c, x, y, 13, 6, x / 20, '#fbeee0');
    for (const x of [-12, 8, 24]) blob(c, x, 11, 7, 3, x, '#3f9a45');
  },
  sweetball(c) {
    for (const [x, y] of SPOTS) ball(c, x, y + 2, 18, '#ffe08a', '#e08a1c');
    path(c, [[-44, 26], [44, 26], [34, 58], [-34, 58]], '#ffffff', '#8b3fa0', 5);
  },
  noodle(c) {
    bowl(c, '#a63c12', '#262a33');
    c.strokeStyle = '#ffe2a0';
    c.lineWidth = 5;
    for (let i = 0; i < 4; i++) { c.beginPath(); c.arc(-14 + i * 9, 6, 16, Math.PI, TAU); c.stroke(); }
    for (const [x, y] of [[20, -6], [34, 3], [10, 5]]) path(c, [[x - 11, y - 7], [x + 10, y - 8], [x + 12, y + 6], [x - 9, y + 8]], '#7a3216', '#4a1a0a', 3);
    for (const x of [-32, -20]) blob(c, x, 10, 9, 4, x, '#3f9a45');
  },
  pancake(c) {
    ball(c, 0, 4, 48, '#ffdf94', '#cf8426');
    c.strokeStyle = '#a85f18';
    c.lineWidth = 4;
    for (const r of [14, 26, 38]) { c.beginPath(); c.arc(0, 4, r, r, r + 5); c.stroke(); }
    for (let i = 0; i < 14; i++) blob(c, Math.cos(i * 2.4) * (8 + i * 2.5), 4 + Math.sin(i * 2.4) * (8 + i * 2.5), 5, 3, i, '#2f8a3a');
    blob(c, 14, -10, 20, 15, 0.3, '#fffaf0');
    ball(c, 14, -11, 9, '#ffd84a', '#f09a10');
  },
  takoyaki(c) {
    path(c, [[-54, 22], [54, 22], [44, 46], [-44, 46]], '#e9c48a', '#8a5a26', 4);
    for (const [x, y] of [[-32, 12], [0, 14], [32, 12], [-16, -16], [17, -16]]) {
      ball(c, x, y, 20, '#f3b25e', '#8c4413');
      c.strokeStyle = '#4a1a0a';
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(x - 12, y - 4); c.lineTo(x - 4, y - 10); c.lineTo(x + 3, y - 3); c.lineTo(x + 12, y - 9);
      c.stroke();
      blob(c, x, y - 12, 5, 2.5, x, '#4fae4a');
    }
  },
  shirt(c) {
    path(c, [[-20, -44], [20, -44], [54, -22], [40, 4], [28, -4], [28, 50], [-28, 50], [-28, -4], [-40, 4], [-54, -22]], '#f0608c', '#ffffff', 7);
    blob(c, 0, -44, 15, 9, 0, '#ffffff');
  },
  phone(c) {
    path(c, [[-28, -52], [28, -52], [28, 52], [-28, 52]], '#1a1d24', '#ffffff', 8);
    path(c, [[-21, -42], [21, -42], [21, 38], [-21, 38]], '#49b6e8');
    path(c, [[-2, -40], [-10, -8], [4, 0], [-6, 36]], undefined, '#ffffff', 3);
  },
  glasses(c) {
    c.strokeStyle = '#1b1b1f';
    c.lineWidth = 9;
    for (const x of [-28, 28]) { blob(c, x, 0, 22, 19, 0, '#a9d8ef'); c.beginPath(); c.ellipse(x, 0, 23, 20, 0, 0, TAU); c.stroke(); }
    c.beginPath(); c.moveTo(-8, -4); c.lineTo(8, -4); c.stroke();
  },
  shoe(c) {
    path(c, [[-50, -22], [-18, -26], [6, 0], [44, 8], [52, 26], [-50, 26]], '#2a6fd0', '#ffffff', 7);
    path(c, [[-52, 24], [54, 24], [52, 38], [-50, 38]], '#ffffff', '#30333a', 3);
    path(c, [[-30, 14], [-8, -8], [0, 4], [-18, 20]], '#ffd23a');
  },
  plush(c) {
    for (const x of [-26, 26]) ball(c, x, -28, 15, '#ffc27a', '#b86a24');
    ball(c, 0, 2, 42, '#ffd9a0', '#c9782c');
    for (const x of [-15, 15]) blob(c, x, -6, 5, 7, 0, '#24140c');
    blob(c, 0, 14, 16, 12, 0, '#fff0d8');
    blob(c, 0, 9, 6, 4, 0, '#4a2212');
  },
  basket(c) {
    c.strokeStyle = '#ffffff';
    c.lineWidth = 7;
    c.beginPath(); c.arc(0, -10, 28, Math.PI, TAU); c.stroke();
    path(c, [[-46, -12], [46, -12], [34, 44], [-34, 44]], '#e8364a', '#ffffff', 6);
    for (const x of [-20, 0, 20]) path(c, [[x - 3, 0], [x + 3, 0], [x + 3, 34], [x - 3, 34]], '#ffd0d4');
  },
};

/** 以 (x, y) 為中心、r 為半徑畫一張商品圖。disc 為圓底色，省略時直接畫在招牌上。 */
export function drawArt(c: C, art: MarketArt, x: number, y: number, r: number, disc?: string) {
  c.save();
  c.translate(x, y);
  c.scale(r / 64, r / 64);
  if (disc) blob(c, 0, 0, 64, 64, 0, disc);
  DRAW[art](c);
  c.restore();
}
export const MARKET_ARTS = Object.keys(DRAW) as MarketArt[];

/** 價格爆炸貼 */
export function drawPrice(c: C, text: string, x: number, y: number, r: number, font: string) {
  c.save();
  c.translate(x, y);
  c.rotate(-0.12);
  path(c, Array.from({ length: 24 }, (_, i) => {
    const a = (i / 24) * TAU, k = i % 2 ? r * 0.8 : r;
    return [Math.cos(a) * k, Math.sin(a) * k] as const;
  }), '#ffe52e', '#c8161d', r * 0.12);
  c.font = `800 ${r * 0.86}px ${font}`;
  const fit = Math.min(1, (r * 1.35) / c.measureText(text).width);
  c.scale(fit, 1);
  c.fillStyle = c.strokeStyle = '#c1121a';
  c.lineWidth = r * 0.06;
  c.strokeText(text, 0, r * 0.05);
  c.fillText(text, 0, r * 0.05);
  c.restore();
}
