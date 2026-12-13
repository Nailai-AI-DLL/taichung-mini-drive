# 10C　台 74 匝道、匯流開口和橋下通行

本次在 10B 的相同地圖上，新增 **19 條單向路線、37 個路段，約 10.605 公里**。含先前 6 條，遊戲現有 25 條逐段核定的上下匝道，另有原本建圖時即開放的太原交流道。以下數值量測遊戲內的幾何和物理。沒有實地測量、工程竣工圖或現場行車驗證。

| 新增位置 | 單向路線 | 開放路段 |
|---|---:|---:|
| 西屯一 | 3 | 4 |
| 西屯二 | 2 | 7 |
| 北屯一 | 2 | 4 |
| 北屯二 | 2 | 7 |
| 崇德 | 4 | 8 |
| 松竹 | 2 | 2 |
| 潭子 | 3 | 4 |
| 太平 | 1 | 1 |

## 為什麼同名匝道仍有部分沒開

對照[原先 164 段](baseline/ramp-inventory.csv)、[現存 127 段](ramp-inventory.csv)與[完整清單](ramp-sweep.csv)。全鏈方向、車道、寬度、承接道路、中間折點與高程一併驗證。資料異動則整條停用。新增線形以地圖高程和車輛動線推估，未修改原始 OSM 或市府圖層。

- 27 條初選路線中，南屯二的四條在接近地面處轉折過急，或仍需平面連絡道。先保留關閉。其餘 23 條通過自車試駕後，再依橋下與側邊車道實測撤下四條。
- 松竹 205603148 在試調時，跨軍福十五路淨空僅約 2.28 m。松竹 1315486472 起始鏈、太平 205631847 起始鏈及西屯一 1051964741 起始鏈仍壓到原有車道。這四條試調結果未套入遊戲。
- 剩餘 127 段中有 95 段抬高、32 段平面。[中心線初篩](ramp-inventory.json)仍列出可接續候選。這項初篩模擬所有未開路線，不包含正式版按路線修順、實際護欄、橋墩和整車體積，不能直接用作開放開關。

## 線形及畫面

- [路線配置](../../../../src/map/ramp-plans.ts)記錄原始幾何指紋、銜接方向、分流處及起坡位置。[調整程式](../../../../src/map/ramp-geometry.ts)在分格前共用同一組里程與節點，保留整條鏈的首尾，修順崇德短折返、跨段折角和進出口切線。局部垂直投影至原本中心線的最大平面距離約 7.29 m，發生在西屯二接主線的鋪面內。此偏移量包含接線修順，不能當作實際道路移動距離。
- 讓車道先分離再起坡。主線與匝道相對高差達 5 cm 時保留護欄，並在兩者分層前平順拉開。地形參考軸隨高差改變，坡形修正後再檢查一次已變動的匝道。接縫覆蓋利用原有 46 cm 翼板，補鋪最多 43 cm 瀝青，維持原來的車道中心。
- [49 個分流端面](bridge-dividers.csv)依實際梯形斷面加黑黃斜紋，僅加到既有裝飾批次。主橋外翼與匝道接觸處的頂緣沿用路面色與光照法線，消除亮色假標線。可對照西屯三[原圖](before/xitun-divider.jpg)和[修正圖](after/xitun-divider.jpg)、崇德[修正圖](after/chongde-divider.jpg)。共 [15 組同機位](views.json)，包括夜間與平面入口。

## 同一方法重測前後兩版

| 指標 | 10B | 10C |
|---|---:|---:|
| 實際抬高路段 | 130 | 167 |
| 同向匝道對主線斷面 | 8,211 | 27,188 |
| 其中不隔護欄的開放斷面 | 5,435 | 16,659 |
| 開放斷面無承載面樣本的斷面數 | 70 | 0 |
| 其中連續空隙超過 20 cm | 8 | 0 |
| 開放斷面最大單步高差 | 2.433 m | 2.61 cm 以下 |
| 開放斷面單步高差超過 10 cm | 304 | 0 |
| 鄰道玩家車身及車流命中橋體的取樣數，含匝道公車 | 280 | 0 |

