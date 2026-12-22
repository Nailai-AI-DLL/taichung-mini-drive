// 逢甲專用招牌圖集（2048²）。店名全為虛構，業種參考一般商圈，不對應真實商家。
// 上半部 16×2 直招；第三段 4×4 橫招；最下段 4×2 二樓大招牌。
import { cityZone } from './city-catalog';
import { DISTRICT } from './district';
import { type Pt } from './geom';
import { GLOW_CODE, type MeshBuilder } from './mesh';
import { SHOP_DISTRICTS } from './shop-signs';

export const MARKET_ATLAS = 2048;
const BLEED = 4;
/** 面板樣式。white、yellow 為燈箱；red、green、blue 為彩色燈箱；led 為黑底字幕機；canvas 為輸出帆布；neon 為霓虹管字。 */
export type MarketStyle = 'white' | 'yellow' | 'red' | 'green' | 'blue' | 'led' | 'canvas' | 'neon'
  | 'wood' | 'paper' | 'crimson' | 'navy' | 'jade';
export type MarketArt = 'cutlet' | 'papaya' | 'tea' | 'braised' | 'popcorn' | 'soup' | 'sweetball' | 'noodle' | 'pancake'
  | 'takoyaki' | 'shirt' | 'phone' | 'glasses' | 'shoe' | 'plush' | 'basket'
  | 'burger' | 'cross' | 'scooter' | 'bento' | 'washer' | 'wrench' | 'scissors' | 'bulb' | 'fruit' | 'pencil' | 'bread' | 'paw' | 'heart'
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

export type MarketPanel = 'tall' | 'item' | 'wide' | 'upstairs';
export function marketRect(id: number, panel: MarketPanel) {
  if (panel === 'tall' || panel === 'item') return { x: id * 128, y: panel === 'item' ? 512 : 0, w: 128, h: 512 };
  if (panel === 'wide') return { x: (id % 4) * 512, y: 1024 + Math.floor(id / 4) * 128, w: 512, h: 128 };
  return { x: (id % 4) * 512, y: 1536 + Math.floor(id / 4) * 256, w: 512, h: 256 };
}
/** 圖集。market = 逢甲商圈，city = 全市一般街區，old = 中區老行業。三者格位相同。 */
export type SignSet = 'market' | 'city' | 'old';
export const SET_BASE: Record<SignSet, number> = { market: -3, city: -5, old: -7 };
/** 原店招抽到逢甲業種時，改用逢甲圖集。住宅店面沿用原本的招牌。 */
export const usesMarket = (shop: number) => SHOP_DISTRICTS[shop] === DISTRICT.fengjia;
/** 該位置的店招用哪一套圖集。undefined = 七期、水湳等保留的原招牌。 */
export function signSet(shop: number, p: Pt): SignSet | undefined {
  if (usesMarket(shop)) return 'market';
  if (SHOP_DISTRICTS[shop] === DISTRICT.central) return 'old';
  return SHOP_DISTRICTS[shop] === DISTRICT.neutral && cityZone(p) ? 'city' : undefined;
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

/** 貼圖面。u 以 -3（逢甲）、-5（全市）或 -7（中區）減圖集座標編碼，和原店招的 -1 - 座標區隔，不增加頂點屬性或材質。 */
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
