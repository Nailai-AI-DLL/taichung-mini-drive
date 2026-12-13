# 10A　台中街道與建物斷面

[互動查核圖](scale-view.html)可離線開啟，輸入路名、行政區或編號，點擊「定位」查看附近的遊戲街廓。切換 9A 和 10A 可以在相同位置看路幅與街緣變化。中站圖使用同一比例尺，圖上橘線是市府中軸。街寬統計取三站中位數，與單獨中站讀值可能不同。

## 完整量測

[10A 鎖定圖資](../../../../map-data.lock) 為 `20261213-035948-afe2153`，已從遠端下載至新目錄重驗 134 個分區。原始資料雜湊與前版一致。調整範圍為 155 條 OSM 道路上的 189 段，按原軸累計 13.127 km。73 段收窄、67 段放寬、49 段寬度不變只調整位置。覆蓋中區、東區、西區、北區、北屯、西屯、南屯、太平和潭子境內的遊戲區域。

| 可直接比對的項目 | 9A | 10A |
|---|---:|---:|
| 穩定斷面 | 11,911 | 11,911 |
| 街寬差超過 2 m | 671 | 531 |
| 過寬／過窄 | 308／363 | 235／296 |
| 全圖平均絕對街寬差 | 0.683 m | 0.631 m |
| 全圖絕對街寬差中位數／第 90 百分位 | 0.25／1.25 m | 0.25／1.25 m |
| 189 段平均絕對街寬差 | 3.710 m | 0.429 m |
| 189 段平均絕對中心偏移 | 1.167 m | 0.538 m |
| 牆面差大、間距差小的街側 | 254 | 196 |

新增超差、退樣、進樣均為零。[139 處寬路向量比對](wide-regression.csv)都在 ±2 m 內，光柵仍保留其中兩處超差。另有 21 段中心偏移增大，最多 0.5 m。4 段只做側移，因曲線與光柵取樣，街寬絕對差比原先多 0.25 至 0.5 m，仍在 1 m 內。全圖中位數與第 90 百分位沒有變動。[剩餘 531 處](section-candidates.csv)含分幅與相鄰路面等複雜情況。

市府建物按來源計，819 筆面積增加，81 筆恢復，沒有縮小或消失，量化後淨增 11,299.71 m²。固定 254 個街側有 62 個牆面位置改善、58 個回到 2 m 內，沒有換棟或惡化。剩餘 196 個街側分布於 195 個斷面。同源配對中未測到牆面深入街緣或柏油超過半公尺。

| 地點 | 同機位對照 | 三站及中站讀值 |
|---|---|---|
| 柳川東路三段 #1376 | [前](before/1376-over.jpg)／[後](after/1376-over.jpg) | 中心偏移從 −4 m 減至 −0.5 m，右側牆面差從 4.574 m 降至 0.807 m |
| 軍福九路 #6812 | [前](before/6812-street.jpg)／[後](after/6812-street.jpg) | 街寬由 10 m 至 20 m，中心偏移從 2.625 m 降至 0 |
| 西林巷 #103296 | [前](before/103296-street.jpg)／[後](after/103296-street.jpg) | 共用巷道街寬由 11.5 m 降至 4 m，市府名義路寬 4 m，道路面光柵跨度 3 m |
| 富貴街 #65411 | [前](before/65411-over.jpg)／[後](after/65411-over.jpg) | 左側牆面差從 2.904 m 降至 0.440 m |

標線檢查覆蓋 14,438 組線段、5,440 道行穿線及 1,225 組分隔設施。寧夏路獨立白線端點曾越過垂直停止線中心約 10.4 cm，仍在停止線色帶內。沿停止線法向回收白線，保留 5 cm 搭接，對真正穿越色帶、斜交、短線及虛線保留原始幾何。全圖重測未見中心線交叉、漏畫、超出柏油或被地形遮蔽的取樣。雙黃線 42,557 處間距樣本最大差 0.465 mm，曲率檢查的最大偏差 1.976 cm。[路口](mark-junctions.json)含 50 個箭頭、312 個示意機車框和 427 處分隔島端部，均通過幾何檢查。圖案數量不代表實地交通調查。

開間由 26,440 變成 26,452。26,155 個能直接配對，可通行的 25,884 個全部保留，原有 271 個未通過的開間仍在。另有 285 個退樣、297 個新開間，新開間均可通行。29 處跨磚共壁均可卸載後重建，105 處跨格共壁雙向掃掠 210 次均通過。15、30、45 輛車的號誌重播、82 處接送點與 30 張訂單共 60 段尋路另行檢查。

## 資料與範圍

