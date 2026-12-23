// 逢甲專用招牌圖集（2048²）。店名全為虛構，業種參考一般商圈，不對應真實商家。
// 上半部 16×2 直招；第三段 4×4 橫招；最下段 4×2 二樓大招牌。
import { DISTRICT, districtAt, nearOpera, onGongyi } from './district';
import { type Pt } from './geom';
import { GLOW_CODE, type MeshBuilder } from './mesh';
import { SHOP_DISTRICTS } from './shop-signs';

export const MARKET_ATLAS = 2048;
const BLEED = 4;
/** 面板樣式。white、yellow 為燈箱；red、green、blue 為彩色燈箱；led 為黑底字幕機；canvas 為輸出帆布；neon 為霓虹管字。 */
export type MarketStyle = 'white' | 'yellow' | 'red' | 'green' | 'blue' | 'led' | 'canvas' | 'neon'
  | 'wood' | 'paper' | 'crimson' | 'navy' | 'jade'
  | 'onyx' | 'brass' | 'ivory' | 'slate' | 'oak' | 'linen' | 'sage' | 'plate';
export type MarketArt = 'cutlet' | 'papaya' | 'tea' | 'braised' | 'popcorn' | 'soup' | 'sweetball' | 'noodle' | 'pancake'
  | 'takoyaki' | 'shirt' | 'phone' | 'glasses' | 'shoe' | 'plush' | 'basket'
  | 'burger' | 'cross' | 'scooter' | 'bento' | 'washer' | 'wrench' | 'scissors' | 'bulb' | 'fruit' | 'pencil' | 'bread' | 'paw' | 'heart'
  | 'cap' | 'headphone' | 'printer' | 'backpack' | 'card'
  | 'coffee' | 'cake' | 'flower' | 'leaf' | 'wine' | 'coin' | 'house' | 'gem' | 'candle' | 'cup' | 'chair'
  | 'suncake' | 'herb' | 'cloth' | 'clock' | 'ring' | 'teapot' | 'meatball' | 'seal' | 'book' | 'camera' | 'suit' | 'key';
/** art 為自繪商品圖；price 為虛構標價，只作招牌裝飾。 */
export interface MarketShop { name: string; item: string; note: string; style: MarketStyle; art?: MarketArt; price?: string }
export const MARKET_SHOPS: readonly MarketShop[] = [
  { name: '阿財雞排', item: '雞排', note: '現炸 外帶', style: 'yellow', art: 'cutlet', price: '75元' },
  { name: '冰菓妹', item: '木瓜牛奶', note: '現打果汁', style: 'white', art: 'papaya', price: '60元' },
  { name: '小潔服飾', item: '女裝', note: '全面出清', style: 'white', art: 'shirt', price: '390元' },
  { name: '夜貓滷味', item: '滷味', note: '加熱冷滷', style: 'red', art: 'braised', price: '80元' },
  { name: '宏亮通訊', item: '手機維修', note: '現場快修', style: 'blue', art: 'phone' },
  { name: '好運鹽酥雞', item: '鹽酥雞', note: '九層塔多', style: 'red', art: 'popcorn', price: '70元' },
  { name: '亮晶眼鏡', item: '眼鏡', note: '免費驗光', style: 'white', art: 'glasses', price: '990元' },
  { name: '呷飽魷魚羹', item: '魷魚羹', note: '內用外帶', style: 'canvas', art: 'soup', price: '65元' },
  { name: '步步鞋坊', item: '球鞋', note: '任選兩雙', style: 'white', art: 'shoe', price: '490元' },
  { name: '阿嬤地瓜球', item: '地瓜球', note: '一份十顆', style: 'canvas', art: 'sweetball', price: '40元' },
  { name: '夾夾樂', item: '夾娃娃機', note: '24H 營業', style: 'led', art: 'plush', price: '10元' },
  { name: '福來茶飲', item: '手搖飲', note: '外送專線', style: 'green', art: 'tea', price: '35元' },
  { name: '大碗牛肉麵', item: '牛肉麵', note: '加麵免費', style: 'yellow', art: 'noodle', price: '130元' },
  { name: '十元小舖', item: '生活百貨', note: '樣樣便宜', style: 'white', art: 'basket', price: '10元' },
  { name: '陳記蔥抓餅', item: '蔥抓餅', note: '加蛋加料', style: 'red', art: 'pancake', price: '45元' },
  { name: '圓圓章魚燒', item: '章魚燒', note: '六顆一份', style: 'neon', art: 'takoyaki', price: '60元' },
];
/** 二樓以上的業種 */
export const MARKET_UPSTAIRS: readonly MarketShop[] = [
  { name: '美甲美睫', item: '2F', note: '預約優惠 由此上樓', style: 'white' },
  { name: '學成補習班', item: '2F', note: '國中 高中 小班教學', style: 'yellow' },
  { name: '吃到飽火鍋', item: '2F', note: '平日午餐 肉品無限', style: 'red' },
  { name: '安心牙醫', item: '2F', note: '矯正 植牙 健保', style: 'white' },
  { name: '靜心K書中心', item: '3F', note: '冷氣開放 全日營業', style: 'blue' },
  { name: '套房出租', item: '近校', note: '家具全 可短租', style: 'yellow' },
  { name: '歡唱KTV', item: 'B1', note: '包廂 歡唱 生日優惠', style: 'neon' },
  { name: '剪燙染髮廊', item: '2F', note: '學生價 免預約', style: 'canvas' },
];

