# 9A　台中道路斷面、建物退縮與車道

以 [8A 圖資](../../drive-8-2026-12-12/map/)與 8E 遊戲為對照。範圍是遊戲的 range-a。座標為遊戲本地投影，距離單位為公尺。臺中市政府 R0002 提供中心線和名義路幅，R0003 提供道路面，b114 提供建物外環。遊戲路網基於 [OpenStreetMap 貢獻者](https://www.openstreetmap.org/copyright)。街寬含人行道、路緣與分隔設施。三者無法單獨證明現場車道數、地籍線或每棟建物的法定退縮。

## 採用與排除

以 R0002 中點及前後各 6 m 進行三站比對。每站沿法線以 25 cm 間距切割解析度 50 cm 的面遮罩，選擇靠近軸線的街廓，取三站中位數。固定配對以 R0002 編號、道路、行政區、位置、方向、名義路幅和市府範圍都相同為條件。超差定義為遊戲與參考街寬相差大於 2 m。≥40 m 寬路另列向量切線，固定基準的兩處光柵超差保留原始判讀。

初篩 114 個新的節點區間，建圖時有 7 段未通過原路資料與拓撲檢查。試建後 26 段使至少一個市府來源的量化淨面積縮小或消失，4 段讓原本穩定的斷面不再可配對，其中兩段重疊。排除後保留 79 段，另重新校正永春東七路。7 個原路名為空的區間只採用方向、中心位置及三站路幅相符、沒有其他命中候選的路段，不替原路加上推測的名稱。4 段住宅共用巷道保留玩家通行。街廓側移沿原路回正，交會節點不移動。步道與柏油的寬度分配仍含推估。

- [逐段建物變化](building-profiles.csv)與[建物全圖統計](building-delta.json)按來源合併分片並扣除中庭。量化面積差不等同於拆遷。
- [街側清單](setback-audit.csv)固定中站和方向，另列新增同源案例。原先同源、牆面位置相差超過 2 m 但牆到道路的間距差小於 1 m 時，街緣與牆面可能一起移位。另保留[完整中站](spacing.csv)以檢視不屬於此條件的街側。
- [剩餘道路](section-candidates.csv)只用來排查。三站符合路段投影時仍可能存在同向分幅、支道或廣場。不得以此表自動改整條道路。
- [開間通行](frontage/entry-regression.json)以同一門面和開間比對，增退樣另列。新路線只在同一店面延後橫移，並檢查起點的車道淨距和雙向掃掠，沿用既有牆柱和碰撞幾何。
- [AI 車道](traffic-width.json)用相同的新圖重播新舊程式，檢查無車道數的實際分線、車身餘裕與已配對停止線。狹窄雙向路段不再安排兩列車流，公車和一般車分開檢核。半截停止線及轉彎動態不併入靜態淨寬判斷。
- [短途路測](drive.json)在每一段靠右行車，共用巷道沿中央。測試前載入鄰近磚，關閉車流，從起點加速至少 12 m。這項測試不代表已沿全路段駛過。

## 重跑

從專案根目錄使用鎖定圖資。已附的驗證程式核對圖資、版本、輸出和樣本。重建原始建物與三站證據另需兩版建圖器輸出的 data/osm/derived、政府及 OSM 本機資料。舊目錄包含 map/range-a 和 derived，應在建圖前另存。請以新輸出目錄保留舊版量測。

```sh
npm run map:verify
node tools/research/verify-scale-9.mjs
npm run build
out=tests/e2e/out/scale-9
base=docs/qa/drive-8-2026-12-12/map
mkdir -p "$out"
SECTION_PROFILES="$out/profiles.jsonl" node --import tsx tools/research/road-sections.mjs "$out/current.csv" public/map "$base/current.csv"
node tools/research/section-candidates.mjs "$out/current.csv" "$out" "$out/profiles.jsonl"
node tools/research/entry-refresh.mjs "$out/frontage" public/map --8a
node --import tsx tools/research/traffic-width.mjs > "$out/traffic-width.json"
node --import tsx tools/research/mark-space.mjs "$out"
qa=docs/qa/taichung-9-2026-12-13/scale
CITY_ROUTES="$qa/routes.json" CITY_ROUTE_COUNT=80 node tests/e2e/service-drive.mjs "$out/drive.json" dist
STREET_SHOTS="$qa/views.json" node tests/e2e/streets.mjs "$out/after"
```

## 結果

[互動查核圖](scale-view.html)可離線搜尋路名或編號，點選方向線查看各側牆面距離。可用 `node tools/research/scale-view.mjs docs/qa/taichung-9-2026-12-13/scale tests/e2e/out/scale-view.html` 重新產生。校正共 80 個區間，其中 39 段收窄、11 段放寬、30 段維持原寬調整位置。原有 11,911 個可比斷面全數保留，超差 721 降至 671（308 過寬，363 過窄），無新超差。絕對誤差第 90 百分位由 1.5 降到 1.25 m，中位數維持 0.25 m。

市府建物依來源合併後，372 筆增加、53 筆恢復，縮減和消失均為零，淨增 6,066.335 m²。固定追蹤 279 個街側，34 個牆面位置改善，25 個回到 2 m 內，仍需查核 254 個。永春東七路右側牆面位置差從 3.164 降到 0.647 m，左側間距差由 3.015 降到 0.515 m。[調整前](before/yongchun.jpg)和[調整後](after/yongchun.jpg)使用相同機位。

開間總數從 26,476 變為 26,440。有 26,285 個可直接配對，1 個恢復、0 個失去通路。另有 191 個退出及 155 個新增。最終 26,169 個可達，271 個未通過，其中原來的 273 個受阻開間有 1 個因門面改變退出。29 組跨磚接縫在卸載時封閉，載回後復通。跨格雙向掃掠 208 次均通過。

在相同 9A 圖資換用新車道計算，AI 多排汽車道的 287 段歸零，公車兩側餘裕不足 10 cm 的 22 段歸零。實測停止線涵蓋 6,395 條 AI 車道，仍有環中路四段圖界截斷的兩筆。15、30、45 車在三區各模擬 120 秒，開啟號誌時累計 514 次停等，沒有觀察到闖紅燈、重疊車對或停等車輛遺失。

地面標線掃描有[一組中心線相交](mark-crossings.csv)。柳川東路二段 63 巷的 10 cm 白實線端點穿過 40 cm 停止線中心 3.2 cm，仍位於停止線漆面內。未發現穿出停止線的延伸或雙黃線交叉。保留該筆量測並獨立驗證位置、類型及深度。