遊戲使用 range-a，本次沿用原有公尺座標和投影。對照[上一版](../../taichung-9-2026-12-13/scale/)的同一批市府道路中心線 R0002、道路面 R0003、b114 建物外環及 [OpenStreetMap 貢獻者路網](https://www.openstreetmap.org/copyright)。按中點與前後 6 m 切三站法線，每 25 cm 讀取一次解析度 50 cm 的遮罩。街寬包含柏油、路緣、步道和分隔空間。步道和車道如何分配仍有推估，市府資料無法單獨證實現場標線、地籍界線或法定退縮。

- [306 個候選](selection.csv)逐段限定原始節點及方向。第一輪剔除 7 個來源或拓撲不符區間，另外 81 個無足夠淨空，8 個只剩過小的側移。第二輪 210 段有 16 段縮小部分來源面積，其中成都路也使斷面退出。另排除 1 段造成相鄰建物消失、2 段改變樣本集合，以及 2 段增加受阻開間。兩次試圖都沒有發布。
- [189 段實際修正](district.csv)以 [三站資料](stations.json)與[原始折點](sections.json)覆核。寬度與軸線只沿相符的區間套用，保留交會點、兩端及歷史 349 段。雙向道每車道至少 2.5 m，單行道至少 3 m。3 條低速共用巷道保留單排通行空間及既有車流限制。
- 49 段依幾何而非路名配對，限雙向地方道路、名義寬度至多 12 m、區間至多 125 m。三站各自只命中一條符合方向及位置的候選，方向絕對內積至少 0.994，每站距參考道路面中心不超過 1.95 m，折點距市府起訖連線不超過 2 m。這些區間只改寬度，保留原始名稱與路軸。若未來路種、量化折點、原始路幅或車道來源改變，須重新檢查。
- [全圖建物](building-delta.json)按原始來源合併分片，計算已扣內院的量化淨面積。[街側追蹤](setback-audit.csv)以 R0002 編號、方向、同一棟建物為條件。牆面位置差大於 2 m、間距差小於 1 m 時，兩者可能一起偏移。圖上「牆面待查」按斷面計數，報告則分左右街側。換棟、缺站或間距差變大均不算修復。
- [入口](frontage/entry-regression.json)只將門面、位置、法向、深度和開間一致的列互相比對。[標線](mark-summary.json)使用實際繪製後的線段，核對停止線、同向分隔線、雙黃線及跨格銜接。[189 條短程路測](drive.json)從校正後路段沿車道實際加速至少 12 m，不涵蓋每條街的全長。

## 複驗

使用 10A 提交中的程式與鎖定圖資。驗證器核對地圖、每筆來源、量測和同機位畫面。重建測量需本機市府資料和 OSM 原始檔，9A 及 10A 都要保留建圖器的 derived 目錄。舊地圖可由 9E 的 map-data.lock 取得，以下假設放在舊版目錄的 map/range-a。

```sh
npm run map:verify
node tools/research/verify-sections-10.mjs
node tests/e2e/section-view.mjs
npm run build
qa=docs/qa/taichung-10-2026-12-13/sections
base=docs/qa/taichung-9-2026-12-13/scale
out=tests/e2e/out/sections-10
mkdir -p "$out"
CITY_ROUTES="$qa/routes.json" CITY_ROUTE_COUNT=189 node tests/e2e/service-drive.mjs "$out/drive.json" dist
STREET_SHOTS="$qa/views.json" node tests/e2e/streets.mjs "$out/after"
node --import tsx tools/research/mark-space.mjs "$out" --junctions
node tools/research/entry-refresh.mjs "$out/frontage" public/map --9a
node tools/research/scale-view.mjs "$qa" "$out/scale-view.html" 9A
```

以下的 OLD 可指向獨立保存的舊圖目錄。正式輸出保存換行字元為 LF 的 CSV。入口與路面附加物以各自版本的實際發行資料為準。

```sh
SECTION_PROFILES="$out/old.jsonl" node --import tsx tools/research/road-sections.mjs "$out/old.csv" "$OLD/map"
SECTION_PROFILES="$out/current.jsonl" node --import tsx tools/research/road-sections.mjs "$out/current.csv" public/map "$base/current.csv"
cp data/osm/derived/section-profiles-range-a.json "$out/sections.json"
node tools/research/district-audit.mjs "$out" "$out/old.jsonl" "$out/current.jsonl"
node tools/research/section-candidates.mjs "$out/current.csv" "$out" "$out/current.jsonl" 9A
node tools/research/building-delta.mjs "$OLD" . "$out" "$base" 9A
```

以下接續重建寬路向量、中站牆面及街緣。寬路沿用先前的獨立對照編號，舊圖的建圖紀錄需在 OLD/derived 中。

```sh
mkdir -p "$out/reference"
GAME="$OLD/map" AUDIT="$OLD/derived/corridors-range-a.json" node --import tsx tools/research/wide-sources.mjs "$out/old.csv" "$out/old.jsonl" "$out/reference" "$base/wide-regression.csv"
node --import tsx tools/research/wide-sources.mjs "$out/current.csv" "$out/current.jsonl" "$out" "$out/reference/wide-sources.json"
node tools/research/wide-regression.mjs "$out/reference" "$out"
node --max-old-space-size=4800 --import tsx tools/research/building-retention.mjs "$out/retention.json" "$out/current.jsonl" "$out/rays.jsonl"
node tools/research/street-space.mjs "$out/rays.jsonl" "$out"
node tools/research/space-regression.mjs "$base" "$out" 9A
node tools/research/setback-followup.mjs "$base" "$out" 9A
node tools/research/setback-audit.mjs "$out" "$out" public/map/range-a/world.json data/osm/derived/building-changes-range-a.jsonl 9A
```

## 驗收紀錄

上述 189 段在本機 Chrome 的正式建置全部通過。最短前進 12.0005 m，最大橫向偏移 0.1752 m，最大單幀位移 0.3959 m，沒有觸發自動扶正。28 組成對畫面的機位與日夜設定一致。[離線查核圖測試](ui/checks.json)在寬 1440 和 390 像素通過搜尋、換版、篩選、空結果和鍵盤切換。可另看[桌面](ui/1440.jpg)與[手機版面](ui/390.jpg)。
