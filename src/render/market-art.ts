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
  burger(c) {
    c.fillStyle = '#d98a2b';
    c.beginPath(); c.arc(0, -8, 44, Math.PI, TAU); c.fill();
    for (const [x, y] of [[-20, -30], [2, -40], [22, -28], [-2, -22]]) blob(c, x, y, 4, 2.5, 0.4, '#fff1c8');
    path(c, [[-48, -8], [48, -8], [40, 6], [-40, 6]], '#5fae3f');
    path(c, [[-44, 4], [44, 4], [44, 18], [-44, 18]], '#7a3216');
    path(c, [[-46, 2], [46, 2], [20, 14]], '#ffd23a');
    path(c, [[-44, 20], [44, 20], [36, 40], [-36, 40]], '#d98a2b');
  },
  cross(c) {
    path(c, [[-17, -50], [17, -50], [17, -17], [50, -17], [50, 17], [17, 17], [17, 50], [-17, 50], [-17, 17], [-50, 17], [-50, -17], [-17, -17]], '#169a55', '#ffffff', 6);
  },
  scooter(c) {
    for (const x of [-32, 34]) { ball(c, x, 34, 17, '#555b63', '#15171b'); blob(c, x, 34, 7, 7, 0, '#d8dde2'); }
    path(c, [[-50, 6], [-46, -14], [-8, -14], [0, 12], [18, 12], [26, -40], [38, -40], [44, 20], [-34, 26]], '#e0303a', '#ffffff', 5);
    path(c, [[-50, -14], [-6, -14], [-10, -26], [-44, -26]], '#24262b');
    path(c, [[14, -44], [44, -50], [44, -42], [16, -36]], '#24262b');
  },
  bento(c) {
    path(c, [[-54, -34], [54, -34], [54, 38], [-54, 38]], '#7a2318', '#ffffff', 5);
    path(c, [[-46, -26], [4, -26], [4, 30], [-46, 30]], '#fffdf4');
    path(c, [[10, -26], [46, -26], [46, -2], [10, -2]], '#4f9a3c');
    path(c, [[10, 4], [46, 4], [46, 30], [10, 30]], '#f5b93a');
    path(c, [[-42, -14], [-6, -22], [0, 12], [-34, 20]], '#c4701e', '#8f4a10', 3);
  },
  washer(c) {
    path(c, [[-44, -52], [44, -52], [44, 52], [-44, 52]], '#f4f7f9', '#7b8a96', 6);
    ball(c, 0, 12, 31, '#cdefff', '#2f86c4');
    c.strokeStyle = '#7b8a96'; c.lineWidth = 7;
    c.beginPath(); c.arc(0, 12, 31, 0, TAU); c.stroke();
    for (const [x, y, r] of [[-10, 8, 7], [10, 16, 9], [4, -4, 5]]) blob(c, x, y, r, r, 0, '#ffffff');
    blob(c, 28, -38, 6, 6, 0, '#e8364a');
  },
  wrench(c) {
    c.save(); c.rotate(0.75);
    path(c, [[-9, -26], [9, -26], [9, 54], [-9, 54]], '#8b97a3', '#39424b', 5);
    path(c, [[-24, -54], [-10, -50], [-10, -34], [10, -34], [10, -50], [24, -54], [26, -28], [10, -16], [-10, -16], [-26, -28]], '#a9b5c0', '#39424b', 5);
    c.restore(); c.save(); c.rotate(-0.75);
    path(c, [[-7, -20], [7, -20], [7, 54], [-7, 54]], '#d98a2b', '#6b3b10', 4);
    path(c, [[-30, -46], [28, -46], [34, -30], [28, -20], [-30, -20]], '#5b6670', '#2b3138', 5);
    c.restore();
  },
  scissors(c) {
    for (const s of [1, -1]) {
      c.save(); c.scale(s, 1); c.rotate(0.32);
      path(c, [[-5, -56], [6, -50], [7, 14], [-5, 14]], '#dfe6ec', '#4a535c', 4);
      c.strokeStyle = '#e0303a'; c.lineWidth = 9;
      c.beginPath(); c.ellipse(2, 32, 13, 18, 0, 0, TAU); c.stroke();
      c.restore();
    }
    blob(c, 0, 2, 5, 5, 0, '#4a535c');
  },
  bulb(c) {
    ball(c, 0, -12, 38, '#fff7b0', '#f2b41c');
    path(c, [[-16, 24], [16, 24], [12, 50], [-12, 50]], '#8b97a3', '#4a535c', 4);
    c.strokeStyle = '#b36a08'; c.lineWidth = 5;
    c.beginPath(); c.moveTo(-10, 22); c.lineTo(-12, -8); c.lineTo(0, 2); c.lineTo(12, -8); c.lineTo(10, 22); c.stroke();
  },
  fruit(c) {
    ball(c, -22, 16, 30, '#ff9d7a', '#c9201c');
    ball(c, 24, 18, 28, '#ffd27a', '#ef7d10');
    for (const [x, y] of [[-6, -22], [12, -24], [3, -8], [22, -14]]) ball(c, x, y, 11, '#c79af0', '#5b2a96');
    blob(c, -26, -20, 14, 7, -0.6, '#3f9a45');
  },
  pencil(c) {
    c.save(); c.rotate(0.6);
    path(c, [[-12, -50], [12, -50], [12, 30], [0, 56], [-12, 30]], '#ffc527', '#4a3a10', 4);
    path(c, [[-12, 30], [12, 30], [0, 56]], '#f6dcb0');
    path(c, [[-4, 47], [4, 47], [0, 56]], '#24262b');
    path(c, [[-12, -56], [12, -56], [12, -42], [-12, -42]], '#f0608c');
    c.restore();
    path(c, [[-54, 0], [-24, -6], [-18, 42], [-48, 48]], '#3f86d8', '#ffffff', 4);
  },
  bread(c) {
    path(c, [[-44, -8], [-50, -28], [-30, -44], [30, -44], [50, -28], [44, -8], [44, 42], [-44, 42]], '#c9782c', '#8f4a10', 5);
    path(c, [[-34, -10], [-38, -24], [-24, -34], [24, -34], [38, -24], [34, -10], [34, 32], [-34, 32]], '#ffe6b0');
  },
  paw(c) {
    blob(c, 0, 20, 30, 25, 0, '#8a4a22');
    for (const [x, y] of [[-34, -8], [-13, -30], [13, -30], [34, -8]]) blob(c, x, y, 12, 16, x / 90, '#8a4a22');
  },
  heart(c) {
    c.fillStyle = '#e0303a';
    c.beginPath(); c.moveTo(0, 48); c.bezierCurveTo(-80, -6, -40, -66, 0, -26); c.bezierCurveTo(40, -66, 80, -6, 0, 48); c.fill();
    path(c, [[-8, -20], [8, -20], [8, -6], [22, -6], [22, 10], [8, 10], [8, 24], [-8, 24], [-8, 10], [-22, 10], [-22, -6], [-8, -6]], '#ffffff');
  },
  suncake(c) {
    ball(c, 0, 0, 48, '#ffe9b0', '#d9943a');
    c.strokeStyle = 'rgba(160,92,24,.55)'; c.lineWidth = 3;
    for (const r of [38, 28, 18]) { c.beginPath(); c.arc(0, 0, r, 0.3, 5.6); c.stroke(); }
    blob(c, 0, 0, 9, 9, 0, '#c4252a');
  },
  herb(c) {
    c.strokeStyle = '#a8702c'; c.lineWidth = 13; c.lineCap = 'round';
    c.beginPath(); c.moveTo(0, -22); c.lineTo(0, 14); c.moveTo(0, 8); c.lineTo(-24, 46); c.moveTo(0, 8); c.lineTo(22, 48); c.moveTo(0, -8); c.lineTo(-30, 8); c.moveTo(0, -8); c.lineTo(30, 6); c.stroke();
    c.lineCap = 'butt';
    for (const [x, y, a] of [[-16, -38, 0.6], [16, -38, -0.6], [0, -46, 1.57]] as const) blob(c, x, y, 17, 8, a, '#3f8a45');
  },
  cloth(c) {
    for (const [y, f, d] of [[-34, '#d23c50', '#8f1b2e'], [0, '#e9b23c', '#a8741a'], [34, '#3f86c0', '#1f4f80']] as const) {
      path(c, [[-48, y - 14], [40, y - 14], [40, y + 14], [-48, y + 14]], f, '#ffffff', 3);
      ball(c, 42, y, 14, '#fff4d8', d);
    }
  },
  clock(c) {
    ball(c, 0, 0, 50, '#e7bd62', '#8a5a1c');
    blob(c, 0, 0, 39, 39, 0, '#fffdf2');
    c.strokeStyle = '#231a16'; c.lineWidth = 6;
    c.beginPath(); c.moveTo(0, 2); c.lineTo(0, -27); c.moveTo(0, 0); c.lineTo(20, 11); c.stroke();
    for (let i = 0; i < 12; i++) blob(c, Math.sin(i * TAU / 12) * 33, Math.cos(i * TAU / 12) * 33, 2.6, 2.6, 0, '#231a16');
  },
  ring(c) {
    c.strokeStyle = '#d99a1c'; c.lineWidth = 13;
    c.beginPath(); c.arc(0, 16, 32, 0, TAU); c.stroke();
    c.strokeStyle = '#ffe08a'; c.lineWidth = 4;
    c.beginPath(); c.arc(0, 16, 34, 2.4, 4.4); c.stroke();
    path(c, [[-22, -36], [-11, -52], [11, -52], [22, -36], [0, -10]], '#a9e6ff', '#2f7fae', 4);
  },
  teapot(c) {
    c.strokeStyle = '#7a3a1c'; c.lineWidth = 9;
    c.beginPath(); c.arc(38, 6, 17, -1.6, 1.6); c.stroke();
    path(c, [[-34, 12], [-58, -16], [-48, -20], [-26, -4]], '#8f4a26');
    ball(c, 0, 10, 38, '#c97a48', '#6e3218');
    blob(c, 0, -24, 22, 7, 0, '#5b2812');
    ball(c, 0, -34, 7, '#c97a48', '#5b2812');
  },
  meatball(c) {
    bowl(c, '#e2a35a', '#24405f');
    for (const [x, y] of [[-20, -2], [18, 0], [0, -14]]) ball(c, x, y, 18, '#fff0d8', '#c98f5a');
    for (const [x, y] of [[-8, 4], [10, -10], [26, -6]]) blob(c, x, y, 5, 2.5, 0.5, '#3f9a45');
  },
  seal(c) {
    path(c, [[-20, -54], [20, -54], [20, -8], [-20, -8]], '#c9a36a', '#6e4a1c', 4);
    path(c, [[-34, 0], [34, 0], [34, 54], [-34, 54]], '#b5201e');
    c.strokeStyle = '#fff1dc'; c.lineWidth = 5;
    c.strokeRect(-26, 8, 52, 38);
    c.beginPath(); c.moveTo(0, 8); c.lineTo(0, 46); c.moveTo(-26, 27); c.lineTo(26, 27); c.stroke();
  },
  book(c) {
    path(c, [[-52, -30], [-4, -20], [-4, 42], [-52, 32]], '#fff8e4', '#7a2318', 5);
    path(c, [[52, -30], [4, -20], [4, 42], [52, 32]], '#fff8e4', '#7a2318', 5);
    c.strokeStyle = '#7b8a96'; c.lineWidth = 3;
    for (const y of [-10, 2, 14]) { c.beginPath(); c.moveTo(-44, y - 5); c.lineTo(-12, y + 2); c.moveTo(44, y - 5); c.lineTo(12, y + 2); c.stroke(); }
  },
  camera(c) {
    path(c, [[-52, -26], [-24, -26], [-14, -42], [14, -42], [24, -26], [52, -26], [52, 38], [-52, 38]], '#2b2f36', '#d9d3c4', 4);
    ball(c, 0, 6, 26, '#cfd8df', '#4a535c');
    ball(c, 0, 6, 17, '#7fb8e0', '#14283c');
    blob(c, 38, -14, 6, 4, 0, '#ffe08a');
  },
  suit(c) {
    path(c, [[-18, -50], [18, -50], [46, -34], [40, 50], [-40, 50], [-46, -34]], '#2b3b52', '#e9dfc4', 4);
    path(c, [[-16, -50], [16, -50], [0, 8]], '#fffdf4');
    path(c, [[-6, -42], [6, -42], [8, -6], [0, 6], [-8, -6]], '#b5201e');
    for (const y of [20, 34]) blob(c, 0, y, 3.5, 3.5, 0, '#e7bd62');
  },
  cap(c) {
    c.fillStyle = '#2458b0'; c.beginPath(); c.arc(-6, 8, 38, Math.PI, TAU); c.fill();
    path(c, [[-44, 6], [32, 6], [58, 22], [28, 24], [-44, 18]], '#e0303a', '#ffffff', 4);
    ball(c, -6, -30, 5, '#ffffff', '#c8d4e8');
    path(c, [[-16, -16], [6, -16], [6, 0], [-16, 0]], '#ffffff');
  },
  headphone(c) {
    c.strokeStyle = '#24262b'; c.lineWidth = 11;
    c.beginPath(); c.arc(0, 4, 38, Math.PI, TAU); c.stroke();
    for (const x of [-38, 38]) { blob(c, x, 20, 15, 24, 0, '#24262b'); blob(c, x * 0.84, 20, 9, 18, 0, '#e0303a'); }
  },
  printer(c) {
    path(c, [[-30, -50], [30, -50], [30, -10], [-30, -10]], '#ffffff', '#7b8a96', 4);
    path(c, [[-52, -16], [52, -16], [52, 28], [-52, 28]], '#4a5b6c', '#24303a', 4);
    path(c, [[-32, 10], [32, 10], [38, 52], [-38, 52]], '#fffdf4', '#7b8a96', 4);
    for (const y of [24, 36]) path(c, [[-20, y], [20, y], [20, y + 4], [-20, y + 4]], '#7b8a96');
    blob(c, 38, -4, 5, 5, 0, '#5fe08a');
  },
  backpack(c) {
    c.strokeStyle = '#24405f'; c.lineWidth = 8;
    c.beginPath(); c.arc(0, -40, 14, Math.PI, TAU); c.stroke();
    path(c, [[-26, -44], [26, -44], [42, -20], [42, 50], [-42, 50], [-42, -20]], '#2f7fae', '#24405f', 5);
    path(c, [[-28, 10], [28, 10], [28, 42], [-28, 42]], '#ffc527', '#24405f', 4);
    path(c, [[-30, -14], [30, -14], [30, -8], [-30, -8]], '#24405f');
  },
  card(c) {
    for (const [a, f] of [[-0.3, '#3f86d8'], [0, '#ffc527'], [0.3, '#e0303a']] as const) {
      c.save(); c.rotate(a);
      path(c, [[-24, -44], [24, -44], [24, 34], [-24, 34]], f, '#ffffff', 6);
      c.restore();
    }
    ball(c, 8, -6, 14, '#ffffff', '#ffd23a');
  },
  coffee(c) {
    c.strokeStyle = '#6b4630'; c.lineWidth = 8;
    c.beginPath(); c.arc(38, 8, 14, -1.5, 1.5); c.stroke();
    path(c, [[-38, -14], [38, -14], [28, 38], [-28, 38]], '#fffaf0', '#6b4630', 5);
    blob(c, 0, -14, 38, 10, 0, '#6b3c1e');
    path(c, [[-48, 42], [48, 42], [36, 52], [-36, 52]], '#fffaf0', '#6b4630', 4);
    c.lineWidth = 5;
    for (const x of [-14, 12]) { c.beginPath(); c.moveTo(x, -30); c.quadraticCurveTo(x - 9, -40, x, -52); c.stroke(); }
  },
  cake(c) {
    path(c, [[-46, 0], [46, -14], [46, 40], [-46, 40]], '#f6d9a8', '#8a5a34', 4);
    path(c, [[-46, 14], [46, 8], [46, 18], [-46, 24]], '#d8556a');
    path(c, [[-46, 0], [46, -14], [10, -30]], '#fffaf2', '#8a5a34', 4);
    ball(c, 8, -34, 12, '#ff8a8a', '#c4252a');
  },
  flower(c) {
    path(c, [[-4, 6], [4, 6], [4, 56], [-4, 56]], '#4f7f4a');
    blob(c, 17, 38, 16, 7, -0.5, '#5f9458');
    for (let i = 0; i < 6; i++) blob(c, Math.cos(i * TAU / 6) * 22, -16 + Math.sin(i * TAU / 6) * 22, 16, 11, i * TAU / 6, '#e88fa0');
    ball(c, 0, -16, 12, '#ffe59a', '#d99a2c');
  },
  leaf(c) {
    path(c, [[-28, 14], [28, 14], [20, 54], [-20, 54]], '#c97a52', '#7a4428', 4);
    for (const [x, y, a] of [[0, -22, 1.57], [-20, -8, 0.8], [20, -8, -0.8], [-10, -30, 1.2], [12, -32, -1.2]]) blob(c, x, y, 26, 10, a, a > 1.3 ? '#6fae62' : '#4f8f50');
  },
  wine(c) {
    path(c, [[-24, -52], [24, -52], [22, -14], [6, 4], [-6, 4], [-22, -14]], '#f3eee4', '#b99b62', 4);
    path(c, [[-22, -30], [22, -30], [20, -14], [6, 2], [-6, 2], [-20, -14]], '#8a1f30');
    path(c, [[-3, 4], [3, 4], [3, 44], [-3, 44]], '#b99b62');
    blob(c, 0, 48, 24, 6, 0, '#b99b62');
  },
  coin(c) {
    for (const y of [34, 18, 2]) { blob(c, 0, y + 5, 40, 14, 0, '#8a6a2c'); blob(c, 0, y, 40, 14, 0, '#e2bd62'); }
    ball(c, 0, -28, 22, '#ffe9a8', '#c9982c');
  },
  house(c) {
    path(c, [[-20, -50], [20, -50], [20, 50], [-20, 50]], '#e8dcc2', '#8a7038', 4);
    path(c, [[-46, -10], [-20, -10], [-20, 50], [-46, 50]], '#c9b88f', '#8a7038', 4);
    path(c, [[20, -26], [46, -26], [46, 50], [20, 50]], '#d8c9a4', '#8a7038', 4);
    for (const y of [-38, -20, -2, 16]) for (const x of [-11, 3]) path(c, [[x, y], [x + 8, y], [x + 8, y + 9], [x, y + 9]], '#5b6f80');
  },
  gem(c) {
    path(c, [[-30, -34], [30, -34], [50, -10], [0, 46], [-50, -10]], '#bfe6f2', '#4f8ba3', 5);
    path(c, [[-18, -10], [18, -10], [0, 42]], '#eefaff', '#4f8ba3', 3);
    path(c, [[-50, -10], [50, -10], [50, -7], [-50, -7]], '#4f8ba3');
  },
  candle(c) {
    path(c, [[-22, -10], [22, -10], [22, 46], [-22, 46]], '#fff3dc', '#a8875a', 4);
    blob(c, 0, -10, 22, 7, 0, '#ffe4b0');
    blob(c, 0, -34, 10, 19, 0, '#f2a03c');
    blob(c, 0, -29, 5, 11, 0, '#fff2b8');
  },
  cup(c) {
    path(c, [[-34, -30], [34, -30], [28, 44], [-28, 44]], '#d9d3c4', '#6d6658', 4);
    path(c, [[-33, -8], [33, -8], [31, 10], [-31, 10]], '#6d8a92');
    blob(c, 0, -30, 34, 9, 0, '#8a7b62');
  },
  chair(c) {
    for (const x of [-26, 22]) path(c, [[x, 10], [x + 7, 10], [x + 9, 54], [x + 2, 54]], '#7a5230');
    path(c, [[-34, 0], [36, 0], [36, 14], [-34, 14]], '#c99a62', '#7a5230', 4);
    path(c, [[-34, -50], [-24, -50], [-22, 2], [-32, 2]], '#7a5230');
    path(c, [[-28, -48], [30, -44], [30, -20], [-26, -18]], '#c99a62', '#7a5230', 4);
  },
  key(c) {
    c.strokeStyle = '#e7b23c'; c.lineWidth = 12;
    c.beginPath(); c.arc(0, -28, 20, 0, TAU); c.stroke();
    path(c, [[-6, -8], [6, -8], [6, 54], [-6, 54]], '#e7b23c');
    path(c, [[6, 26], [24, 26], [24, 36], [6, 36]], '#e7b23c');
    path(c, [[6, 42], [20, 42], [20, 52], [6, 52]], '#e7b23c');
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
