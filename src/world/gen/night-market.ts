// 旱溪夜市（docs/decisions/0064）。場地取自 OSM 的夜市範圍中目前沒有建築的空地，
// 攤位排列、走道與燈具為美術推估，不對應真實攤位。白天只留棚架，入夜才擺出攤車與燈籠。
import { PLAIN_CODE } from './extrude';
import { addBox, quad } from './furniture';
import { hash32, type Pt } from './geom';
import { NIGHT_MARKET_SIGN } from './area-catalog';
import { marketFace } from './market-catalog';
import { addCart, addTent, CART_DEPTH, CART_LEN, TENT_FRONT, TENT_TOP, type Cart } from './market-stalls';
import { GLOW_CODE, type MeshBuilder } from './mesh';

type Rgb = [number, number, number];
/** 旱溪東路一段。這條路在格內才有夜市，換地圖時不會憑空出現。 */
const WAY_NAME = '旱溪東路一段';
const CELL = '16,14';
/** 場地範圍 [最小 x, 最大 x, 最小 z, 最大 z]，避開西側行道樹、東側房屋與南北道路。 */
export const MARKET_SITE = { x0: 4127, x1: 4177, z0: 3553, z1: 3625 } as const;
/** 背對背兩排攤位一組，走道淨寬 7.5 至 9.5 m，車子可以慢慢開過。 */
const ROWS = [3562, 3577, 3592, 3607, 3620];
const PITCH = 3.1, BACK = 1.9;
const FOOD = [0, 1, 3, 5, 7, 9, 11, 14, 15, 10, 13], GAME = 10;
const COLORS: readonly (readonly [Rgb, Rgb])[] = [
  [[196, 44, 38], [240, 236, 224]], [[232, 168, 40], [196, 44, 38]], [[40, 116, 92], [240, 236, 224]], [[44, 92, 168], [232, 190, 60]],
];
const POLE: Rgb = [150, 156, 160], RED: Rgb = [186, 38, 30], GOLD: Rgb = [246, 196, 74], LAMP: Rgb = [250, 250, 240];

export const hasNightMarket = (c: { key: string; roads: readonly { name?: string }[] }) => c.key === CELL && c.roads.some(r => r.name === WAY_NAME);

/** 攤位位置。畫面與碰撞共用。 */
export const NIGHT_STALLS: readonly Cart[] = ROWS.flatMap((z, row) => [1, -1].flatMap((side) => {
  const out: Cart[] = [];
  for (let i = 0, x = MARKET_SITE.x0 + 2; x < MARKET_SITE.x1 - 1.5; i++, x += PITCH) {
    if (i === 8) continue; // 每排中間留一條橫向通道
    const seed = hash32(row * 977 + i * 31 + (side > 0 ? 0 : 7));
    out.push({ p: [x, z + side * BACK], n: [0, side], shop: seed % 7 === 0 ? GAME : FOOD[(i * 4 + row * 3 + (side > 0 ? 0 : 5)) % FOOD.length], seed, back: 0.6, roof: 0 });
  }
  return out;
}));
/** 高桿投光燈 */
export const FLOOD_POLES: readonly Pt[] = [[4129, 3569.5], [4152, 3569.5], [4175, 3569.5], [4129, 3599.5], [4152, 3599.5], [4175, 3599.5]];
/** 入口門架的兩支柱子，朝向旱溪東路 */
const GATE: readonly [Pt, Pt] = [[4125.5, 3580], [4125.5, 3589]];
const FLAGS: readonly Pt[] = Array.from({ length: 9 }, (_, i): Pt => [4125.6, 3556 + i * 8.2]).filter(p => p[1] < 3578 || p[1] > 3591);
export const MARKET_POSTS: readonly Pt[] = [...FLOOD_POLES, ...GATE, ...FLAGS];

