# 台中 MINI 兜風　道路與建物比例修正驗收

2026-12-12　範圍 A　[50 組同機位前後對照](space-fixes-2026-12-12/compare.html) · [原始檢查](2026-12-12-space.md) · [待查建物與道路 ID](space-fixes-2026-12-12/setback-review.csv)

**原先 39 處巷道與建物交疊已在固定斷面消除，39 處實車直行重播都通過。** 新舊兩版皆合格的 11,910 個斷面中，街道總寬絕對誤差超過 2 公尺的數量從 858 降至 815。整體道路占樓距的偏差變化很小。最明顯的局部改善在巷道通行、敦化路分幅及騎樓銜接。敦化路外緣仍大幅偏窄，建物與路緣同步偏移也仍有 526 側，需繼續分段查核。

## 版本和判讀方式

| 項目 | 修正前 | 修正後 |
|---|---|---|
| 遊戲與建圖程式 | `9f06f6f` | `53ee083`，5B-4 另收錄測試、紀錄與版本鎖 |
| 圖資版本 | `20261212-055619-5195697` | `20261212-120130-169338e` |
| 圖資 commit | `5195697013c88067eae8dcd5a1d5c4a387cc7fdc` | `169338e191bbc3f0fb6bcedaf8db3566e87c4d57` |

已從 GitHub 的獨立版本取回，核對 commit、manifest 與 134 個圖磚。世界檔 SHA-256 為 `6d191e73201371d41854eb68dd25a8eca4fff71cfe8be3906aed4000e052a4c2`。保留舊圖與共用 map-data 分支。開發分支未合併至主線，沒有部署正式網站。

用同批 114 年度 R0002 中心線、R0003 路面範圍、b114 建物外框與區域 A 的 OSM 道路比對。所有距離單位為公尺。既有投影與比例保留，X 向東，Z 向南。道路總寬含步道、路緣及分隔帶。R0003 外緣無法單獨證明柏油、騎樓、人行道、停車帶各自的現場寬度。本輪驗證涵蓋範圍 A 地面街道，未做現地測量，無法外推至整個台中市或所有高架橋面。

同一段取中站及前後各 6 m 三站。主表沿用 0.5 m 遮罩、0.25 m 沿線取樣及三站極差 1.5 m 門檻，與舊表直接對照。寬路另以實際三角形與圖面向量求交。樓距取兩側第一個同源外框之間的距離，間距取街道外緣到同側外框的帶符號距離。正誤差指遊戲較大。比例差以百分點表示。逐點求差後才計中位數及 P90。

## 5A-1 至 5A-3　巷道中心、道路辨識與分幅

### 5A-1　39 處固定測線

按市府段號與 OSM ID 雙重配對。保留相接節點、轉折與行穿線，沿有證據的服務道路漸變移軸，保留其餘穿樓通道。重播沿用舊版 39 組座標、方向與道路 ID，修正後即使退出衝突清單仍逐筆量測。

| 固定指標 | 舊圖 | 新圖 |
|---|---:|---:|
| 中站車道軸線與參照線的絕對偏差中位數 | 2.651 | 0.013 |
| 中站該路柏油與建物平面交疊 | 39 | 0 |
| 中站車道軸線落入建物 | 29 | 0 |
| 沿各版道路軸線掃掠車體碰建物 | 36 | 0 |
| 沿固定市府軸線掃掠車體碰建物 | 6 | 0 |
| Chrome 遊戲內直行通過 | 37 / 39 | 39 / 39 |

合江街中站的柏油交疊由 5.213 降至 0。39 處新軸最大偏差 0.0561。重新掃描當前 23,822 個中站單側樣本，在同棟或異棟皆可配對的範圍內，間距小於 −0.5 的候選為 0。這個門檻只檢查測線命中的輪廓。

