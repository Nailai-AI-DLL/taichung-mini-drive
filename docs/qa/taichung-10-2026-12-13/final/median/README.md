# 10E　潭子交流道附近的福貴路

[橋下近景](../../compare.html#median-close) · [日間](../../compare.html#median-day) · [夜間](../../compare.html#median-night) · [上方道路](../../compare.html#median-over)

10C 開放一條單向匝道後，福貴路的分隔島仍在，前端的三道黃色折線和兩片低矮反光片消失了。10D 的標線統計有 426 處島頭，比 10A 少一處。把路口標誌與島頭位置排序後，差異落在 250 m 格網 `20,-16`。標示前緣中心位於遊戲座標 (5037.944, −3799.712)，方向 21.438°，底板寬 2.42 m。

| 機位 | 10D | 10E | 繪圖呼叫 | 三角形 |
|---|---|---|---:|---:|
| 日景 | [改前](before/median-day.jpg) | [改後](after/median-day.jpg) | 56 | 186,677 → 186,699 |
| 夜景 | [改前](before/median-night.jpg) | [改後](after/median-night.jpg) | 50 | 123,505 → 123,527 |
| 近景 | [改前](before/median-close.jpg) | [改後](after/median-close.jpg) | 55 | 186,666 → 186,688 |
| 俯視 | [改前](before/median-over.jpg) | [改後](after/median-over.jpg) | 56 | 188,837 → 188,859 |

## 成因與修正

[匝道 205711875](https://www.openstreetmap.org/way/205711875) 在遊戲中的有效寬度為 5.5 m。標示前緣中心距匝道中心線約 4.676 m，落入原先半寬加 2 m 的平面避讓範圍。最近一段的相對路面高程設定為 8.5 m。這是遊戲輸入，不能直接視為實地淨高。舊版只依平面距離略過標示。

10E 在建立橋體後檢查整個標示外框。先取地形上四個角及中心的最高點，再向上留 3.5 m，四周各加 0.5 m。橋板、橋墩、梁面與飾板只要有三角形投影碰到保護範圍，且任一頂點落在高度上限內，就保守略過。僅對有完整高程和本格橋體的單向高架匝道開啟這項判斷。只有鄰格資料、裁切後只剩貼地段、其他橋面、水域、行穿線或街道物件遮擋時仍避讓。

黃線和反光片沿用分隔島標線批次，沒有額外發光或碰撞。近景確認折線留在白框內。日景車行高度能辨認黃色端部，夜間橋下對比較低，未驗證實車燈具的逆反射效果。

## 如何複核

- [10D 島頭](../mark-before.json) 與 [10E 島頭](../mark-junctions.json) 僅差一筆。10E 的 427 處島頭、50 個箭頭、312 個標線框與 [10A 紀錄](../../sections/mark-junctions.json) 一致。2,135 個島頭採樣點沒有發現偏出、穿越或缺畫。
- [預設場景](../land-census.json) 與 [開啟路邊機車](../land-scooters.json) 各重建 134 塊圖磚、1,719 個場景格。驗證程式在統計副本中略過這 44 個頂點、66 個索引，還原後方索引後重算全圖標線雜湊 `withoutNose`。兩者都等於 [10D 的 marks](../../land/after/land-census.json)。道路、地形、碰撞、街道物件和店面統計未變。
- [鏡頭參數](views.json)、[改前量測](before/capture.json)、[改後量測](after/capture.json) 可直接比對。三角形數是該機位整張畫面的送繪數量。

在已取得鎖定圖資的專案根目錄執行下列命令。產生的檔案放在獨立暫存目錄。

```sh
out=$(mktemp -d)
qa=docs/qa/taichung-10-2026-12-13
npm test -- tests/unit/median-noses.test.ts
node --import tsx tools/research/mark-space.mjs "$out" --junctions
node --import tsx tools/research/district-census.mjs "$out/land-census.json" . --land --without-nose=5037.944,-3799.712
node --import tsx tools/research/district-census.mjs "$out/land-scooters.json" . --land --scooters --without-nose=5037.944,-3799.712
npm run build
STREET_SHOTS="$qa/final/median/views.json" node tests/e2e/streets.mjs "$out/after"
node tools/research/verify-drive-10.mjs
```