/** 白天也看得到的部分：棚架、燈桿、門架、旗幟與未點亮的燈籠。 */
export function addMarketFrames(m: MeshBuilder) {
  const code = m.code, X: Pt = [1, 0];
  m.code = PLAIN_CODE;
  const half = 1.32;
  for (const { p, n } of NIGHT_STALLS) {
    const mid = p[1] + n[1] * (CART_DEPTH / 2 + TENT_FRONT - half);
    for (const u of [-half, half]) for (const v of [-half, half]) addBox(m, [p[0] + u, mid + v], X, 0.03, 0.03, 0, 2.62, POLE, false);
    for (const v of [-half, half]) addBox(m, [p[0], mid + v], X, half, 0.025, 2.57, 2.62, POLE);
    for (const u of [-half, half]) addBox(m, [p[0] + u, mid], [0, 1], half, 0.025, 2.57, 2.62, POLE);
    // 白天攤位是空的，只在攤台位置留兩層橫桿，看得出不能穿過。範圍小於攤車，夜裡被攤車蓋住。
    const a = CART_LEN / 2 - 0.12, d = CART_DEPTH / 2 - 0.16;
    for (const y of [0.4, 0.78]) {
      for (const v of [-d, d]) addBox(m, [p[0], p[1] + v], X, a, 0.02, y, y + 0.04, POLE, false);
      for (const u of [-a, a]) addBox(m, [p[0] + u, p[1]], [0, 1], d, 0.02, y, y + 0.04, POLE, false);
    }
    for (const u of [-a, a]) for (const v of [-d, d]) addBox(m, [p[0] + u, p[1] + v], X, 0.025, 0.025, 0, 0.82, POLE, false);
  }
  for (const p of FLOOD_POLES) {
    addBox(m, p, X, 0.09, 0.09, 0, 11, POLE);
    addBox(m, p, X, 1.1, 0.06, 10.8, 10.95, POLE);
    m.code = GLOW_CODE;
    for (const u of [-0.8, 0, 0.8]) addBox(m, [p[0] + u, p[1]], X, 0.27, 0.2, 10.35, 10.75, LAMP);
    m.code = PLAIN_CODE;
  }
  for (const p of FLAGS) {
    addBox(m, p, X, 0.03, 0.03, 0, 5.2, POLE);
    const c = hash32(Math.round(p[1])) & 1 ? RED : GOLD;
    for (const s of [1, -1]) quad(m, [[p[0] + 0.03 * s, 2, p[1] + 0.04], [p[0] + 0.03 * s, 2, p[1] + 0.84], [p[0] + 0.03 * s, 5.1, p[1] + 0.84], [p[0] + 0.03 * s, 5.1, p[1] + 0.04]], [s, 0, 0], c);
  }
  // 入口門架：兩柱一匾，兩面都看得到。
  const gz = (GATE[0][1] + GATE[1][1]) / 2, gx = GATE[0][0];
  for (const p of GATE) addBox(m, p, X, 0.22, 0.22, 0, 7.6, RED);
  addBox(m, [gx, gz], [0, 1], 4.7, 0.16, 4.7, 7.5, RED);
  for (const s of [1, -1]) marketFace(m, [gx + 0.18 * s, gz], [s, 0], 5.2, 4.82, 7.42, NIGHT_MARKET_SIGN, 'upstairs', 0.9, 'grove');
  // 走道上空的燈籠串，掛在燈桿之間。
  for (const z of [3569.5, 3584.5, 3599.5]) {
    const n = 22;
    for (let i = 0; i <= n; i++) {
      const u = i / n, sag = Math.sin(((u * 2) % 1) * Math.PI) * 0.9, x = 4129 + u * 46;
      lantern(m, x, 5.9 - sag, z);
    }
  }
  m.code = code;
}

/** 六角紅燈籠，上下金邊。 */
function lantern(m: MeshBuilder, x: number, y: number, z: number) {
  m.code = GLOW_CODE;
  const rings: [number, number, Rgb][] = [[0.11, 0.26, GOLD], [0.27, 0.1, RED], [0.27, -0.1, RED], [0.11, -0.26, GOLD]];
  for (let k = 0; k < 3; k++) for (let i = 0; i < 6; i++) {
    const at = (j: number, [r, h]: [number, number, Rgb]): Rgb => { const a = j / 6 * Math.PI * 2; return [x + Math.cos(a) * r, y + h, z + Math.sin(a) * r]; };
    const a = (i + 0.5) / 6 * Math.PI * 2, ny = k === 0 ? 0.7 : k === 2 ? -0.7 : 0, h = Math.sqrt(1 - ny * ny);
    quad(m, [at(i, rings[k + 1]), at(i + 1, rings[k + 1]), at(i + 1, rings[k]), at(i, rings[k])], [Math.cos(a) * h, ny, Math.sin(a) * h], RED);
  }
  m.code = PLAIN_CODE;
}

/** 只在夜間顯示：帆布、攤車、食材與招牌。 */
export function addMarketNight(m: MeshBuilder) {
  for (const cart of NIGHT_STALLS) {
    addCart(m, { ...cart, tent: true, bare: true });
    addTent(m, cart.p, cart.n, cart.seed >>> 3, 1.34, COLORS[(cart.seed >>> 6) % COLORS.length]);
    // 棚頂前緣的直立燈箱
    if (cart.seed % 3 === 0) marketFace(m, [cart.p[0], cart.p[1] + cart.n[1] * 0.9], cart.n, 2.3, TENT_TOP - 0.9, TENT_TOP - 0.9 + 2.3 * 120 / 504, cart.shop, 'wide', 0.95);
  }
}