[原版橋面](baseline/bridge-summary.json)和[新版橋面](bridge-summary.json)都用同一檢查工具。針對高段同向且能投影到主線的匝道，縱向每 0.5 m 以內取一斷面，橫向每 2.5 cm 以內檢查實際瀝青三角面、護欄及最高支撐面間的高差。樣本數隨開放里程增加，連續命中多站可能來自同一地點。

[斷面逐筆資料](bridge-ramp.csv)另保留 terrainReferenceGap。用腳下地形加相對高程會在 294 個斷面推估大於 20 cm 的空隙，主要集中於松竹。橋面取樣軸與正下方地形不同，故分別核對實際兩端橋面世界高度、沿途三角面連續性、車輪支撐和行車結果。保留對照值供追查。

- [鄰近車道](ramp-neighbors.json)及[舊版對照](baseline/ramp-neighbors.json)各自以移除逐段開放匝道的車道為基準。新版在 66 格、離這些匝道 10 m 內，依車道方向及轉折兩側檢查 163,577 次車身包圍盒。玩家車身採水平保守盒，車流依遊戲的小客車車身、車頂與公車姿態檢查橋板、梁、墩及護欄。這是靜態車道檢查，無法涵蓋車流互相轉向碰撞的所有組合。
- [車身與支撐](ramp-sweep.json)檢查 96 個有向端點，車軸中央及左右各 35 cm 共 46,590 站，未發現障礙或缺少支撐。另以原物理引擎在[25 條連續路徑](ramp-drive.json)各試駕 35、52 km/h，共 50 次，行進約 28.07 km，最大橫向偏移 1.238 m。沒有中途傳送、車身接觸衝量或離地幀。無混合車流。保留[既有橋梁 66 次](bridge-drive.json)及[接地 8 次](contacts/bridge-drive.json)回歸。
- 共 498 處接縫、27,055 個接地樣本、45,080 個高架標線樣本。未發現接縫偏差超過 10 cm、橋面沉入地形超過 5 cm 或標線缺失承接面。[317 處跨線](bridge-crossings.csv)最低淨空為 3.568 m，遊戲公車高度含底盤離地為 3.25 m。通過遊戲模型的淨空門檻，並非現實道路設計認證。
- [地面標線](mark-summary.json)仍有 14,438 條，雙黃線最大中心偏差 1.976 cm，間距最大偏差 0.465 mm。原 10B 與本次重新排序後 16,655 筆門面、26,452 筆開間逐列相同。[入口檢查](entry-regression.json)保留 26,224 個可通行結果。[82 個接送位置與 30 筆訂單](orders.json)的 60 個端點均通過。

## 重跑

先以鎖定版圖資建置。以下輸出到獨立目錄。基線資料取自 10B 的 1575d2b，使用同版的橋梁與鄰道量測腳本搭配舊遊戲程式，在另一份目錄重跑。原圖亦由 10B 建置取得。

```sh
out=$(mktemp -d)
mkdir -p "$out/contacts"
node --import tsx tools/research/ramp-inventory.mjs "$out"
node --import tsx tools/research/ramp-sweep.mjs "$out"
node --import tsx tools/research/ramp-drive.mjs "$out/ramp-drive.json"
node --import tsx tools/research/ramp-neighbors.mjs "$out"
node --import tsx tools/research/bridge-survey.mjs "$out"
node --import tsx tools/research/bridge-drive.mjs "$out"
node --import tsx tools/research/bridge-drive.mjs "$out/contacts" public/map/range-a --contacts
node --import tsx tests/e2e/route-audit.mjs > "$out/orders.json"
node --import tsx tools/research/mark-space.mjs "$out/lines" --junctions
node tools/research/entry-refresh.mjs "$out/frontage" public/map --10a
npm run build
STREET_SHOTS=docs/qa/taichung-10-2026-12-13/ramps/views.json node tests/e2e/streets.mjs "$out/after"
node --import tsx tools/research/verify-ramps-10.mjs
```

最後一項以目前的地圖雜湊、實際解碼清單和本資料夾封存的量測結果互相核對。可傳入另一個具相同結構的資料夾覆核重跑結果。
