# 9D　建築外觀、店招及共用牆面

## 由駕駛位置看街景

- [七期](after/civic.jpg)以視線和立面法向估計玻璃色與樓影。中景保留金屬主框，遠處逐漸隱去細節。反射為材質近似，沒有另算反射場景。[屋頂設備罩](after/tower.jpg)須放得進原屋面，最高沿用 3.2 m 機房限制，樓高及建物位置不變。
- [逢甲日間](after/west-shop.jpg)及[夜間](after/west-shop-night.jpg)使用較窄的櫥窗分格、布簷和小吃招牌。[舊城](after/old-shop.jpg)以錯縫磚、洗石子、窗框和傳統業種區隔。[住宅區](after/residential.jpg)在樓上繪出陽台欄板、遮陽窗和淺陶色牆。這些細節是材質繪製，並未擴大陽台或占用街道。區域依漸變權重決定，無行政區或逐棟實測含義。
- [全圖直招](signs.json)沿用 45,104 個位置。相距小於 6 m 且面向夾角餘弦大於 0.95 的 22,148 對之中，相同文字由 711 對降至 454 對。32 種通稱沿用原圖集，具名地標保留。

## 通行與幾何

[重疊稽核](coincidence.json)以 284,219 筆原始分件重建 1,618 個有建物的格子。1,134 組外框一致，其中 1,123 組符合相同高度、用途、地形與騎樓開口條件。只在顯示端省下 1,126 份外殼，另合併 26 組門面上的 43 面重複橫招與其夜光。保留 9 組異高及 2 組開口不同的記錄，仍可能在部分角度看到疊面。此檢查沒有涵蓋所有局部共牆。

[9C](baseline.json)與[9D](current.json)在相同預設值下的碰撞座標和索引、家具、街道、標線、門面摘要逐格串接雜湊一致。建物本體減少 28,049 個繪製三角形，附加物淨減 15,006 個。預設關閉停放機車時，兩版建物碰撞均為 8,841,149 個三角形。[開啟機車](with-scooters-after.json)會改變部分騎樓開口，兩版在這項設定下也一致。

[開間掃掠](access.json)的 16,629 個門面與 26,440 個開間和 9A 排序後逐列相同，沿用 26,169 通過、271 受阻。以舊 CSV 只保留三位小數的中心和法向重播，建物 8012326720 由 5 個直進通過變成 4 個。這筆誤差在 9C 和 9D 的舊座標重播結果完全相同，使用遊戲實際精度則兩版皆通過 5 個。[騎樓接縫](arcade-seams.json)跨格 208 次通過，29 組跨磚接縫卸載封閉後可復通。

## 重跑

舊版來源使用 9C 的 src、package.json、tsconfig.json 與相同依賴，兩版共用鎖定地圖。舊版和當前版分別建置，使用同一份 views.json。預設量測遊戲無額外參數時的設定，附加測試以 --scooters 開啟停車物件。

```sh
qa=docs/qa/taichung-9-2026-12-13/districts
out=tests/e2e/out/9d
mkdir -p "$out"
node --import tsx tools/research/district-census.mjs "$out/current.json"
node --import tsx tools/research/district-census.mjs "$out/with-scooters-after.json" . --scooters
node --import tsx tools/research/building-coincidence.mjs "$out/coincidence.json"
node --import tsx tools/research/frontage-space.mjs "$out/frontage" public/map "$qa/../scale/frontage/fronts.csv"
node --import tsx tests/e2e/arcade-seams.mjs "$out/arcade-seams.json"
npm run build
STREET_SHOTS="$qa/views.json" node tests/e2e/streets.mjs "$out/after"
node tests/e2e/render-budget.mjs "$out/perf"
node tools/research/verify-districts.mjs "$qa"
```
