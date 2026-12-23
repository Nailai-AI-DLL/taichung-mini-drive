// 一中街、七期、草悟道的招牌（docs/decisions/0064）。店名與廠名全為虛構，業種為美術推估。
import type { MarketShop } from './market-catalog';

export const CAMPUS_SHOPS: readonly MarketShop[] = [
  { name: '登峰補習班', item: '升大學', note: '數學 英文 物理', style: 'yellow', art: 'pencil' },
  { name: '珍好喝', item: '珍奶', note: '大杯 鮮奶茶', style: 'white', art: 'tea', price: '45元' },
  { name: '脆脆雞排', item: '雞排', note: '比臉大 現炸', style: 'red', art: 'cutlet', price: '80元' },
  { name: '看得見眼鏡', item: '眼鏡', note: '學生優惠 快速', style: 'blue', art: 'glasses', price: '690元' },
  { name: '跑跑球鞋', item: '球鞋', note: '新款 到貨', style: 'white', art: 'shoe', price: '990元' },
  { name: '同學文具', item: '文具', note: '手帳 貼紙', style: 'yellow', art: 'book' },
  { name: '型男髮藝', item: '剪髮', note: '學生價 免約', style: 'canvas', art: 'scissors', price: '250元' },
  { name: '快快影印', item: '影印', note: '膠裝 輸出', style: 'white', art: 'printer', price: '1元' },
  { name: '潮帽店', item: '帽子', note: '棒球帽 漁夫帽', style: 'blue', art: 'cap', price: '290元' },
  { name: '小包包', item: '後背包', note: '書包 帆布袋', style: 'white', art: 'backpack', price: '390元' },
  { name: '抽卡屋', item: '卡牌', note: '模型 盲盒', style: 'red', art: 'card' },
  { name: '阿罵臭豆腐', item: '臭豆腐', note: '泡菜 大腸', style: 'yellow', art: 'braised', price: '60元' },
  { name: '耳機研究所', item: '耳機', note: '手機殼 充電線', style: 'blue', art: 'headphone' },
  { name: '少女衣櫃', item: '女裝', note: '全館 特價', style: 'white', art: 'shirt', price: '199元' },
  { name: '滿滿滷味', item: '滷味', note: '加麵 加辣', style: 'red', art: 'soup', price: '70元' },
  { name: '水果冰冰', item: '水果冰', note: '芒果 草莓', style: 'canvas', art: 'fruit', price: '80元' },
];
export const CAMPUS_UPSTAIRS: readonly MarketShop[] = [
  { name: '登峰文理', item: '3F', note: '高一 高二 重考班', style: 'yellow' },
  { name: '名人英文', item: '4F', note: '學測 多益 檢定', style: 'blue' },
  { name: '必勝數學', item: '2F', note: '免費試聽 座位有限', style: 'red' },
  { name: 'K書中心', item: '5F', note: '24H 冷氣 插座', style: 'white' },
  { name: '美術畫室', item: '3F', note: '術科 素描 水彩', style: 'white' },
  { name: '桌遊基地', item: 'B1', note: '百款桌遊 包場', style: 'blue' },
  { name: '公職考試', item: '6F', note: '高普考 國營', style: 'yellow' },
  { name: '街舞教室', item: '2F', note: '新生體驗 招生', style: 'red' },
];

