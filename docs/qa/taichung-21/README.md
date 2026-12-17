# 台中街廓與立面 21A～21C

以 20E 03840da 和圖資 20261216-140718-ca934f9 為基準。沒有修改原始建築物高度、用途、道路寬度、騎樓柱位及碰撞輪廓。

## 21A 空間盤點

[建物分類](inventory.json)包含 284,299 筆建物，heights、areas、floors 依序為公尺、平方公尺及以 3.2 m 層高估算的樓層數，各列陣列為 P10、中位數、P90。以工業標籤優先，再依店面旗標與模型種類分組。店面是首層使用方式，不能解讀為整棟商用。[網格表](cells.csv)以外環頂點平均位置分配到 250 m 網格，有建物的格子共 1,618 個。面積扣除內環，跨格建物只計一次。網格為密度統計單位，不代表地籍界線或實際建蔽率。

## 21B 立面

一般區域的透天、公寓及商辦分別調整窗距、窗寬、窗台，店面上方依柱距分窗。保留特殊街區既有樣式。工業風格限定有明確 OSM industrial、warehouse 或 factory 建物標籤且保留來源 ID 的 49 筆候選，保留店面和地標指定色。此處沒有推定其他建物用途或將估算樓層當作實測高度。

## 21C 騎樓前方與停車場

兩端有效深度至少 1.2 m 的店前鋪面，沿步道側切出 20 cm 收邊，保留柱距分格。停車場在原有多邊形內使用 4 m 伸縮縫視覺分格，未增加虛構車位、碰撞物或交通標線。保留沒有可靠用途資料的空地。

[通行驗收](frontage.json)比對 134 個圖磚的 entries、fronts、parking、obscured、sections 五份 CSV，保留重複紀錄，排序後逐列相同。16,656 處門面、26,458 開間及 10,694 個機車格均在比較內。既有 48 條替代路徑皆通過。此檢查沿用遊戲取樣限制，不能代替現勘。

[改前](before/capture.json)和[改後](after/capture.json)使用相同鏡位。五處繪圖呼叫次數均未增加，三角形數各增加 52～134。圖中左側為 20E，右側為 21C。由上而下為松竹路二段74巷、振福路300巷、樹德路99巷、西苑三街51巷、上墩東街20巷。

![前後比較](comparison.jpg)

## 重跑

在兩版分別執行下列量測及截圖，out 指向各自的輸出目錄。新版另執行 node tools/research/blocks-21.mjs 重建統計與工業來源 ID，並執行 node tools/research/frontage-21.mjs 舊版輸出目錄 新版輸出目錄。

```sh
node --import tsx tools/research/frontage-space.mjs "$out"
npm run build
STREET_SHOTS=docs/qa/taichung-19/shots.json node tests/e2e/streets.mjs "$out/photos"
```