/** badge = 小圓招，取 item 格最上方的方塊，只有 grove 使用。 */
export type MarketPanel = 'tall' | 'item' | 'wide' | 'upstairs' | 'badge';
export function marketRect(id: number, panel: MarketPanel) {
  if (panel === 'badge') return { x: id * 128, y: 512, w: 128, h: 128 };
  if (panel === 'tall' || panel === 'item') return { x: id * 128, y: panel === 'item' ? 512 : 0, w: 128, h: 512 };
  if (panel === 'wide') return { x: (id % 4) * 512, y: 1024 + Math.floor(id / 4) * 128, w: 512, h: 128 };
  return { x: (id % 4) * 512, y: 1536 + Math.floor(id / 4) * 256, w: 512, h: 256 };
}
/**
 * 招牌套組，各占陣列貼圖一層，第 0 層是原店招。順序即層序，新增時接在最後。
 * market = 逢甲商圈，city = 全市一般街區，old = 中區老行業，campus = 一中街學生街，
 * lux = 七期精品，grove = 草悟道小店（樓上格位借放廠名）。格位都相同。
 */
export const SIGN_SETS = ['market', 'city', 'old', 'campus', 'lux', 'grove'] as const;
export type SignSet = (typeof SIGN_SETS)[number];
/** 第 k 層的 u 起點是 -(1 + 2k)，著色器以同一式還原層號。 */
export const SET_BASE = Object.fromEntries(SIGN_SETS.map((set, i) => [set, -(3 + 2 * i)])) as Record<SignSet, number>;
/** 原店招抽到逢甲業種時，改用逢甲圖集。住宅店面沿用原本的招牌。 */
export const usesMarket = (shop: number) => SHOP_DISTRICTS[shop] === DISTRICT.fengjia;
/** 小於此權重的區界外緣改用全市招牌。 */
const EDGE = 0.12;
/** 該位置的店招用哪一套。undefined = 水湳的特色店與國家歌劇院周邊，保留原招牌。 */
export function signSet(shop: number, p: Pt): SignSet | undefined {
  const trade = SHOP_DISTRICTS[shop];
  if (trade === DISTRICT.fengjia) return 'market';
  if (trade === DISTRICT.central) return 'old';
  if (trade === DISTRICT.shuinan) return undefined;
  if (onGongyi(p)) return 'lux';
  const area = districtAt(p), zone = area && area.weight > EDGE ? area.zone.id : DISTRICT.neutral;
  if (zone === DISTRICT.seventh || trade === DISTRICT.seventh) return nearOpera(p) ? undefined : 'lux';
  return zone === DISTRICT.campus ? 'campus' : zone === DISTRICT.grove ? 'grove' : 'city';
}

const SECTORS = 16;
/** 沿街每 3 m 一格的里程與街道側別，兩側共用同一條里程。 */
function streetSlot(p: Pt, n: Pt) {
  const sector = Math.round(Math.atan2(n[1], n[0]) / Math.PI * SECTORS) + SECTORS;
  const street = (sector % SECTORS) * Math.PI / SECTORS;
  return { slot: Math.floor((p[1] * Math.cos(street) - p[0] * Math.sin(street)) / 3), side: Math.floor(sector / SECTORS) % 2 };
}
/** 一般街區與中區的樓上招牌。沿街 24 m 內不重複，不受分屬不同棟影響（decisions/0063）。 */
export function upstairsShop(p: Pt, n: Pt) {
  const { slot, side } = streetSlot(p, n);
  return (slot * 3 + side * 4) & 7;
}
/**
 * 沿街每 3 m 換一家，直招與同位置橫招取到同一家店。n = 外牆法線，taken 為本棟已用店家的位元。
 * 以法線量化出的街道方向計里程，左右兩側錯開半輪，對面 24 m 內不會排到同一家（decisions/0062）。
 */
