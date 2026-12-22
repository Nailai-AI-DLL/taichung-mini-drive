// 中區舊城的老行業招牌（docs/decisions/0063）。店名全為虛構，格位與逢甲圖集相同。
import type { MarketShop } from './market-catalog';

export const OLD_SHOPS: readonly MarketShop[] = [
  { name: '日光太陽餅', item: '太陽餅', note: '名產 伴手禮', style: 'crimson', art: 'suncake' },
  { name: '壽草蔘藥行', item: '蔘藥', note: '燕窩 藥材', style: 'wood', art: 'herb' },
  { name: '錦綢布莊', item: '布莊', note: '旗袍 西服布', style: 'navy', art: 'cloth' },
  { name: '準時鐘錶行', item: '鐘錶', note: '修理 換電池', style: 'paper', art: 'clock' },
  { name: '滿堂金銀樓', item: '銀樓', note: '金飾 對戒', style: 'crimson', art: 'ring' },
  { name: '老街茶莊', item: '茶葉', note: '高山茶 批發', style: 'wood', art: 'teapot' },
  { name: '阿義肉丸', item: '肉丸', note: '冬粉 魚丸湯', style: 'paper', art: 'meatball', price: '45元' },
  { name: '方寸刻印行', item: '刻印', note: '印章 鎖匙', style: 'paper', art: 'seal' },
  { name: '舊城書局', item: '書局', note: '字帖 文具', style: 'navy', art: 'book' },
  { name: '留影照相館', item: '照相', note: '證件照 全家福', style: 'paper', art: 'camera' },
  { name: '紳士西服號', item: '西服', note: '量身 訂做', style: 'wood', art: 'suit' },
  { name: '綠川大旅社', item: '旅社', note: '冷氣 套房', style: 'crimson', art: 'key' },
  { name: '古早蛋糕店', item: '蛋糕', note: '現烤 出爐', style: 'crimson', art: 'bread', price: '60元' },
  { name: '南洋河粉', item: '河粉', note: '春捲 冰咖啡', style: 'jade', art: 'noodle', price: '80元' },
  { name: '步雲鞋行', item: '皮鞋', note: '手工 修鞋', style: 'navy', art: 'shoe' },
  { name: '四方電器行', item: '電器', note: '音響 電扇', style: 'jade', art: 'bulb' },
];
export const OLD_UPSTAIRS: readonly MarketShop[] = [
  { name: 'HOTEL', item: '3F', note: '商務旅館 休息住宿', style: 'navy' },
  { name: '鐘錶總匯', item: '2F', note: '名錶 鑑定 收購', style: 'paper' },
  { name: '裁縫教室', item: '2F', note: '洋裁 修改 招生', style: 'jade' },
  { name: '國術館', item: '2F', note: '推拿 整復', style: 'wood' },
  { name: '懷舊歌廳', item: 'B1', note: '老歌 茶點', style: 'neon' },
  { name: '珠算心算', item: '3F', note: '國小 檢定班', style: 'paper' },
  { name: '棋藝社', item: '2F', note: '圍棋 象棋', style: 'wood' },
  { name: '婚紗禮服', item: '2F', note: '出租 攝影', style: 'crimson' },
];
