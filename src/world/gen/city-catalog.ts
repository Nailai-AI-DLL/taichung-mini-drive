// 全市一般街區的招牌（docs/decisions/0062）。店名全為虛構，格位與逢甲圖集相同。
// 七期與中區舊城維持原本的招牌，不使用這一套。
import { DISTRICT, districtAt } from './district';
import { hash32, type Pt } from './geom';
import type { MarketShop } from './market-catalog';

export const CITY_SHOPS: readonly MarketShop[] = [
  { name: '早起早餐店', item: '早餐', note: '蛋餅 漢堡', style: 'yellow', art: 'burger', price: '35元' },
  { name: '安好藥局', item: '藥局', note: '處方箋 調劑', style: 'white', art: 'cross' },
  { name: '阿順機車行', item: '機車', note: '換油 補胎', style: 'blue', art: 'scooter' },
  { name: '阿姨便當', item: '便當', note: '現炒 外送', style: 'red', art: 'bento', price: '90元' },
  { name: '泡泡洗衣', item: '自助洗衣', note: '24H 烘乾', style: 'blue', art: 'washer' },
  { name: '合用五金行', item: '五金', note: '油漆 工具', style: 'yellow', art: 'wrench' },
  { name: '清晰眼鏡行', item: '眼鏡', note: '驗光 配鏡', style: 'white', art: 'glasses' },
  { name: '剪刀手髮廊', item: '剪髮', note: '洗剪 染燙', style: 'canvas', art: 'scissors', price: '200元' },
  { name: '阿明水電行', item: '水電', note: '抓漏 修繕', style: 'white', art: 'bulb' },
  { name: '巷口麵店', item: '麵食', note: '乾麵 小菜', style: 'red', art: 'noodle', price: '50元' },
  { name: '鮮果小舖', item: '水果', note: '當季 現切', style: 'green', art: 'fruit' },
  { name: '小書蟲文具', item: '文具', note: '影印 禮品', style: 'white', art: 'pencil' },
  { name: '暖暖烘焙坊', item: '麵包', note: '蛋糕 吐司', style: 'canvas', art: 'bread', price: '30元' },
  { name: '毛毛寵物', item: '寵物', note: '美容 飼料', style: 'green', art: 'paw' },
  { name: '日日好診所', item: '診所', note: '家醫科 健保', style: 'white', art: 'heart' },
  { name: '午後茶舖', item: '手搖飲', note: '鮮奶茶 外送', style: 'green', art: 'tea', price: '40元' },
];
export const CITY_UPSTAIRS: readonly MarketShop[] = [
  { name: '數理補習班', item: '2F', note: '國中 高中 小班制', style: 'yellow' },
  { name: '瑜珈教室', item: '3F', note: '體驗課程 預約中', style: 'green' },
  { name: '記帳事務所', item: '2F', note: '公司登記 報稅', style: 'white' },
  { name: '房屋出租', item: '租', note: '住家 店面 免仲介', style: 'red' },
  { name: '音樂教室', item: '3F', note: '鋼琴 吉他 招生中', style: 'blue' },
  { name: '微笑牙醫', item: '2F', note: '兒童牙科 健保', style: 'white' },
  { name: '美語安親班', item: '2F', note: '國小課輔 接送', style: 'canvas' },
  { name: '健身工作室', item: 'B1', note: '一對一 預約制', style: 'led' },
];

/**
 * 地圖原有直招的店抽籤決定掛哪一種，街景才不會太花（Cooper 2026-12-22）。
 * p = 直招牆腳座標，橫招與直招用同一點抽，結果必定一致。
 */
export function signPick(p: Pt): 'tall' | 'wide' | 'both' {
  const roll = hash32(Math.round(p[0] * 10) * 83492791 + Math.round(p[1] * 10) * 29986577) / 4294967296;
  return roll < 0.45 ? 'tall' : roll < 0.85 ? 'wide' : 'both';
}

/** 七期玻璃大樓區與中區舊城保留原招牌。 */
export function cityZone(p: Pt) {
  const zone = districtAt(p)?.zone.id;
  return zone !== DISTRICT.seventh && zone !== DISTRICT.central;
}
