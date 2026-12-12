# 台中 MINI 兜風　7A 至 7C 地圖比例與駕駛驗收

2026-12-12　`codex/taichung-map-game`　[86 組可拖曳的同機位對照](city-scale-2026-12-12/compare.html) · [6C-2 基準](2026-12-12-street-refinement.md)

**七處大型道路的向量斷面已收進 ±2 m，局部雙黃線偏折也已收進 2 cm。** 現在最值得繼續追的是 287 個街側的建物與路緣同步偏移、279 個尚未找到可行入口的開間，以及 14 個引道與物理地形高度過近的樣點。下方分別記錄固定樣本及改版後全圖，保留未命中、改變位置與退樣的數量。

| 版本 | 程式 | 獨立圖資 |
|---|---|---|
| 6C-2 | `97c0930` | `20261212-134638-7f14202` |
| 7C | 本報告所在提交，圖資鎖於 `aa49443` | `20261212-142714-19f660f` · `19f660f436929dbb8fdd62ae031fdce23d78e9a6` |

本機已從獨立版本取回圖資，核對 134 個 1 km 圖磚、骨架、整圖、地形及天際線。整圖 SHA-256 為 `4c4eff38ce8125a867b866ca49a395d0f89ea3efe48df0316fa9703aca91cb6e`。地圖範圍沿用 range-a。尺寸依專案的台中市 114 期末道路中心線 R0002、路面圖 R0003、b114 建物外框、地形與 [OpenStreetMap 貢獻者](https://www.openstreetmap.org/copyright)資料比對。本文以公尺為單位。建物外框可對照圖資，門面分格、開間用途、裝飾與通道寬度仍有遊戲推估成分。

## 7A-1　街側退縮與共用巷道 · `8c5d740`

先固定建物來源與路段，避免只看路緣到牆面的差距，漏掉兩者一起平移的情形。以原節點限定校正區間，新增 177 段街廓設定，調整中心線及必要的路寬。8 段無獨立步道與分向線的共用住宅巷道保留雙向拓撲，阻止 AI 將狹窄路面當成兩條可並行車道。

| 比對 | 本輪結果 |
|---|---|
| [原 472 側](city-scale-2026-12-12/setback-followup.csv) | 472 全數配對，185 側回到 2 m 內，287 側未改善。無來源替換、退樣、惡化或新增同類超差 |
| [多路交會](city-scale-2026-12-12/setback-followup.json) | 61 側中修正 25 側，仍有 36 側。此數包含在上述 472 側內 |
| [471 筆建物來源](city-scale-2026-12-12/building-delta.json) | 184 筆面積增加，共恢復 4,330.985 m²，287 筆不變 |
| [全圖逐來源異動](city-scale-2026-12-12/building-sources.csv) | 1,318 筆增加、87 筆重新出現、0 筆移除。來源 8017620416 減少 0.030 m²，計入損失後淨增 19,212.105 m² |

[全圖 23,822 個街側](city-scale-2026-12-12/spacing.json)中，能比對到相同來源的樣本由 17,791 增至 17,798。路緣到建物距離的絕對誤差 P90 由 1.769 降至 1.739 m，超過 2 m 的筆數由 1,430 降至 1,356。這個分布包含樣本變動。原本的 [39 個服務道路侵入點](city-scale-2026-12-12/service-replay.csv)重播，路軸穿牆及車身命中均為 0。

## 7A-2　分幅主線、側道與步道 · `8667f3d`

六處以外幅寬度或軸線調整，太原路沿既有外緣補足單側步行空間。保留對向車道、捷運軸、側道及已有的分隔。表列[中站向量寬差](city-scale-2026-12-12/divided-stations.csv)，正數表示遊戲較寬。前後各 6 m 另取一站，七處共 21 站及相鄰兩處 6 站皆在容許範圍內。

| R0002 | 道路 | 6C-2 | 7C |
|---|---|---:|---:|
| 4089 | 文心路四段 | +3.549 | −0.159 |
| 6645 | 洲際路 | +2.451 | +0.951 |
| 11621 | 環中東路二段 | +2.742 | +0.950 |
| 11897 | 太原路三段 | −2.743 | −0.731 |
| 96983 | 臺灣大道二段 | +3.800 | +0.035 |
| 100160 | 文心路三段 | +2.267 | +0.252 |
| 100213 | 文心路三段 | −2.283 | −0.283 |

- [139 處固定寬路](city-scale-2026-12-12/wide-regression.csv)的向量寬差超過 2 m 由 7 降到 0。光柵掃描仍有兩處，臺灣大道三段 97822 為 −2.25 m，文心路三段 100158 為 +7 m。對應向量差是 −1.859、−0.515 m，保留兩種讀值以便複核。
- [11,911 個固定道路斷面](city-scale-2026-12-12/current.csv)均維持相同 ID，光柵寬差超過 2 m 由 785 降至 759，無新超差。加入街廓鋪面後，舊工具曾把廣場算入路寬。修正分類後，重算的道路、寬路、建物距離及分站表與加鋪前逐檔相同。地表另以實際繪製網格驗收。

## 7A-3　高架、匝道與平面銜接 · `aa49443`

橋面坡度改採加上 DTM 的世界高度，連續段固定匯流與端點，保留原有道路層級。文心路四處捷運墩改成跨路門架，每處有兩隻柱腳及相應碰撞盒。共用巷道收寬處同步處理路面端帽。

- [前版調查](city-scale-2026-12-12/bridge-summary-before.json)與[新版調查](city-scale-2026-12-12/bridge-summary.json)涵蓋 119 條啟用高架路段。長度至少 1 m 的段落坡度超過 7% 由 110 降至 0，最高 6.837%。另列[原設定停用的 175 條路段](city-scale-2026-12-12/bridge-inactive.csv)，未開放行車。
- [421 處接縫](city-scale-2026-12-12/bridge-joins.csv)最大落差 8 mm，200 個開放端點沒有測到鋪面缺口。[277 處上下層交會](city-scale-2026-12-12/bridge-crossings.csv)最小淨高 4.475 m。高架標線取樣 40,834 次均找到承接橋面。
- [捷運柱腳](city-scale-2026-12-12/bridge-metro-piers.csv)與名義道路寬度重疊警示由 61 降至 54。395 個車行淨距樣本中，小客車最小 0.426 m，公車最小 0.076 m。仍要留意偏離車道中心時的碰撞。
- [6C-2 物理回放](city-scale-2026-12-12/bridge-drive-before.json)與[7C 回放](city-scale-2026-12-12/bridge-drive.json)固定 42 條主測路徑，通過由 36 增至 42。原先 4 條外緣與 2 條偏移路線發生車身接觸，現均為 0。另有 24 條對照，只有 7 條確實移除目標碰撞物，其餘為同條件重跑。
- [地形接觸表](city-scale-2026-12-12/bridge-contact.csv)仍有 14 個點低於物理地形超過 5 cm，最大約 8.37 cm。視覺地形另有下移，再對 667428330、667428331 兩個引道端補跑 [8 條車道與偏移路徑](city-scale-2026-12-12/contacts/bridge-drive.csv)，均無車身碰撞或離地幀。[入口日景](city-scale-2026-12-12/contacts/t74-entry.jpg)、[入口夜景](city-scale-2026-12-12/contacts/t74-entry-night.jpg)、[出口日景](city-scale-2026-12-12/contacts/t74-exit.jpg)和[出口夜景](city-scale-2026-12-12/contacts/t74-exit-night.jpg)未見明顯露底。兩個機位無法排除其他角度及車速的問題，14 點保留為警示。

## 7B-1　騎樓入口與圖磚邊界 · `99dcb3d`

以樹木開啟、停放機車關閉的預設場景驗證，排除動態車輛。沿用直進與偏移入口測試。額外路徑使用半徑 0.32 m、總高 1.70 m 的膠囊雙向掃掠，從門外 1.5 m 至後牆前 0.35 m。僅在來源開間、路段、端點、進深和共用開口仍一致時繪出方向提示。

| [原 307 開間逐筆追蹤](city-scale-2026-12-12/frontage/entry-regression.csv) | 數量 |
|---|---:|
| 另有可行入口 | 34，含 7 個偏移、17 個同店轉入、10 個相鄰騎樓轉入 |
| 鄰棟仍阻擋受測路徑 | 271 |
| 原門面已變，未計改善 | 2 |

[新舊可比的 25,972 個開間](city-scale-2026-12-12/frontage/entry-regression.json)由 25,667 增為 25,701 個可通行，原有通道流失 0。新版共 26,471 個開間，直進通過 26,111 個，偏移新增 47 個，補充路徑新增 34 個。加計 8 個新受阻樣本後，仍有 **279 個**未找到通行路徑。這只代表所測路線，不能推定整棟封閉。

[接縫測試](city-scale-2026-12-12/arcade-seams.json)確認 6,165 個共有壁開口，104 個跨 250 m 分塊，其中 29 個跨 1 km 圖磚。208 次跨格雙向掃掠通過，逐側卸載恢復實牆 58 次，重載開通 58 次。全卸載後 104 組均沒有殘留碰撞體。

## 7B-2　街屋面寬、立面與進深 · `2e8eb41`

[同圖分格比對](city-scale-2026-12-12/facade/summary.json)依 b114 的 B1B=3 連棟透天類別回查。入選店面 13,410 筆、住宅 19,921 筆，有效面寬中位分別為 4.500、4.441 m，樓層中位均為 3 層。遊戲保留 3.2 m 層高、住宅門廊 0.68 m、騎樓 1.05／1.55／1.75 m 三級進深。面寬取遊戲選出的臨街牆段，不能當作現地逐戶量測。

- 逐實柱分配橫招，兩端各退 0.30 m，按圖集比例限制寬度。橫招 23,561 增至 26,471 面，總招面面積減少約 24.7%，跨中柱投影由 6,275 降至 0。夜間亮度沿用開間編號。
- 上層窗組收在各開間內，女兒牆遮罩以完整樓層截止。依網格與著色公式推算，切窗住宅 12,645 面、店面 2,855 面、女兒牆殘窗 523 棟及超過 4.3 m 的單片門板 5,430 面均歸零。這些是幾何與材質檢查，仍可能從特定角度看到遮蔽。
- [正前方 3 m 視線檢查](city-scale-2026-12-12/frontage/obscured.csv)有 553 面橫招與 975 個直招面受遮。未移除真實樹木或鄰棟來提高可見率。

## 7B-3　街廓空間與地表 · `c9e05ed`

[逐筆來源](city-scale-2026-12-12/space/sources.csv)涵蓋 2,697 筆候選。保留 1,257 筆，裁為 1,407 片，共 315,471.83 m²，其中廣場 164 片、街角 22 片、灌草空地 12 片、停車通道 296 片、公園步道 913 片。府前廣場、歌劇院前、崇德路街角和臺中公園可在對照頁檢視。

[來源與裁切](city-scale-2026-12-12/space/summary.json)扣除建物、道路、水域、街道物件及重複區域。停車通道與公園步道的示意寬為 3.5 與 1.6 m。保留原車流、碰撞與導航資料，未猜測車格數、地籍或未標示的空地用途。鋪面資料與圖資版本綁定，重建圖資時須重新裁切。

[實際網格](city-scale-2026-12-12/space/mesh.json)依分塊和地形對角線細分後共 146,334 個三角形，併入原有地表批次。585,336 個頂點與面心取樣沒有穿地或越界，最大層高誤差 0.125 mm 以內。新增來源檔 699,048 bytes，增加下載及解析量。

## 7C　駕駛近景、材質與標線

- 平面和高架柏油共用世界座標固定的顆粒紋理。人行道、廣場與門前鋪面加入近距離接縫。透過多層紋理、像素覆蓋率與距離淡出抑制遠處閃爍。標線、綠地和水面維持原色。橋面未套用地面路燈光暈。
- 雙黃線先平滑共用中軸再產生兩側。密集彎道只在兩邊都有足夠車道空間時延長平滑距離。[同圖修正前](city-scale-2026-12-12/mark-summary-before.json)與[修正後](city-scale-2026-12-12/mark-summary.json)共有 1,356 條雙黃線單線。偏差超過 2 cm 由 4 條、26 點降至 0，峰值 3.374 降至 1.976 cm，雙線間距最大誤差 0.465 mm。
- 大墩路 628596095 的白實線末端在量化後越過停止線中心約 11 mm，現於停止線內保留 5 cm 搭接。全圖 14,401 段標線來源均有對應幾何，受測異常交叉、鋪面內雙黃線缺口與離開柏油長度均為 0。

## 驗收範圍與可重跑證據

| 驗收 | 本機結果 |
|---|---|
| 建置、單元與研究測試 | TypeScript 和 Vite 建置通過，80 個測試檔共 789 項通過，研究工具 8 項通過。全圖頂點檢查維持所有共用點逐一驗證，門架改按兩隻碰撞柱腳計數 |
| [本輪道路](city-scale-2026-12-12/city-drive.json) · [既有斷面](city-scale-2026-12-12/profile-drive.json) · [服務道路](city-scale-2026-12-12/drive.json) | 最終建置在 Chrome 關閉車流，183、51、39 條短程回放全部通過。每條至少前進 12 m，最大橫向漂移 0.0675 m，未自動翻正。這是定點回歸，並未逐條跑完全長 |
| [任務](city-scale-2026-12-12/routes.json) · [車流](city-scale-2026-12-12/traffic.csv) · [號誌](city-scale-2026-12-12/signal-audit.json) | 82 個地點、60 個任務路段有效，56 組車流測試無碰撞。4,999 處號誌配對 4,929 處，70 處未配對，群組衝突 0 |
| [城市細節](city-scale-2026-12-12/city.json) · [跨區載入](city-scale-2026-12-12/travel.json) | 323,878 個街道細節頂點未侵入受測道路、行穿線或路口。地圖與直接移動 12 組無執行錯誤 |
| [固定機位](city-scale-2026-12-12/compare.html) · [畫質切換](city-scale-2026-12-12/quality/capture.json) | 24 組新增與 62 組舊機位，均以 1280×720 產生，前後相機座標與日夜相符。390 與 1440 像素寬完成逐張載入、拖曳及搜尋。另開車流測試門架、鋪面、夜間店面，在平衡、低、高、回平衡共 12 次擷取均通過 |

主程式建置約 6.14 MB，gzip 約 2.29 MB，Vite 仍提示單一輸出過大。畫質切換與幾何回歸無法替代不同 GPU、實機長時間幀率及真人駕駛測試。上述結果限本機，未合併主線、更新共用圖資分支或部署。

### 重跑方式

使用配對的 `map-data.lock`、Node 22 與既有地圖來源。驗收讀取已保存的 CSV、JSON 及圖片。生成新資料時以獨立輸出目錄保存，舊版固定樣本維持原樣。街廓資料另需本機原始 OSM，b114 對照需本機 DBF。

```sh
npm run map:verify
npm run build
npm test -- --maxWorkers=2
node --test tools/research/*.test.mjs
node tools/research/verify-city-scale.mjs
out=$(mktemp -d)
base=docs/qa/street-refinement-2026-12-12
qa=docs/qa/city-scale-2026-12-12
node --import tsx tools/research/bridge-survey.mjs "$out" public/map/range-a data/osm/raw/range-a/range-a_area.json
node --import tsx tools/research/bridge-drive.mjs "$out"
node --import tsx tools/research/bridge-drive.mjs "$out/contacts" public/map/range-a --contacts
node --import tsx tools/research/frontage-space.mjs "$out/frontage" public/map "$base/frontage/fronts.csv" --plan
node tools/research/entry-regression.mjs "$base/frontage" "$out/frontage"
node --import tsx tests/e2e/arcade-seams.mjs "$out/arcade-seams.json"
node --import tsx tools/research/facade-scale.mjs "$out/facade"
node --import tsx tools/research/open-space.mjs "$out/space"
cmp "$out/space/open-space.json" src/world/gen/open-space.json
node --import tsx tools/research/open-mesh.mjs "$out/space/mesh.json"
node --import tsx tools/research/mark-space.mjs "$out"
CITY_ROUTES="$qa/city-routes.json" CITY_ROUTE_COUNT=183 node tests/e2e/service-drive.mjs "$out/city-drive.json" dist
PROFILE_ROUTES="$qa/profile-routes.json" node tests/e2e/service-drive.mjs "$out/profile-drive.json" dist
node tests/e2e/service-drive.mjs "$out/drive.json" dist
STREET_SHOTS="$qa/focus.json" node tests/e2e/streets.mjs "$out/focus"
STREET_SHOTS="$qa/focus.json" node tests/e2e/streets.mjs "$out/quality" portal,grain,shops-night --quality
STREET_SHOTS="$qa/contacts.json" node tests/e2e/streets.mjs "$out/contacts"
```
