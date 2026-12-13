# 10D　重合建物、民權路入口與建築腹地

在 10C 的同一份地圖上，遊戲現有的 **1,134 組完全重合外框已全部只畫一份**。另有兩戶民權路店家的廊下可從正面進入。地表加上 1,524 筆標明用途的範圍。可以先看 [民權路原畫面](before/minquan-night.jpg)與[修正後](after/minquan-night.jpg)，再看[太原停車場原畫面](before/taiyuan-lot.jpg)與[修正後](after/taiyuan-lot.jpg)。

## 建物與通行

把同格建築的原始外環、內環、圓角後牆線、高程、入口位置和柱位逐筆比對。保留地標、廟宇、指定色與另開通道的模型。原本未合併的 11 組中，有 9 組同基座異高。只針對這 9 組核對過的來源、用途與高度組合，隱藏完全被較高樓包住的矮樓外殼和它的屋頂附加物。使用較高外殼是呈現選擇，無法藉此證實現地樓高。

另外 2 組是民權路 898487486 的店面。地圖各有兩份同外框、同基座的 12.8 m 建物。一份有開口，另一份因每格門面額度而生成實牆。複本沿用該戶的 1.75 m 門廊。這兩處仍各只有一份店面紀錄、招牌和燈光，保有後牆、兩側與上方實體。

| [逐棟檢查前](before/coincidence.json)與[檢查後](after/coincidence.json) | 10C | 10D |
|---|---:|---:|
| 碰撞建物紀錄 | 284,299 | 284,299 |
| 已收斂為一份的重合組 | 1,123 | 1,134 |
| 省去外殼複本 | 1,126 | 1,137 |
| 外殼顯示三角形 | 8,823,286 | 8,823,040 |
| 屋頂及附加物三角形 | 3,669,556 | 3,669,374 |
| 建築碰撞三角形 | 8,851,355 | 8,851,379 |
| 可通行的店面開間 | 26,224 | 26,226 |
| 仍受阻的測試開間 | 228 | 226 |

- [一般設定](after/land-census.json)和[顯示路邊機車](after/land-scooters.json)各比對 134 塊圖磚、1,719 個分格。道路、標線、街道物件、地形碰撞、店面配置雜湊相同。只把兩個複本的門廊換回實牆重算，兩種設定的全圖碰撞雜湊都等於 10C。其餘 9 組沒有更動碰撞。
- [民權路碰撞](doors.json)以半徑 0.32 m 的膠囊，中心與左右各偏 0.22 m，雙向進出和重載共 24 次。兩個後牆均命中，測點淨高分別為 2.367、2.365 m。卸載 4 次均無殘留。另有 [10B 的 258 次通道測試](passages.json)及[跨格騎樓 210 次雙向測試](seams.json)全過。
- [入口完整配對](frontage/entry-regression.json)沿用 10A 母體。與 10B 表格逐列比對，只有民權路 8023138880、8023138944 的入口變成可直進。合計恢復 45 個開間，無既有通路失效。[尚未通過 226 個](frontage/entry-unresolved.csv)仍單獨保留。測量只涵蓋指定步行路線，沒有改變導航。
- 盤點涵蓋完全一致的輪廓，無法排除部分共牆、局部相交或現況不同的情形。

## 有邊界依據的地表

[來源和雜湊](land-inventory.json)來自 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)，查詢與衍生地圖資料採 ODbL。[查詢檔](../../../../tools/map-build/queries/range_a_surfaces.overpassql)指定原地圖快照 2026-11-20 02:01:07 UTC。Overpass 服務回傳的資料庫同步時間為 2026-12-13 04:41:57 UTC。兩份資料共用的 39 筆 way 座標逐點相同。

1,947 筆圖徵中，355 筆用途或層級不適用、65 筆在圖框外、3 筆被覆蓋或裁切後過小。保留 1,496 筆 way 和 28 筆多邊形關係。地面停車場只收明示 surface 的項目，排除屋頂、地下、立體、室內及未明示類型的停車場。棕地、待開發地和未標用途的空地維持原來灰底。沒有畫推測的車格、停車容量、作物實體或開放通行標示。