export const LUX_SHOPS: readonly MarketShop[] = [
  { name: '沐光餐廳', item: 'DINING', note: '季節套餐', style: 'onyx', art: 'wine' },
  { name: '晶緻珠寶', item: 'JEWELRY', note: '訂製婚戒', style: 'ivory', art: 'gem' },
  { name: '和御建設', item: '接待中心', note: '預約賞屋', style: 'brass', art: 'house' },
  { name: '豐禾銀行', item: 'BANK', note: '財富管理', style: 'slate', art: 'coin' },
  { name: '靜好甜點', item: 'PATISSERIE', note: '法式甜點', style: 'ivory', art: 'cake' },
  { name: '名仕西服', item: 'TAILOR', note: '手工訂製', style: 'onyx', art: 'suit' },
  { name: '炭火牛排', item: 'STEAK', note: '乾式熟成', style: 'onyx', art: 'wine' },
  { name: '悅時鐘錶', item: 'WATCH', note: '機械錶', style: 'brass', art: 'clock' },
  { name: '花漾花藝', item: 'FLORAL', note: '花禮 婚禮', style: 'ivory', art: 'flower' },
  { name: '蒔光咖啡', item: 'COFFEE', note: '單品手沖', style: 'slate', art: 'coffee' },
  { name: '雅築家具', item: 'LIVING', note: '進口家具', style: 'ivory', art: 'chair' },
  { name: '海月日料', item: '無菜單', note: '板前料理', style: 'onyx', art: 'cup' },
  { name: '御品茶館', item: 'TEA', note: '台灣茶席', style: 'brass', art: 'teapot' },
  { name: '薇妍醫美', item: 'CLINIC', note: '預約諮詢', style: 'ivory', art: 'leaf' },
  { name: '里程車業', item: 'MOTORS', note: '展示中心', style: 'slate', art: 'key' },
  { name: '拾藝畫廊', item: 'GALLERY', note: '當期展覽', style: 'onyx', art: 'candle' },
];
export const LUX_UPSTAIRS: readonly MarketShop[] = [
  { name: '和御建設', item: '2F', note: '景觀宅 接待中心', style: 'brass' },
  { name: '沐光餐廳', item: '3F', note: '包廂 婚宴', style: 'onyx' },
  { name: '豐禾銀行', item: '2F', note: '貴賓理財', style: 'slate' },
  { name: '薇妍醫美', item: '5F', note: '預約制', style: 'ivory' },
  { name: '頂級健身', item: 'B1', note: '會員制', style: 'onyx' },
  { name: '法律事務所', item: '8F', note: '諮詢預約', style: 'slate' },
  { name: '私人會所', item: '12F', note: '會員專屬', style: 'brass' },
  { name: '設計公司', item: '6F', note: '室內設計', style: 'ivory' },
];

export const GROVE_SHOPS: readonly MarketShop[] = [
  { name: '慢慢咖啡', item: '咖啡', note: '自家烘焙', style: 'oak', art: 'coffee' },
  { name: '選物小日子', item: '選物', note: '生活雜貨', style: 'linen', art: 'cup' },
  { name: '野花店', item: '花店', note: '乾燥花 花束', style: 'sage', art: 'flower' },
  { name: '綿綿甜點', item: '甜點', note: '戚風 布丁', style: 'linen', art: 'cake' },
  { name: '木工房', item: '木作', note: '湯匙 小凳', style: 'oak', art: 'chair' },
  { name: '窗邊書房', item: '書店', note: '獨立出版', style: 'linen', art: 'book' },
  { name: '小盆栽', item: '植栽', note: '多肉 苔球', style: 'sage', art: 'leaf' },
  { name: '燭光手作', item: '蠟燭', note: '體驗課', style: 'oak', art: 'candle' },
  { name: '陶土日常', item: '陶藝', note: '杯盤 手捏', style: 'linen', art: 'teapot' },
  { name: '布的朋友', item: '布包', note: '植物染', style: 'sage', art: 'cloth' },
  { name: '貓在睡覺', item: '貓咖啡', note: '每日限量', style: 'linen', art: 'paw' },
  { name: '早午好', item: '早午餐', note: '歐姆蛋 沙拉', style: 'oak', art: 'bread' },
  { name: '底片人生', item: '攝影', note: '沖洗 相機', style: 'linen', art: 'camera' },
  { name: '銀線工作室', item: '飾品', note: '銀飾 訂做', style: 'sage', art: 'gem' },
  { name: '好好吃麵包', item: '麵包', note: '酸種 可頌', style: 'oak', art: 'bread' },
  { name: '一杯果茶', item: '果茶', note: '現切水果', style: 'sage', art: 'fruit' },
];
/** 草悟道沒有樓上招牌，這八格改放工業區廠名與夜市入口。 */
export const FACTORY_NAMES: readonly MarketShop[] = [
  { name: '中豐精密', item: '廠', note: '精密機械股份有限公司', style: 'plate' },
  { name: '宏昇工具機', item: '廠', note: '工具機 主軸 滑軌', style: 'plate' },
  { name: '大銘金屬', item: '廠', note: '沖壓 模具 表面處理', style: 'plate' },
  { name: '晶耀光電', item: '廠', note: '光電科技股份有限公司', style: 'plate' },
  { name: '順泰手工具', item: '廠', note: '手工具 外銷製造', style: 'plate' },
  { name: '立新自行車', item: '廠', note: '車架 零組件', style: 'plate' },
  { name: '永固螺絲', item: '廠', note: '扣件 緊固件', style: 'plate' },
  { name: '觀光夜市', item: '歡迎', note: '美食 遊戲 每週營業', style: 'red' },
];
export const NIGHT_MARKET_SIGN = 7;