export function marketShop(p: Pt, n: Pt, taken = 0) {
  const { slot, side } = streetSlot(p, n);
  const start = (((slot * 5 + side * 8) % 16) + 16) % 16;
  for (let i = 0; i < 16; i++) if (!(taken & (1 << ((start + i) % 16)))) return (start + i) % 16;
  return start;
}

/** 貼圖面。u 以該套組的 SET_BASE 減圖集座標編碼，和原店招的 -1 - 座標區隔，不增加頂點屬性或材質。 */
export function marketFace(m: MeshBuilder, [x, z]: Pt, [nx, nz]: Pt, width: number, low: number, high: number,
  id: number, panel: MarketPanel, brightness: number, set: SignSet = 'market') {
  const cell = marketRect(id, panel);
  const level = Math.round(255 * brightness);
  const code = m.code;
  m.code = GLOW_CODE;
  const corner = (right: boolean, top: boolean) => {
    const d = (right ? 0.5 : -0.5) * width;
    const i = m.vertex(x + d * nz, top ? high : low, z - d * nx, nx, 0, nz, [level, 1, 1],
      SET_BASE[set] - (cell.x + (right ? cell.w - BLEED : BLEED)) / MARKET_ATLAS);
    if (m.wall) m.wall[i * 3 + 2] = 1 - (cell.y + (top ? BLEED : cell.h - BLEED)) / MARKET_ATLAS;
    return i;
  };
  const a = corner(false, false), b = corner(true, false), c = corner(true, true), d = corner(false, true);
  m.tri(a, b, c);
  m.tri(a, c, d);
  m.code = code;
}

const BADGE_SIDES = 12;
/** 雙面小圓招與掛桿。p = 牆腳座標，n = 外牆法線，y = 圓招中心高度。 */
export function marketBadge(m: MeshBuilder, p: Pt, n: Pt, y: number, id: number, brightness: number, size = 0.72) {
  const code = m.code, r = size / 2, out = 0.16 + r, cell = marketRect(id, 'badge');
  const cx = p[0] + n[0] * out, cz = p[1] + n[1] * out, t: Pt = [-n[1], n[0]];
  const level = Math.round(255 * brightness);
  // 掛桿：圓招上緣一片窄板，兩面可見。
  for (const s of [1, -1]) {
    const q = ([u, h]: Pt) => m.vertex(p[0] + n[0] * u + t[0] * 0.02 * s, y + h, p[1] + n[1] * u + t[1] * 0.02 * s, t[0] * s, 0, t[1] * s, [58, 52, 46]);
    const v = ([[0, r + 0.02], [out + r, r + 0.02], [out + r, r + 0.07], [0, r + 0.07]] as Pt[]).map(q);
    if (s < 0) { m.tri(v[0], v[1], v[2]); m.tri(v[0], v[2], v[3]); } else { m.tri(v[0], v[2], v[1]); m.tri(v[0], v[3], v[2]); }
  }
  m.code = GLOW_CODE;
  for (const s of [1, -1]) {
    const face: Pt = [t[0] * s, t[1] * s];
    const ring = Array.from({ length: BADGE_SIDES }, (_, i) => {
      const a = i / BADGE_SIDES * Math.PI * 2, u = Math.cos(a), v = Math.sin(a);
      const k = m.vertex(cx + face[1] * u * r + face[0] * 0.03, y + v * r, cz - face[0] * u * r + face[1] * 0.03, face[0], 0, face[1], [level, 1, 1],
        SET_BASE.grove - (cell.x + 64 + u * 58) / MARKET_ATLAS);
      if (m.wall) m.wall[k * 3 + 2] = 1 - (cell.y + 64 - v * 58) / MARKET_ATLAS;
      return k;
    });
    for (let i = 1; i + 1 < BADGE_SIDES; i++) m.tri(ring[0], ring[i], ring[i + 1]);
  }
  m.code = code;
}

/** 公益路是餐廳街，招牌夜裡都亮著。同一家店的橫招與直招用同一個下限。 */
export const signLight = (p: Pt, light: number) => onGongyi(p) ? Math.max(0.8, light) : light;