靜態掃掠採遊戲預設車體沿直線 12 m 檢查建築碰撞網格。Chrome 另以自由駕駛、無車流、固定市府軸線、零轉向與全油門從中站前 6 m 出發。6 秒內前進至少 12 m、側偏小於 0.85 m、單幀位移小於 2 m，且未觸發自動翻正才通過。軍功路二段 116 巷與東山路一段 37 巷 2 弄舊圖分別只前進 1.46、3.31 m，新圖均走完，新圖最大側偏 0.0675 m。跑完短距離無法排除整條巷子轉彎、會車或其他車型的問題。

[固定掃掠](space-fixes-2026-12-12/service-replay.csv) · [重新篩選](space-fixes-2026-12-12/remaining.csv) · [路線](space-fixes-2026-12-12/service-routes.json) · [舊版重播](space-fixes-2026-12-12/drive-before.json) · [新版重播](space-fixes-2026-12-12/drive.json) · [合江街街景](space-fixes-2026-12-12/compare.html#101211-street)

### 5A-2　先修正辨識

文心路三段 100158 排除旁邊獨立停車場通道後，向量誤差為 −0.51。雙十路一段 64709 分離住宅支路後為 −2.79。大福街 15791 的同名兩岸納入同一路廊，仍保留水道，向量誤差 +2.26。後兩處單列對照，均未混入 139 處寬路統計。辨識改動只影響量測，兩版向量都用同一套規則重算。

[辨識前後的七個站位](space-fixes-2026-12-12/identity.csv) · [舊圖重算](space-fixes-2026-12-12/wide-before.csv) · [新圖原始交點](space-fixes-2026-12-12/wide-sources.json)

### 5A-3　12 條單向道路的局部調整

| 同一批斷面 | 樣本 | 誤差超過 2 m，前 → 後 | 補充 |
|---|---:|---:|---|
| 全圖主表 | 11,910 | 858 → 815 | 64 處絕對誤差縮小、7 處變大，沒有新增超標 |
| 名義寬度 ≥40 m，主表 | 139 | 20 → 9 | 中位絕對誤差 0.75 → 0.50，P90 2.50 → 2.00 |
| 同批寬路，兩版向量皆穩定 | 138 | 19 → 9 | 左側外緣超差 11 → 9，右側 13 → 8 |

主表新入樣 97488，無退出。向量重播仍保留全部 139 處。環中東路二段 11463 三站為 37.83、39.07、39.88，極差 2.05，已超出穩定門檻，另列待查。此段同向匯合仍有局部交會。沒有把向量退樣算成改善。

| 路名與段號 | 向量總寬誤差，前 → 後 |
|---|---:|
| 崇美路 7197 | +4.28 → +0.95 |
| 榮德路 12470 | −4.38 → −0.89 |
| 環中東路二段 11586 | +3.90 → +1.17 |
| 文心路三段 103251 | +3.53 → +1.06 |
| 敦化路一段 12446 | −18.68 → −12.87 |
| 敦化路一段 12471 | −19.38 → −9.26 |

敦化六站由柏油重疊 0.56–1.10 變成兩幅邊緣相隔 3.20–7.63。俯視可看到兩幅路和中央綠帶分開。但兩段向量外寬只有 28.16、31.77，參考約 41。原固定街景鏡位會落在新分隔帶上，保留這個位置供對照。尚需確認兩側空間、中央分隔及車道實況，避免直接補滿柏油。

[變動斷面](space-fixes-2026-12-12/changed-sections.csv) · [寬路逐段前後](space-fixes-2026-12-12/wide-regression.csv) · [敦化六站](space-fixes-2026-12-12/dunhua.csv) · [分幅紀錄](space-fixes-2026-12-12/transitions.json) · [敦化俯視](space-fixes-2026-12-12/compare.html#12471-over)

## 5B-1 與 5B-2　窄巷、建物與退縮

32 條窄巷配對 34 段參考，其中 29 條原用預設值。核對三站道路面、折線沿途支援程度與相鄰寬路衝突後縮小路幅。臺灣大道二段 797 巷、777 巷 1 弄、2 弄分別採 6.4、5.9、5.6。大墩十一街另列，六段圖面都約 12，但四段名義寬為 20。遊戲由柏油 12 加雙側各 4，調為柏油 9 加雙側各 1.5。此分配是遊戲假設。向上南路一段同一條路包含 10 與 20 兩種斷面，維持原值待分段。

| 間距與比例指標 | 舊圖 | 新圖 |
|---|---:|---:|
| 全圖同源單側數，各版母體 | 17,751 | 17,787 |
| 同源間距絕對誤差中位數 | 0.508 | 0.506 |
| 同源間距絕對誤差 P90 | 1.955 | 1.777 |
| 同源間距絕對誤差逾 2 m | 1,519 | 1,451 |
| 雙側同源街段數，各版母體 | 7,267 | 7,296 |
| 樓距差中位數 | +0.399 | +0.402 |
| 道路占樓距比例差中位數 | −3.002 百分點 | −3.066 百分點 |
| 固定 6,156 個同源窄巷側，間距絕對誤差 P90 | 1.746 | 1.547 |
| 固定 2,690 個雙側同源窄巷，樓距絕對誤差中位數 | 0.379 | 0.391 |
| 同批窄巷，道路占比絕對誤差中位數 | 6.813 百分點 | 6.761 百分點 |

窄巷單側間距有 91 筆改善、6 筆變差，60 筆從超過 2 m 回到門檻內，1 筆新超過門檻。東山路一段 37 巷 2 弄左側 8512 由 −1.486 變 +2.178。雖然車已可直行，這一側仍要複查。以 1 cm 為趨勢容差，窄巷外框偏移絕對值有 20 筆改善、39 筆變差。間距改善與原始建築輪廓保真度須分開判讀。

[巷寬來源](space-fixes-2026-12-12/lanes.json) · [窄巷變動](space-fixes-2026-12-12/space-narrow-changes.csv) · [建物間距](space-fixes-2026-12-12/spacing.csv) · [樓距與比例](space-fixes-2026-12-12/wall-width.csv) · [統計](space-fixes-2026-12-12/spacing.json)

### 建物保留與 529 筆固定案例

只有市府外框被地面道路擦角，扣完道路、步道及 0.30 m 緩衝後仍有單一有效主體、至少 6 平方公尺且保留原淨面積七成，才允許恢復。維持內院、來源 ID 與高度。預留匝道、橋面淨空不足或穿樓服務道不套用這項恢復。

- 216 筆通過擦角條件，合計保留 35,272.53 平方公尺。全圖因道路移除 6,026 → 5,686，裁切 75,665 → 75,889。整體建物數 283,706 → 284,045。
- 293,126 筆合格市府來源，成功追溯 281,134 → 281,471。面積損失超過四分之一的來源 9,265 → 9,219，重心偏移逾 2 m 則由 2,048 增至 2,072。母體有改變，重心差含裁切後形狀改變。
- 原來外框偏移超過 2 m、間距誤差卻小於 1 m 的 529 側全數仍為同源，10 側外框偏差回到 2 m 內，519 側持續。另有 7 側由異棟變成同源後新符合條件。現況共 526 側，全部有建圖避讓紀錄。465 側只涉及一條道路，61 側涉及多路。避讓紀錄能證明曾裁切，無法單獨證明是哪條道路或哪份圖資有誤。

[來源保留](space-fixes-2026-12-12/retention.json) · [擦角恢復](space-fixes-2026-12-12/recovered.csv) · [固定 529 側](space-fixes-2026-12-12/space-regression.csv) · [分組統計](space-fixes-2026-12-12/space-regression.json) · [526 側依誤差排序，含座標、來源與裁切道路](space-fixes-2026-12-12/setback-review.csv)

## 5B-3　騎樓與停車格

在同一區塊、同一路段且端點、牆向及深度相符時才配對，兩棟地坪高差最多 15 cm。開口在柱背與櫥窗間，保留端柱、簷底與上方牆面，碰撞和渲染使用同一份幾何。跨區、斜角、第三棟遮擋和內院衝突保留端牆。

| 全圖載入圖磚的實際網格 | 舊圖 | 新圖 |
|---|---:|---:|
| 商店門面 | 16,691 | 16,673 |
| 能沿門面穿越兩端 | 0 | 3,411 |
| 正向進入未通過的開間 | 367 / 26,588 | 368 / 26,565 |
| 建物碰撞三角形 | 8,671,424 | 8,812,532 |
| 實畫機車格 | 10,858 | 10,836 |
| 與靜態障礙物相交的實畫格 | 10 | 0 |

- 新圖 5,283 筆門面採 1.55 m 深度，有 0.34 m 中柱處的柱後淨深由 0.71 增至 1.21。100 筆受限維持 1.05。其餘 11,290 筆為 1.75。
- 身高 1.70、直徑 0.60 的 Rapier 膠囊逐一通過 6,151 處新接縫。單一接縫可通行無法保證整條街都有步行路徑。建物 8022866176 的門面由一個開間改為兩個，兩條正向測線未通過，應優先檢查門前障礙與開間取樣。
- 停車格保留至少三格連續的安全段。預設隱藏機車，另開啟機車選項核對 10,836 格全部有對應模型和車列碰撞盒。場景物件依遊戲生成，未比對現場停車規定。

[騎樓與停車統計](space-fixes-2026-12-12/frontage/summary.json) · [門面逐筆](space-fixes-2026-12-12/frontage/fronts.csv) · [停車格](space-fixes-2026-12-12/frontage/parking.csv) · [柱列近景](space-fixes-2026-12-12/compare.html#fengjia-pillar)

## 5B-4　整圖與遊戲驗收

- 134 個圖磚、1,719 個區塊。地面車道標線共 1,605,978 個取樣點，未發現中心離開柏油、埋入視覺地形或壓上斑馬線與綠色分隔帶。1,356 組雙黃，無短於 2 m 或偏折超過 5 cm，仍有 93 組偏折超過 2 cm。雙線間距 29,959 個中點最大誤差 0.546 mm。白線與邊線仍有 20 組相交候選，沒有深入雙方線段超過 0.25 m 的組合。這些檢查無法保證每一幀都無閃爍。
- 全圖 1,166,594 個路面三角形重心，套用渲染器地形下降 20 cm 後，高出柏油超過 2 cm 的取樣為 0。另在臺灣大道二段 `[-3,2]` 以 **未下降的物理地形** 每 12.5 cm 取樣，含周圍八格道路，取重疊路面最高層。400 萬點中 1,343,113 點有柏油，858,759 點位於臺灣大道二段，超過 2 cm 的點均為 0。最近處 X −512.5625、Z 668.8125，地形仍低 2.266 cm。子格以下的細小缺陷和 GPU 深度衝突需另行確認。
- 城市檢查掃描 325,056 個街道細節頂點，侵入道路、斑馬線和路口各 0。路線、56 組車流情境及號誌稽核完成，號誌衝突 0。城市檢查讀整圖檔，騎樓檢查使用遊戲圖磚，兩者的門面計數差 2，本報告以圖磚結果為準。
- TypeScript、正式建置、64 檔 728 項單元測試及 8 項研究工具測試通過。一般路徑與 Pages 子路徑均通過本機 Chrome 地圖載入與邊界檢查，另通過大地圖移動與直接定位。Vite 仍提示主程式封包超過 500 kB。未執行線上部署或真人操作驗收。
- 關閉車流，以相同座標、高度、目標點、日夜設定重拍 26 組寬路、18 組延伸場景及 6 組巷道。50 組鏡位與舊紀錄逐項相同。對照頁在 390 與 1,440 像素寬各載入全套 50 對照片，核對 1,280 × 720 尺寸、搜尋、切換、滑桿與水平溢位。人工抽看合江街、臺灣大道巷道、敦化路及騎樓停車近景。

[標線稽核](space-fixes-2026-12-12/mark-summary.json) · [相交候選](space-fixes-2026-12-12/mark-crossings.csv) · [地形格網](space-fixes-2026-12-12/terrain.json) · [城市](space-fixes-2026-12-12/city.json) · [路線](space-fixes-2026-12-12/routes.json) · [號誌](space-fixes-2026-12-12/signal-audit.json) · [移動](space-fixes-2026-12-12/travel.json)

## 下一輪優先順序

1. 對照敦化 12446、12471 的兩側現況與分隔帶。環中東 11463 在匯合段增加縱向站位，分開處理直行和匯入，保留目前退樣註記。
2. 從 [526 側待查清單](space-fixes-2026-12-12/setback-review.csv) 的 465 個單路來源開始，依同一 OSM 道路沿線檢查是否跨寬度變化。優先處理文心南二路 14308、和祥五街 127532、向上南路一段，以及東山路一段 37 巷 2 弄。分別追蹤外緣、樓面和車體，避免兩側同步位移掩蓋問題。
3. 針對 368 個正向進入未通過的開間區分被柱子、招牌、鄰棟或街道物件阻擋。先檢查 8022866176，再驗證跨區塊銜接和實際步行路徑。

## 重跑方式

已附新舊主表與逐筆結果。只檢查封存資料可執行第一段，不需要外部圖資。重建則需要原始市府圖層、OSM、地形與建圖環境。重拍需本機 Chrome。

```sh
old=docs/qa/space-2026-12-12
proof=docs/qa/space-fixes-2026-12-12
node tools/research/verify-space.mjs "$old" "$proof"
```

```sh
out=tests/e2e/out/space-recheck
mkdir -p "$out"/before
npm run map:verify
npm test -- --maxWorkers=3
node --test tools/research/*.test.mjs
npm run build
node tests/e2e/service-drive.mjs "$out/drive.json"
node --max-old-space-size=4800 --import tsx tests/e2e/city-audit.mjs > "$out/city.json"
node --import tsx tests/e2e/route-audit.mjs > "$out/routes.json"
node --import tsx tests/e2e/signal-audit.ts public/map/range-a "$out/signal-audit.json"
node --import tsx tests/e2e/traffic-audit.mjs > "$out/traffic.csv"
node --import tsx tools/research/terrain-grid.mjs "$out/terrain.json" public/map 8
node --import tsx tools/research/mark-space.mjs "$out"
node --import tsx tools/research/frontage-space.mjs "$out/frontage"
cp "$old"/views.json "$old"/service-views.json "$old"/extra-views.json "$out/"
cp "$proof"/before.csv "$out/"
SECTION_PROFILES="$out/profiles.jsonl" node --import tsx tools/research/road-sections.mjs "$out/current.csv" public/map "$out/before.csv"
node --import tsx tools/research/wide-sources.mjs "$out/current.csv" "$out/profiles.jsonl" "$out" "$old/wide-sources.json"
cp "$proof"/wide-before.csv "$out"/before/wide-vector.csv
cp "$proof"/wide-before-sources.json "$out"/before/wide-sources.json
node tools/research/wide-regression.mjs "$out/before" "$out"
node --max-old-space-size=4800 --import tsx tools/research/building-retention.mjs "$out/retention.json" "$out/profiles.jsonl" "$out/rays.jsonl"
node tools/research/street-space.mjs "$out/rays.jsonl" "$out"
node tools/research/space-regression.mjs "$old" "$out"
node --import tsx tools/research/service-overlap.mjs "$old/service-overlap.csv" "$out/profiles.jsonl" "$out/service-replay.csv"
node --import tsx tools/research/service-overlap.mjs "$out/spacing.csv" "$out/rays.jsonl" "$out/remaining.csv"
STREET_SHOTS="$old/views.json" node tests/e2e/streets.mjs "$out/views"
STREET_SHOTS="$old/extra-views.json" node tests/e2e/streets.mjs "$out/extra"
STREET_SHOTS="$old/service-views.json" node tests/e2e/streets.mjs "$out/service"
node tools/research/verify-space.mjs "$old" "$out" data/osm/derived/building-changes-range-a.jsonl
```
