# 8A　台中街廓與高架複驗

圖資使用遊戲開發分支的 `map-data.lock`。固定基準為 [7C](../../2026-12-12-city-scale.md)，市府道路中心線 R0002、路面 R0003、建物 b114 與 [OpenStreetMap 貢獻者](https://www.openstreetmap.org/copyright)資料的座標沿用既有轉換。範圍為 range-a，以公尺表示。R0003 可對照街道外緣，無法直接判定車道數與人行道寬度。

## 選段原則

使用同名道路的一對既有節點限定區間，保留路口、路網方向與原有車道下限。每一段只對應一個穩定斷面，核對前、中、後站的路面圖和道路方向。原路幅、量化端點、名稱、方向或可通行寬度與規則不符時放棄整條路上的新規則。兩段側移配置採平滑漸變，原路口的位移為零。

共檢查 56 段，10 段未符合建圖條件。第一次重建另發現長安路兩棟小建物會被道路淨距裁切移除，學士路、文昌街 225 巷與東山路一段 33 巷各有建物縮減，東平路 2 巷與潭興路一段 17 巷不再能配對原始斷面。以上六段均保留 7C 設定。最終選段見 [40 段量測](building-profiles.csv)和[建圖設定](../../../../tools/map-build/lib/block-profiles.ts)。

## 閱讀量測結果

- [全圖斷面](current.csv)以 consistent 為 1 的 R0002 編號配對。街寬是三處站點的光柵量測中位數，另列 [139 處寬路向量覆核](wide-regression.csv)。[建物面積](building-delta.json)按原始來源合併分片，扣除內院。
- [原 287 個街側](setback-followup.csv)固定原方向及來源。[全圖街側](spacing.csv)另有一筆新納入的永春東七路右側。該處路寬從 25 m 收至 20 m，恢復來源 8011515584 的 32 m² 外框。舊圖射線命中後方建物，新圖首次命中原建物。牆面與參考線仍差 3.164 m，反側間距誤差也增至 3.015 m，列為局部待查。
- [入口比對](frontage/entry-regression.json)用同一門面與開間幾何作配對，變動開間另列新增或退出。[未解清單](frontage/entry-unresolved.csv)只表示靜態碰撞場景內所測的路線未通過。地面導引僅畫在騎樓內，不移除牆柱或樹木。[跨格驗收](arcade-seams.json)包含鄰格尚未載入及卸載時的封閉狀態。
- [高架調查](bridge-summary.json)以實際物理地形三角面為準。[一般與對照路線](bridge-drive.json)和[接地路線](contacts/bridge-drive.json)分列。對照組含未移除任何碰撞體的相同條件重跑。只涵蓋啟用的高架，原先停用的道路未開放。
- [標線統計](mark-summary.json)與[開放空間網格](space/mesh.json)來自實際生成幾何。[路測](block-drive.json)以關閉車流的 Chrome 對每段行駛至少 12 m，涵蓋的距離有限。固定機位在 [7C](before/) 與 [8A](after/)，兩組均關閉車流與 UI。

## 重播

依專案說明取回鎖定版本後，可在專案根目錄執行以下命令。驗證程式會讀取本目錄的證據，比對目前圖資雜湊、版本、固定樣本與通過條件。產生新量測時應指定另一個輸出目錄，保留此版資料。

```sh
npm run map:verify
node tools/research/verify-drive-map.mjs
npm run build
qa=docs/qa/drive-8-2026-12-12/map
out=tests/e2e/out/drive-8
mkdir -p "$out"
node tools/research/entry-refresh.mjs "$out/frontage" public/map
node --import tsx tests/e2e/arcade-seams.mjs "$out/arcade-seams.json"
node --import tsx tools/research/mark-space.mjs "$out"
CITY_ROUTES="$qa/block-routes.json" CITY_ROUTE_COUNT=40 node tests/e2e/service-drive.mjs "$out/block-drive.json" dist
STREET_SHOTS="$qa/views.json" node tests/e2e/streets.mjs "$out/after"
```

## 本次實測

固定的 11,911 個斷面中有 38 處收進 ±2 m，仍有 721 處超差，沒有新超差。原 287 個街側中 9 個回到 2 m 以內，278 個仍需追蹤。含永春東七路新增的可比樣本，全圖共 279 個。建物按來源合併比較，207 筆面積增加，18 筆重新出現，縮減與移除均為零，淨增 3,045.08 m²。

26,476 個開間中 26,203 個找到通路。可配對的 26,405 個開間沒有失去通路的案例，7 個恢復，66 個退出、71 個新增。原有受阻的 279 個中，270 個仍受阻、2 個退出，另有 3 個新受阻，合計 273 個。跨格雙向掃掠 208 次均通過，29 組跨磚共有壁在缺鄰磚時封閉、載回後復通。

美村路換寬造成的兩組雙黃線交叉，改用共用斜接點後重掃為零。高架接地改採物理地形與橋面橫坡，標線沿橋面三角形對角線分段，護欄腳隨坡度調整。10,040 個接地點低於地形超過 5 cm 的數量從 14 降到 0。40,968 個標線樣本都有承接面，42 條主測、24 條對照與 8 條接地路線均通過。