| 用途 | 來源筆數 | 裁切後底色面積 km² | 同機位樣本 |
|---|---:|---:|---|
| 地面停車場 | 726 | 1.345 | [太原](after/taiyuan-lot.jpg)、[育賢](after/yuxian.jpg)、[大坑](after/dakeng.jpg) |
| 工地及重劃 | 380 | 2.757 | [新興重劃區](after/xinxing.jpg) |
| 校園 | 170 | 4.148 | [逢甲](after/campus.jpg)、[勤益](after/university.jpg) |
| 工業區 | 38 | 1.208 | [廠區](after/industry.jpg) |
| 稻田 | 139 | 0.327 | [西屯稻田](after/rice.jpg) |
| 其他農地 | 60 | 0.319 | [農地與水道](after/field.jpg) |
| 果園、苗圃 | 11 | 0.094 | [果園](after/orchard.jpg) |

合計約 10.198 km²，按用途優先順序消除重疊並保留 57 個地標環。這是底色範圍，包含被一般建築、綠地、球場、道路與水道遮住的部分，不能當成可遊玩面積、空置面積或實測鋪面。用途來自快照，色調、紋理、田畦與鋪面方向是遊戲美術推估。道路、行人鋪面與現有綠地水道優先顯示。各格先對齊同一外框長邊，再依地形裁切，避免轉角或接縫處換向。

[實際網格](geometry.json)共 1,542 個面、53 個內洞、336,169 個三角形，分布在 1,119 格。逐點及逐三角形重心檢查，最大偏離地形 0.142 毫米以內。9,789 段格界共邊全部配對，沒有高差。全圖投影面積與輸入相差 0.284 m²，單一面的最大差小於 0.020 m²。

## 繪圖成本及限制

在 Apple M1 Pro 的 Chrome，1920 × 1080、像素比 1，以相同 8 個機位各測 48 幀。22 個日夜及高低視角也各保存一組 [10C](before/capture.json)與 [10D](after/capture.json)的 1280 × 720 同機位圖。全圖表面資料新增一個可快取的資源，正式建置約 321 kB，gzip 約 129 kB。

| 本機試跑 | [10C](before/budget.json) | [每格送繪](unbatched.json) | [共用批次](after/budget.json) |
|---|---:|---:|---:|
| 市區日間繪圖呼叫 | 280 | 313 | 281 |
| 市區夜間繪圖呼叫 | 270 | 303 | 271 |
| 市區日間 GPU 計時中位數 ms | 10.415 | 10.335 | 13.173 |
| 市區夜間 GPU 計時中位數 ms | 11.069 | 10.938 | 13.638 |
| 八個機位中最慢幀間隔 P95 ms | 16.8 | 16.8 | 16.8 |
| 3 次開場首幀中位數 ms | 1,561.7 | 1,560.6 | 1,730.1 |

合批前後八個機位的三角形數完全一致，保留逐格可見性判斷。每格單獨送繪的版本只用於測量。正式版支援合批的裝置在這些機位均比 10C 增加一次呼叫。不支援 WEBGL_multi_draw 的瀏覽器仍可能逐筆送繪。這一輪市區 GPU 時間和首幀較高，單次短跑不足以判斷長時間表現，需搭配連續駕駛和交錯跑測。沒有用調降畫質或調整門檻通過驗收。

## 重現

由儲存庫根目錄執行。原始下載檔依專案慣例置於 data/osm/raw/range-a，不進版控。已有原日期的資料時直接使用，重抓時服務同步時間與原始回應雜湊可能變化。重建結果可用衍生檔雜湊及元素雜湊比對。

```sh
out=$(mktemp -d)
node --import tsx tools/research/land-cover.mjs "$out"
cmp "$out/land-cover.json" src/world/gen/land-cover.json
node --import tsx tools/research/land-mesh.mjs "$out/geometry.json"
node --import tsx tools/research/building-coincidence.mjs "$out/coincidence.json"
node --import tsx tools/research/district-census.mjs "$out/land-census.json" . --land
node --import tsx tools/research/district-census.mjs "$out/land-scooters.json" . --land --scooters
node tools/research/entry-refresh.mjs "$out/frontage" public/map --10a
node --import tsx tests/e2e/minquan-doors.mjs "$out/doors.json"
node --import tsx tests/e2e/front-passages.mjs docs/qa/taichung-10-2026-12-13/access/passage-review.json "$out/passages.json"
node --import tsx tests/e2e/arcade-seams.mjs "$out/seams.json"
npm run build
STREET_SHOTS=docs/qa/taichung-10-2026-12-13/land/views.json node tests/e2e/streets.mjs "$out/shots"
node tests/e2e/render-budget.mjs "$out/perf"
node tools/research/verify-land-10.mjs
```

最後一項比對封存資料、地圖及目前的衍生檔。專項驗收另通過 987 項 Vitest、28 項資料工具測試與地圖驗證。正式建置沿用既有大型模組警告。
