# Taichung MINI Drive — QA 問題追蹤清單

> 本文件為三個專責 Session 的共用交接板：
> - **主開發 Session**：負責新地圖區域、交流道階段擴展（如階段二太原交流道）、新景點與新玩法功能。
> - **QA Session（唯讀巡檢）**：不修改遊戲核心碼，專責以 Playwright + 真實 Chrome 系統性巡檢全地圖與回歸測試，將發現的問題（含座標、截圖與重現方式）新增至本清單。
> - **修 Bug Session（專責修復）**：依本清單逐條分析根因、實作修復、實機 Chrome 截圖複驗通過後更新狀態。

---

## 專案共通規範（各 Session 必守）
- 回覆使用者一律使用**繁體中文**；Git commit message 必須使用**英文**（`docs/decisions/0021-github-public-repo.md`）。
- 工作區內未追蹤的 `參考/` 資料夾**絕對不可 `git add` 或提交**。
- 推送 GitHub 前先 `gh auth switch --user Nailai-AI-DLL`，推完立刻切回 `gh auth switch --user Cooperfu615-Desinger`。
- 所有 3D 視覺與道路修正，必須以**真實 Chrome 截圖（`read_file` 肉眼檢查）**確認無誤後才可回報完成或 push。

---

## 待修復問題（Open）

### [BUG-001] P0 — 台 74 中清地下道口高架橋直接懸空斷頭、下方平面道路斷裂成空白灰地
- **狀態**：`FIXED`（待 QA 複驗／待確認後 commit）
- **位置**：中清地下道（中清路二段／環中路一段交會處，台 74 轉入地下道兩端）
- **參考截圖**：
  - `/Users/cooperfu/.gemini/antigravity/brain/6d00a196-3bd3-465e-a48f-2a74a05b8e2f/.user_uploaded/media_1796130239947_fead54d8.jpg`
  - `/Users/cooperfu/.gemini/antigravity/brain/6d00a196-3bd3-465e-a48f-2a74a05b8e2f/.user_uploaded/media_1796130290557_052329ad.jpg`
- **現象**：
  1. 台 74 主線從 `8.5 m` 高架進入中清地下道前沒有平順下坡，橋面與護欄直接在半空中垂直切斷懸空，車輛開過去會直接墜落。
  2. 地下道口下方與兩側平面道路之間出現一大片空白灰地，柏油路面突然中斷。
- **確認根因與修復內容**：
  - `src/map/elevated.ts`：`assignElevatedRoads` 原僅解除不同 `topTargetY` 高架層高交會（`hs.size > 1`）的鎖定，未收集 `isElevatedType && isUnderpass` 的地下道端口節點，導致相接的四條 `trunk` 路段在地下道口直接懸空斷於 `8.5 m`。現已收集 `underpassNodes`、將銜接端口鎖定 `0 m` 並在 `MAX_RAMP_SLOPE_M`（`180 m`）內沿主線 `nodeTopHeights` 解除鎖定進行調和鬆弛，形成 `8.5 → 0 m` 平順 S 曲線斜坡；同時主線過渡區僅沿主線鄰邊鬆弛，防止旁側 `*_link` 匝道下拉主線坡度。
  - `tools/map-build/build.ts`：統一 `trunk && oneway`（含地面段 `中清地下道`）為 `9.6 m / 3 車道` 並重建 `range-a` 圖資（`world.json` / `index.json` / `tiles/*.json`），使地下道口平面與高架斜坡寬度、車道標線與縱剖面 100% 無縫銜接（真實 Chrome 截圖複驗東西兩端皆已消除懸空與灰地斷裂）。
- **QA 實機複驗（2026-12-01）**：`主體懸空墜落已修復 ✅`，東口 `(-173.0, -3837.2)`（`02-t74/18-zhongqing-east-portal-chase.jpg`）與西口 `(-619.3, -3634.8)`（`02-t74/20-zhongqing-west-portal-after-drive.jpg`）均可平順行駛上下坡道；**但仍遺留**路燈燈頭貫穿右側隔音牆、底層 `(-401.0, -3750.0)` 車道內長樹／紊亂標線及西口側街橫切等衍生問題（已另立案追蹤為 `[BUG-009]` 與 `[BUG-012]`）。

### [BUG-002] P1 — 遠景山脈懸空浮在藍天之上，與地面地平線斷開
- **狀態**：`FIXED`（二輪續調完成，真實 Chrome 複驗通過 ✅）
- **位置**：全地圖高架視角（尤其台 74 `8.5 m` 高架沿線往遠方看）
- **參考截圖**：
  - `/Users/cooperfu/.gemini/antigravity/brain/6d00a196-3bd3-465e-a48f-2a74a05b8e2f/.user_uploaded/media_1796130010135_6da471e7.jpg`
- **現象**：
  - 地表 Chunk 在載入半徑（約 600–800 m）外切斷露出藍色背景，上方浮著一條與地面斷開的低面數鋸齒狀山脈，中間露出一大條刺眼藍天縫隙。
- **確認根因與修復內容**：
  - `src/render/scene.ts`：`hasTerrain` 模式下原只在 `y = -45` 放置低平面，且地圖北界 `minZ = -4000` 距離台 74 僅 `120 m`，造成北向視角地面陡斷露空；新增 `outerTerrainSkirtGeometry` 沿邊界外延 `GROUND_MARGIN`（`1000 m`）真實地表高程與大氣霧銜接。
  - `src/render/mountains.ts` & `src/main.ts`：將山脈底緣下延至 `-5.0°`、整體山脊壓低 `0.7°`（`yDrop`）、柔化山腳底色（`lerp(horizon, 0.28)`）並將霧融帶調至 `-2.4° ~ +0.45° + 0.3°*b`（同步放寬低脊剔除門檻），使大肚山等低平山脈自然貼合地平線霧帶不再呈薄浮條狀；同步以半徑 `1440 m` 地平線霧色底盤（`createHorizonSkirt`）與日照／夜景即時同步色票（二輪真實 Chrome 截圖 `bug002_west_dadu.jpg` 往西望大肚山已平順貼地融霧）。
- **QA 實機複驗（2026-12-01）**：
  - 於太原 `8.5 m` `(6164.6, 43.0)` 及潭子 `14.0 m` `(4002.0, -3897.9)` 高架視角（`02-t74/12-tanzi-14m-top-chase.jpg`、`06-skyline/01-t74-look-east-dakeng.jpg`、`06-skyline/03-t74-look-west-dadu.jpg`、`06-skyline/05-t74-14m-look-east.jpg`）實測：藍天底色已改為淡灰白色霧面底盤，但遠景低面數鋸齒山脈下緣與近景城市／地表之間仍保留一條相當寬的亮白霧斷帶，尤其往西看大肚山方向呈現「整條薄山稜浮在霧海之上」的視覺落差，尚未完全貼合地面。
- **QA 二輪實機複驗（2026-12-06）**：`複驗通過 ✅`（`06-skyline/03-t74-look-west-dadu.jpg` 與 `06-skyline/05-t74-14m-look-east.jpg` 山脈底緣已自然漸層融入地平線霧帶，無藍天縫隙或懸空薄條）。

### [BUG-003] P1 — 環中東路一段／大新路 43 巷交會處護欄消失、防眩板飄在柏油上、左隔音牆破大洞
- **狀態**：`FIXED`（QA 實機複驗通過 ✅）
- **位置**：台 74 環中東路一段／大新路 43 巷附近（有迴轉道／橋面交會處）
- **參考截圖**：
  - `/Users/cooperfu/.gemini/antigravity/brain/6d00a196-3bd3-465e-a48f-2a74a05b8e2f/.user_uploaded/media_1796129977319_de527562.jpg`
- **現象**：
  - 交會處中央護欄整段消失，原本立在護欄頂部的綠色防眩板直接漂浮在柏油路面上，左側外側隔音牆裂開一個大缺口。
- **確認根因與修復內容**：
  - `src/world/gen/geom.ts` & `src/world/gen/elevated-road.ts`：分塊裁切（`clipPolyline` / `clipPolyline3D`）在壓線點 `x = 4750` 處產生零長度重複頂點，導致 `miterEdges` 算出 `[0, -1]` 假法向量與 `2.5×`（`12 m`）尖刺破面，將防眩板甩入車道並使鄰段略過左側隔音牆造成破洞；現已於裁切端與 `addElevatedRoads` 雙重濾除重複頂點並強化 `miterEdges`。
  - `src/world/gen/elevated-road.ts`：`findOppositeMedianGap` 原允許高達 `1.8 m` 的對向高程差，使此處爬升至 `10.2 m` 的西行橋面跨過 `8.7 m` 東行橋面鋪設水平 `medianDeck` 蓋板、將低層中央護欄埋進路面並只露出防眩板；已將高程差門檻收緊至 `0.35 m`，分層爬坡處兩橋各自獨立保留完整內側護欄與隔音牆（真實 Chrome 雙向實測複驗無破洞、無浮板）。
- **QA 實機複驗（2026-12-01）**：
  - 經實機於 `(4740.0, -3827.6)`、`(4912.1, -3825.4)`、`(5022.0, -3824.4)`、`(5176.0, -3810.5)`、`(5548.0, -3756.0)` 東西雙向巡檢（`07-followup/05-bug003-4740-top.jpg`、`06-bug003-5022-top.jpg`、`07-bug003-5176-top.jpg`），中央護欄與兩側隔音牆皆連續完整，未再重現浮空防眩板或大破洞（僅交界線處仍有細裂接縫，統一歸入 `[BUG-008]`）。

### [BUG-004] P1 — 潭興路一段／洲際路一帶（東西向與微彎處）中央護欄單雙牆跳動、露底與路燈切換異常
- **狀態**：`FIXED`（原點位複驗通過 ✅；同類分塊錯位與單側缺牆另見 `[BUG-008]`／門架錯位見 `[BUG-010]`）
- **位置**：
  - 潭興路一段 266 巷附近（圖 1）
  - 洲際路／四平路二段附近（圖 4、5）
- **參考截圖**：
  - `/Users/cooperfu/.gemini/antigravity/brain/6d00a196-3bd3-465e-a48f-2a74a05b8e2f/.user_uploaded/media_1796129908450_4ba19c6c.jpg`
  - `/Users/cooperfu/.gemini/antigravity/brain/6d00a196-3bd3-465e-a48f-2a74a05b8e2f/.user_uploaded/media_1796130111688_f79404e3.jpg`
  - `/Users/cooperfu/.gemini/antigravity/brain/6d00a196-3bd3-465e-a48f-2a74a05b8e2f/.user_uploaded/media_1796130144336_4c3b1be1.jpg`
- **現象**：
  1. 潭興路一段彎道處雙向分開略寬時，中央分隔帶出現大空洞看穿到底下平面道路，護欄出現斷口。
  2. 洲際路東西向段變成雙道平行中央護欄（中間夾縫）＋左右兩側各立單臂路燈，或單一護欄偏向其中一側未居中。
- **確認根因與修復內容**：
  - `src/world/gen/elevated-road.ts`：
    1. `findOppositeMedianGap` 原未檢查縱向距離（彎道上會誤配到 `200+ m` 外對向段造成護欄偏斜），且淨距門檻 `[-1.2, 7.5]` 同時排除了緊靠重疊的洲際路（`-1.75 m`）與潭興路寬彎道（`7.65 m`）；已加入縱向距離 `<= 12.0 m` 限制與最小歐氏距離篩選，並將 `maxMedianGap` 擴展為 `[-3.5, 8.5]`（`vertexBridgeOut` 上限同步提高至 `4.8 m` 且封閉 `medianDeck` 起訖端面），徹底消滅雙牆與中央露底空洞。
    2. `ownsCentral` 改由 `dir - oppDir` 差向量判定，數學上嚴格反對稱，消除東西向微彎處雙牆並列或無牆斷口及單雙臂路燈來回跳動。
    3. 負淨空（如洲際路 `-1.75 m`）時將柏油內緣、黃線、車道線、左側箱梁緣與門架指示牌左柱同步內縮對齊共用中央護欄中心線，避免路面 Z-fighting、吞黃線或門架柱插進對向車道。
- **QA 實機複驗（2026-12-01）**：
  - 原潭興路彎道 `(6034.3, -3391.8)`／`(6270.4, -3131.6)` 及洲際路 `(2100.0, -3876.1)`／`(2500.0, -3876.1)` 實機複驗已消滅雙牆並列與露底空洞（`07-followup/09-bug004-tanxing-nb-top.jpg`、`10-bug004-zhouji-eb-top.jpg`）；但同一套護欄／蓋板邏輯在**台 74 南屯段與光明陸橋**仍發生嚴重的「S 型錯位黑洞＋單側無護欄」（詳 `[BUG-008]`），且門架左柱在潭興路 `(6270.4, -3131.6)` 等多處仍落入對向黃線柏油（詳 `[BUG-010]`）。

---

## QA 全圖自動化巡檢新發現（2026-12-01 新增）

### [BUG-005] P0 — 台 74 線太平交流道北側高架支線 (`osm=205582594`) 南端懸空垂直斷頭、匯流端護欄突入車道且緊鄰建築穿模
- **狀態**：`VERIFIED`（2026-12-06 QA 實機複驗通過 ✅：`02-t74/03b-taiping-dangling-stub-inspect.jpg`、`04-taiping-north-narrow-top.jpg` 確認斷頭支線、建築穿模與匯流尖角已全數清除）
- **世界座標**：
  - 南端懸空斷頭端點：`(5375.5, 2243.8)`（高程 `8.5 m`）
  - 支線實駕測點：`(5416.0, 2157.1)`（朝向 `205.2°` 南下）
  - 北端匯入主線狹窄段：`(5556.0, 1811.1)`（匯入端點 `(5581.5, 1739.7)`）
- **重現位置**：台 74 線太平交流道段（`市民大道一段`／`環中東路四段` 交會處上方）
- **現象**：
  1. `osm=205582594`（名稱「太平交流道」）僅北端併入台 74 主線，南端在 `(5375.5, 2243.8)` 直接於 `8.5 m` 半空中無端蓋垂直切斷懸空，下方即為市民大道一段斑馬線與交叉口，無銜接斜坡或封閉牆；
  2. 支線旁一棟米色高樓轉角直接切入高架外側護欄；
  3. 實車於 `(5416.0, 2157.1)` 往南駛向斷頭時，狹窄單向支線上出現黃色 AI 計程車正面迎擊相撞彈回（`endSpeedKmh = -18.6`）；
  4. 北側匯入點 `(5556.0, 1811.1)` 護欄尖角刺入主線右車道，門架左立柱卡在兩道護欄極窄夾縫中。
- **確認根因與修復內容**：
  - `src/map/elevated.ts`：`osm=205582594` 在 OSM 中被標記為 `trunk` 而非 `trunk_link`，繞過了階段一隱藏交流道匝道的 `isInterchangeRampEnabled` 過濾。現已新增 `isInterchangeRampWay(highway, name)` 將名稱含「交流道」的 `trunk`/`motorway` 支線納入匝道控管（階段一隱藏，階段二開啟時則歸入 `rampIndices` 自動接坡落地），並重建 `range-a` 圖資（真實 Chrome 截圖 `bug005_taiping_stub.jpg` 確認斷頭支線、建築穿模與匯流尖角已完全消失）。
- **截圖路徑**：
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/02-t74/03b-taiping-dangling-stub-inspect.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/02-t74/04-taiping-north-narrow-top.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/07-followup/01-taiping-stub-drive-chase.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/07-followup/01-taiping-stub-drive-after-drive.jpg`

### [BUG-006] P0 — 國道一號與台 74 線地圖裁切邊界高架端點未設封閉護欄，直駛衝出懸空斷崖
- **狀態**：`VERIFIED`（2026-12-06 QA 實機複驗通過 ✅：`03-n1/10-north-bound-after-drive.jpg`、`07-followup/02~04-*-after-drive.jpg` 確認 4 處邊界皆已封閉紅白紐澤西護欄）
- **世界座標**：
  - 國道一號北端（`z = -4000`）：`(-1013.5, -4000.0)`／`(-989.1, -4000.0)`（`y = 6.0 m`；實測點 `(-1052.9, -3953.7)` 往北駛至 `(-1048.3, -3957.2)`）
  - 台 74 大里／霧峰南端（`z = 4000`）：`(4697.1, 4000.0)`／`(4708.2, 4000.0)`（`y = 8.5 m`；實測點 `(4753.8, 3870.2)` 往南推進至 `(4745.5, 3889.8)`）
  - 同類開放邊界端點（由 `world.json` 確認座標）：台 74 南屯烏日南端 `(-4086.3, 4000.0)`／`(-4070.5, 4000.0)`（`y = 8.5 m`）；國道一號西界南端 `(-4100.0, 1777.7)`／`(-4100.0, 1647.6)`（`y = 6.0 m`）
- **重現位置**：高速公路與快速道路觸及 `world.json` 裁切邊界（`z = ±4000`、`x = -4100`）處
- **現象**：高架橋面抵達世界邊界時在半空中直接切斷敞開，前方無橫向封閉護欄、緩衝水桶或提示看板，玩家直行即衝出高架墜入地圖邊外。
- **確認根因與修復內容**：
  - `src/world/gen/elevated-road.ts`、`src/world/chunks.ts`、`src/world/streamer.ts`：將 `world.json.meta.bounds` 傳入 `buildChunk` → `addElevatedRoads`，凡高架端點距世界邊界 `≤ 2.0 m` 者，自動於內側 `0.8 m` 處建立橫向封閉混凝土紐澤西護欄與紅白相間警示條（並同步納入 Rapier 物理碰撞盒 `barrierMb`），徹底防堵駛出懸崖墜落（真實 Chrome 截圖 `bug006_n1_north_barricade.jpg` 與 `bug006_dali_south_barricade.jpg` 複驗雙向車道皆已完整封閉）。
- **截圖路徑**：
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/03-n1/10-north-bound-after-drive.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/07-followup/02-dali-south-bound-after-drive.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/07-followup/03-nantun-edge-south-top.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/07-followup/04-n1-south-bound-chase.jpg`

### [BUG-007] P1 — 國道一號跨越臺灣大道南下方向右側護欄與隔音牆破大缺口、對向護欄內縮突兀且路面出現綠色錯位細線
- **狀態**：`VERIFIED`（2026-12-06 QA 三輪實機複驗通過 ✅：`03-n1/05-taiwanblvd-cross-sb-chase.jpg` 確認右側隔音牆 `0.3 m` 細綠縫與橫貫車道細線已完全焊合消除）
- **世界座標**：`(-2957.2, -1022.8)`（朝向 `218.8°`，高程 `6.0 m`）
- **重現位置**：國道一號主線南下方向跨越臺灣大道四段上方
- **現象**：
  1. 右側混凝土護欄與半透明隔音牆整段突然中斷約 `10–15 m`，切面整齊暴露出缺口與後方綠地；
  2. 缺口位置外側兩車道上出現一條橫穿柏油的亮綠色細線；
  3. 左側中央分隔護欄於該處突兀向內縮進一階，露出直角灰色端面。
- **確認根因與修復內容**：
  - `src/world/gen/elevated-road.ts`：`isSideInMergeZone` 誤將國道一號同向主線接續段判為匯流缺口而略過右側護欄與隔音牆；現已於同向主線續接（`trunk`/`motorway` 且 `dirDot > 0.85`）略過缺口判定。
  - `src/world/gen/elevated-road.ts`（三輪補充）：`findBoundaryContinuation` 原限制 `ctx.osmId === selfPiece.osmId`，導致不同 OSM way 首尾相接處各自以直角收邊露出 `0.3 m` 綠縫；現改以同級 `highway` 同向續接共用斜接向量，徹底焊合接縫。
- **截圖路徑**：
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/03-n1/05-taiwanblvd-cross-sb-chase.jpg`

### [BUG-008] P1 — 台 74 南屯中段分塊界現 S 型錯位台階與黑洞、南屯南端與光明陸橋中央護欄單側缺失且邊緣綠條閃爍
- **狀態**：`VERIFIED`（2026-12-06 QA 三輪實機複驗通過 ✅：`07-followup/03-nantun-edge-south-after-drive.jpg` 南屯最南端雙橋全程具對稱雙內護欄、`02-t74/21-beitun-kenan-chase.jpg` 科湳北側接縫細裂完全消除，且 `07-followup/09-bug004-tanxing-nb-top.jpg` 潭興段無回歸）
- **世界座標**：
  - `(-3693.8, 1510.0)`（台 74 南屯公益／五權西路段，`z = 1500` 分塊交界處，朝向 `192.7°`）
  - `(-3947.1, 3519.9)`（台 74 南屯南端近烏日，朝向 `201.0°`）
  - `(-2369.9, -554.9)`（光明陸橋橋頂，朝向 `310.0°`，`relY = 9.26 m`）
  - 同類 `250 m` 分塊細裂線：`(-1189.8, -3393.5)`（科湳北側）、`(5176.0, -3810.5)`／`(5548.0, -3756.0)`（環中東路一段）
- **重現位置**：台 74 南屯段、光明陸橋橋頂及 `250 m` Chunk 邊界
- **現象**：
  1. `(-3693.8, 1510.0)` 分塊交界處高架中央帶出現階梯狀「S 型護欄錯位」及正中央多處鏤空「黑色空洞」直接看穿高架結構；
  2. `(-3947.1, 3519.9)` 南下車道內側黃線旁整排沒有中央水泥護欄，僅靠寬大灰蓋板連至對向護欄，並沿黃線出現綠色塊狀 Z-fighting；光明陸橋 `(-2369.9, -554.9)` 亦呈同樣單側無護欄的不對稱結構；
  3. 科湳北側 `(-1189.8, -3393.5)` 與環中東路 `(5176.0, -3810.5)` 分塊界可見橫貫路面與護欄的裂紋細縫。
- **確認根因與修復內容**：
  - `src/world/gen/elevated-road.ts`：將 `ELEVATED_ROAD_CFG.maxMedianGap` 收緊至 `4.5 m`（保留潭興段 `0.39–3.7 m` 單牆共構，讓南屯段與南端邊界 `4.8–10.5 m` 雙分體高架全程各自擁有對稱內側護欄），並放寬 `findBoundaryContinuation` 支援不同 OSM way 同向續接（如科湳北側 `979805500` 接 `979805501`），徹底消除分塊與路段交界細裂。
- **截圖路徑**：
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/02-t74/24-nantun-mid-top.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/02-t74/25-nantun-south-top.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/04-arterials/02-guangming-overpass-top-top.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/02-t74/21-beitun-kenan-chase.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/07-followup/07-bug003-5176-chase.jpg`

### [BUG-009] P1 — 平面道路路燈燈頭水平穿透高架道路與地下道斜坡隔音牆，直接伸入車道內
- **狀態**：`VERIFIED`（2026-12-06 QA 實機複驗通過 ✅：`02-t74/18`、`20`、`03-n1/01`、`07` 隔音牆穿模路燈已全數清除）
- **世界座標**：
  - 台 74 中清地下道東口斜坡：`(-173.0, -3837.2)`（`relY = 6.18 m`）
  - 台 74 中清地下道西口斜坡：`(-619.3, -3634.8)`（推進至 `(-603.8, -3642.6)`）
  - 國道一號南屯南段北上：`(-4080.4, 1599.5)`（`relY = 6.59 m`）及南下 `(-4087.1, 1519.5)`
  - 國道一號中清／大雅段：`(-2369.9, -2304.0)`（`relY = 6.73 m`）
- **重現位置**：鄰接平面平行道路或側街的高架／地下道斜坡外側隔音牆沿線
- **現象**：下方地面路燈燈臂（約 `6–8 m` 高）建置時未排除與鄰近高架橋體／地下道斜坡的空間重疊，導致白色燈頭水平穿透隔音牆直接伸入高架外車道路肩。
- **確認根因與修復內容**：
  - `tools/map-build/build.ts`：於 `assignElevatedRoads` 完成後加入圖資建置期家具清理，凡平面路燈燈桿或燈臂延伸端（`+2.1 m`）落入高架橋面／地下道斜坡（`0.35–11.5 m`、`halfW + 2.4 m`）淨空內者全數剔除（共移除 `119` 支穿牆路燈，`3526 → 3407`），並重建 `range-a` 圖資（真實 Chrome 截圖 `bug009_zhongqing_lights.jpg` 複驗隔音牆乾淨無穿模燈頭）。
- **截圖路徑**：
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/02-t74/18-zhongqing-east-portal-chase.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/02-t74/20-zhongqing-west-portal-after-drive.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/03-n1/01-south-bound-chase.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/07-followup/04-n1-south-bound-chase.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/03-n1/07-daya-zhongqing-chase.jpg`

### [BUG-010] P1 — 高架門架指示牌鋼柱錯位，直接插在柏油路肩或切穿中央護欄邊緣
- **狀態**：`VERIFIED`（2026-12-06 QA 實機複驗通過 ✅：`03-n1/01`、`06`、`09` 及 `07-followup/09-bug004-tanxing-nb-chase.jpg` 門架雙柱皆已正落護欄頂部中心）
- **世界座標**：
  - 台 74 太平北側縮窄處：`(5556.0, 1811.1)`
  - 台 74 潭興路一段彎道：`(6270.4, -3131.6)`
  - 國道一號南屯段：`(-4080.4, 1599.5)`
  - 國道一號西屯段：`(-2601.5, -1676.6)`
  - 國道一號廣福段：`(-1317.6, -3749.9)`
- **重現位置**：國道一號與台 74 沿線大型跨越式綠底白字（或無貼字灰板）門架指示牌處
- **現象**：門架內側鋼柱多處未對齊落在中央混凝土護欄頂部中心，而是直接插在內側黃線路肩／對向內車道柏油路面上，或切入護欄牆邊，於交會分岔處更插進雙護欄夾縫。
- **確認根因與修復內容**：
  - `src/world/gen/elevated-road.ts`：修正 `addHighwayGantrySign` 呼叫處的左右跨距計算，無論 `medianGap` 為正（合併中央帶）或負（內縮共用護欄），皆將 `leftSpanHalf`（`halfW + 0.21 + leftOutShift`）與 `rightSpanHalf`（`halfW + 0.21`）精準對齊左右混凝土護欄正中心（真實 Chrome 截圖 `bug010_tanxing_gantry.jpg` 複驗雙側鋼柱正落護欄頂部中心）。
- **截圖路徑**：
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/02-t74/04-taiping-north-narrow-top.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/07-followup/09-bug004-tanxing-nb-chase.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/03-n1/01-south-bound-chase.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/03-n1/06-xitun-curve-chase.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/03-n1/09-guangfu-overpass-cross-chase.jpg`

### [BUG-011] P1 — 多處重要地標與平面道路遭一般建築物穿模、吞沒人行道或壓過車道
- **狀態**：`VERIFIED`（2026-12-06 QA 三輪實機複驗通過 ✅：`04-arterials/17-dakeng-roundabout-chase.jpg` 大坑圓環浮空藍／橘直式商店招牌已完全清除，5 處地標與道路點位全數過關）
- **世界座標與位置**：
  - 臺中車站新站大廳前：`(2706.0, 3101.0)`
  - 國立臺灣美術館主館轉角：`(345.7, 2865.1)`（望向主館 `(341, 2707)`）
  - 林酒店正面人行道：`(-2345.1, 63.9)`
  - 大坑圓環：`(8103.9, -1435.0)`
  - 台 74 大雅系統下方平面支道：`(560.0, -3883.5)`
- **現象**：程式化一般建築未完整避開客製地標範圍盒或道路淨寬，導致車站新站 V 柱底下嵌進 3 層建物、美術館中庭穿插建物盒體、林酒店立面前長出扁平矮屋、大坑圓環粉色建物緊壓「大坑圓環」大路牌與路樹，以及大雅系統下方三角型低矮建築直接壓過黑色道路。
- **確認根因與修復內容**：
  - `tools/map-build/build.ts`：
    1. 強化客製地標建物剔除邏輯（多邊形頂點判定＋`station-new`/`ntmofa`/`the-lin` 外擴 `8 m` 緩衝，共移除 `255` 棟）；
    2. 針對壓在服務道路上的一層低矮棚屋（`r.status === 'through-service' && h < 5.0 m`）改為直接剔除（解決大雅系統下方三角建物壓路）；
    3. 針對獨立景點看板（`!p.b && p.sign !== 0`，如大坑圓環看板）周圍 `3.5 m` 內緊壓的一般建物予以清除（共移除 `6` 棟），並同步剔除原附掛於該建物外牆及看板 `4.5 m` 內的浮空直式商店招牌（`furnitureSigns: 45936 → 45929`）。
    4. 重建 `range-a` 並以真實 Chrome 截圖（`bug011_station_new.jpg`、`bug011_ntmofa_inspect.jpg`、`p2_bug011_daya_sys.jpg`、`p2_bug011_dakeng_roundabout.jpg`）逐一複驗通過。
- **截圖路徑**：
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/05-landmarks/07-station-new-old-chase.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/07-followup/11-ntmofa-main-inspect.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/05-landmarks/05-thelin-tigercity-chase.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/04-arterials/17-dakeng-roundabout-chase.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/02-t74/17-daya-sys-top.jpg`

### [BUG-012] P1 — 中清地下道底層路面生樹且標線混亂、廣福陸橋未立體跨過國道一號
- **狀態**：`VERIFIED`（2026-12-06 QA 三輪實機複驗通過 ✅：`07-followup/17-guangfu-overpass-top-chase.jpg`、`17-guangfu-overpass-top-top.jpg`、`03-n1/09-guangfu-overpass-cross-chase.jpg` 確認廣福陸橋於 `(-1232, -3824)` 實測 `relY = 11.26–11.68 m`、`46.2 km/h` 平順立體跨過 `6.0 m` 國道一號無撞穿；註：中清地下道東側平行平面道 `環中路一段` 路緣處尚餘 1 棵邊線樹，屬極輕微 P2 外觀細節）
- **QA 二輪實機複驗（2026-12-06）**：
  1. **廣福陸橋嚴重穿插國道一號（P0 回歸）**：於 `(-1232, -3824)` 實測（`07-followup/17-guangfu-overpass-top-chase.jpg`、`17-guangfu-overpass-top-top.jpg`、`03-n1/09-guangfu-overpass-cross-chase.jpg`），廣福陸橋跨國道一號交會處實際高程僅 `relY = 5.6 m`（未升至 `10.5 m` 跨過 `6.0 m` 國一），導致陸橋與國道一號主線呈「十字平交撞穿」，撕裂國道雙側隔音牆並使主角車陷入柏油卡死（`spd = -0.3`）；西側引道 `(-1380, -3865)` 亦因四條平行橋體護欄並排形成窄道阻車（`04-arterials/03-guangfu-overpass-ground-after-drive.jpg`）。
  2. **中清地下道底層殘留**：於 `(-401.0, -3750.0)`（`02-t74/19-zhongqing-underpass-floor-top.jpg`），右側平行車道柏油邊緣仍有一棵行道樹未清除，且路面交叉白虛線與方形白框依舊存在。
- **世界座標**：
  - 中清地下道底層平面段：`(-401.0, -3750.0)`
  - 廣福陸橋（中科路交會國道一號）：`(-1380.1, -3865.0)`（加速至 `(-1357.1, -3874.2)`）
- **重現位置**：中清地下道底層槽口與廣福陸橋路段
- **現象**：
  1. 中清地下道底層 `(-401.0, -3750.0)` 右側路面內緣直接長出一棵行道樹，車道中交錯斜向白虛線與封閉白色方框線，且西口下坡段仍被側街橫切；
  2. 廣福陸橋（實景應跨越國道一號上方）在目前圖資中全程貼地維持 `relY ≈ 0.72 m` 自國一高架橋下穿過，與實際立體跨橋不符，且路面左緣殘留不整齊斜白線。
- **確認根因與修復內容**：
  - `tools/map-build/build.ts`：圖資建置期清除所有落入地下道車道範圍內的行道樹（真實 Chrome 截圖 `bug012_zhongqing_floor.jpg` 複驗中清地下道底層路面已無生樹）。
  - `src/map/elevated.ts`（三輪修復）：原僅鎖定陸橋幾何中點導致跨越國一處（位於路段 40% 處 `(-1232, -3824)`）已下坡至 `5.6 m` 撞穿 `6.0 m` 國一；現改為自動偵測陸橋距既有高架主線 `≤ 45 m` 之所有內部節點，全數鎖定於 `Math.max(targetY + 5.5, 11.5)`（`11.5 m`）完整立體跨越國道一號與隔音牆（真實 Chrome 截圖 `r3_bug012_guangfu_top.jpg` 複驗通過）。
- **截圖路徑**：
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/02-t74/19-zhongqing-underpass-floor-top.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/02-t74/20-zhongqing-west-portal-after-drive.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/04-arterials/03-guangfu-overpass-ground-after-drive.jpg`

### [BUG-013] P1 — 平面大型跨河橋樑（精武大橋、大坑粉紅情人橋／景賢路）無橋面結構與護欄，柏油直接平貼在水面上
- **狀態**：`VERIFIED`（2026-12-06 QA 實機複驗通過 ✅：`04-arterials/15-jingwu-bridge-chase.jpg`、`07-followup/16-pink-lover-bridge-arch-inspect.jpg` 確認護欄與 14 m 粉紅拱型橋塔皆已呈現）
- **世界座標**：
  - 精武大橋（跨旱溪）：`(4049.9, 2005.0)`（`relY = 0.70 m`）
  - 景賢路／大坑粉紅情人橋（跨廍子溪）：`(6845.0, -45.0)`（`relY = 0.69 m`）
- **重現位置**：旱溪及廍子溪大型跨河橋樑處
- **現象**：橋面無拱起高程、無兩側橋欄與橋墩，大坑粉紅情人橋亦未見代表性斜張粉紅橋塔，柏油直接平面鋪在水體網格上方橫渡，既失真亦缺乏邊緣防墜護欄。
- **確認根因與修復內容**：
  - `src/world/chunks.ts`：新增 `addRiverBridgeRailings` 自動偵測跨越河道／水體的平面道路（含 `精武大橋`、`浪漫情人橋`），於兩側建立實體防墜護欄與碰撞體，並為大坑粉紅情人橋加上代表性粉紅護欄與 `14 m` 粉紅拱型橋塔（真實 Chrome 截圖 `bug013_jingwu_bridge.jpg` 與 `bug013_pink_bridge.jpg` 複驗通過）。
- **截圖路徑**：
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/04-arterials/15-jingwu-bridge-chase.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/04-arterials/16-pink-lover-bridge-top.jpg`

### [BUG-014] P2 — 臺中公園湖心亭缺少「日月湖」水體、秋紅谷人行道邊緣現灰色三角破圖
- **狀態**：`VERIFIED`（2026-12-06 QA 實機複驗通過 ✅：`07-followup/12-park-lake-inspect.jpg` 日月湖水體正常顯示、`05-landmarks/04-autumn-valley-top.jpg` 北緣灰三角已完全消除）
- **世界座標**：
  - 臺中公園湖心亭／日月湖：`(2395.1, 2556.8)`（望向 `(2455, 2480)`）
  - 秋紅谷朝馬路側：`(-2192.1, -188.0)`
- **重現位置**：臺中公園園區與秋紅谷北側道路緣
- **現象**：
  1. 臺中公園湖心亭四周全是綠色草坪與行樹，經典「日月湖」藍色水面完全缺失；
  2. 秋紅谷下沉廣場北緣沿著朝馬路人行道外側露出一排凸出的灰色三角形地形／鋪面接縫。
- **確認根因與修復內容**：
  - `tools/map-build/build.ts` & `src/world/chunks.ts`：於臺中公園湖心亭周邊補建日月湖水體多邊形（`k: 2`），同步清除湖內行道樹，並調整 `gBase` 繪製順序使水體永遠繪製於草地之後不再被公園草坪覆蓋（真實 Chrome 截圖 `bug014_taichung_park_lake.jpg` 複驗通過）。
  - `src/world/gen/terrain.ts`：`buildChunkTerrain` 針對橫跨下沉地標洞口（`sunkHoles`）的 `15.6 m` 地形網格格點，新增 `snapToPolygonEdge` 將落入洞口內的頂點精準貼齊洞口邊界線，徹底消除突出綠地的灰色三角形破圖且不留人行道縫隙（真實 Chrome 截圖 `p2_bug014_maple_garden.jpg` 複驗通過）。
- **截圖路徑**：
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/07-followup/12-park-lake-inspect.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/05-landmarks/04-autumn-valley-top.jpg`

### [BUG-015] P2 — 市區多條幹道標線突然消失／偏移、中清路尖角重疊，以及行道樹重疊與包覆路燈
- **狀態**：`VERIFIED`（2026-12-06 QA 實機複驗通過 ✅：`04-arterials/11-chongde-3-chase.jpg`、`05-landmarks/16-intercontinental-top.jpg`、`17-costco-beitun-top.jpg` 雙黃線已恢復連續，`04-arterials/05-taiwanblvd-qixi-chase.jpg` 路燈已退回人行道）
- **世界座標**：
  - 崇德路三段：`(2678.0, -2171.9)` 及洲際球場前 `(2701.0, -3720.0)`
  - 敦富路（好市多北屯店前）：`(4840.8, -2340.8)`
  - 公益路二段：`(-878.1, 1673.0)`
  - 中清路二段：`(320.0, -2359.9)`
  - 臺灣大道三段：`(-1616.1, 57.1)`（路燈壓路緣）及夜景 `(-1630, 150)`（樹冠包燈）
- **重現位置**：上述各主要市區幹道直線與交會口
- **現象**：
  1. 崇德路三段多處雙黃線突然中斷消失，洲際球場前更僅剩白邊線與白虛線；敦富路分隔綠帶過路口後改為單實白線；公益路二段雙黃線單側偏移；
  2. 中清路二段中央綠島急縮夾出白色實線銳角三角區；
  3. 崇德路與臺灣大道夜景出現兩棵行道樹緊貼重疊且樹冠包住發光路燈燈頭；臺灣大道三段右側路燈桿底座壓在柏油車道邊線上。
- **確認根因與修復內容**：
  - `tools/map-build/lib/street.ts`：只要雙向單行配對有緊貼區段（`touching.length >= 2`）即補畫 `pairYellow` 雙黃線，修正半段分隔島、半段緊貼幹道（如崇德路三段）雙黃線憑空消失（真實 Chrome 截圖 `p2_bug015_chongde3.jpg` 複驗通過）。
  - `src/config/furniture.ts`：將 `LIGHT_CURB` 由 `0.5 m` 調為 `0.9 m`，讓路燈穩立於人行道上不再壓到柏油邊線（真實 Chrome 截圖 `p2_bug015_taiwanblvd3.jpg` 複驗通過）。
  - `tools/map-build/build.ts`：建置期剔除與路燈距離 `< 2.4 m` 或彼此間距 `< 2.6 m` 的重疊行道樹（共清理 `4,755` 棵）並重建 `range-a` 圖資。
- **截圖路徑**：
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/04-arterials/11-chongde-3-chase.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/05-landmarks/16-intercontinental-top.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/05-landmarks/17-costco-beitun-top.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/04-arterials/13-gongyi-2-chase.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/04-arterials/12-zhongqing-2-chase.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/04-arterials/05-taiwanblvd-qixi-chase.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/01-ui/09-night-city.jpg`

### [BUG-016] P2 — 高架捷運站遮擋俯視鏡頭、大地圖 POI 文字重疊、綠川河畔異物及遠距離檢視懸空車流
- **狀態**：`VERIFIED`（2026-12-06 QA 實機複驗通過 ✅：`04-arterials/08-wenxin-mrt-nantun-top.jpg` 俯視自動隱藏捷運屋頂、`04-arterials/07-taiwanblvd-station-top.jpg` 綠川南岸灰盒已清除、`01-ui/05-free-bigmap.jpg` POI 疊字消除且新增 7 個台 74 全環快速上橋點全數通過、`06-skyline/05-t74-14m-look-east.jpg` 無懸空車流）
- **世界座標與位置**：
  - 捷運南屯站下方：`(-1370.0, 2815.1)`（文心路高架站體共通）
  - M 鍵全圖大地圖介面（全域 UI）
  - 臺灣大道一段／綠川河岸：`(2435.2, 3047.4)`
  - 太原高架 `(6164.6, 43.0)`／潭子 `(4002.0, -3897.9)` 遠距 `inspect` 視角
- **現象**：
  1. 使用高空俯視鏡頭（Camera 3）行經文心路高架捷運站下方時，站體白色屋頂完全遮蔽路面與主角車輛；
  2. 大地圖（M 鍵）多處 POI 標籤重疊（如「麥當勞崇德二店／星巴克崇德昌平門市／崇德路三段」、「中友百貨／一中街」、「勤美誠品／公益路」）；
  3. 臺灣大道一段綠川南岸 `(2435.2, 3047.4)` 右側河道旁緊貼出現一棟灰白色長盒建築物件突出邊界；
  4. 遠距移動 `inspect()` 相機至 `1.5 km` 外時，Chunk 中心隨相機遷移而 AI 車流未同步移除，導致遠處白霧面上方浮出多台懸空車輛；
  5. 另確認靜止時長按煞車（`brake: 1`）會轉為倒車加速，原地駐停需依賴手煞車（`handbrake: true`）。
- **確認根因與修復內容**：
  - `src/world/gen/viaduct.ts`、`src/world/chunks.ts`、`src/render/scene.ts`、`src/world/chunk-manager.ts`、`src/camera/chase-camera.ts`、`src/main.ts`：將高架捷運軌道橋面與站體獨立為 `mrtOverhead` 網格（墩柱仍保留於地面），於高空俯視鏡頭（Camera 3）行經 `160 m` 內時自動隱藏上方屋頂與軌道，徹底消除俯視遮擋（真實 Chrome 截圖 `p2_bug016_mrt_nantun_top.jpg` 複驗通過）。
  - `tools/map-build/build.ts`：以 `100 m` 空間網格於建置期剔除與河道水體重疊的建物（共移除 `1,095` 棟），清除綠川南岸突出河道的灰白長盒（真實 Chrome 截圖 `p2_bug016_green_river.jpg` 複驗通過）。
  - `src/ui/bigmap.ts`：將 `placeIcons` 與 `shortcutIcons` 一併納入標籤避讓碰撞集合，徹底消除大地圖地標與店家文字重疊（真實 Chrome 截圖 `bug016_bigmap.jpg` 複驗通過）。
  - `src/main.ts`：遠距 `inspect()` 模式下將 `trafficSys.stepPhysics` 焦點同步切換至 `inspectView` 目標座標，使 AI 車流隨載入區塊遷移不再懸空殘留。
- **截圖路徑**：
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/04-arterials/08-wenxin-mrt-nantun-top.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/01-ui/05-free-bigmap.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/04-arterials/07-taiwanblvd-station-top.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/06-skyline/01-t74-look-east-dakeng.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/06-skyline/05-t74-14m-look-east.jpg`

---

## QA 二輪複驗新發現問題（2026-12-06 新增）

### [BUG-017] P0 — 自由模式點擊大地圖（M 鍵）平面點位快速移動至「新光三越／惠來路二段」時，車輛穿透地表墜入地底深藍虛空
- **狀態**：`VERIFIED`（2026-12-06 QA 三輪實機複驗通過 ✅：`01-ui/08-bigmap-click-ground.jpg` 與 `09-night-city.jpg` 確認點擊新光三越／惠來路二段平面快速移動後穩落 `0 km/h` 於十字路口、無暗溝橋欄擋牆亦不墜落，且 `04-arterials/15-jingwu-bridge-chase.jpg` 與 `07-followup/16-pink-lover-bridge-arch-inspect.jpg` 跨河橋欄未受影響）
- **世界座標**：`(-1669.3, 35.3)`（`惠來路二段`，畫面提示「已抵達：新光三越」）
- **重現位置**：自由探索模式開啟大地圖（M 鍵），點擊畫布 `(19.4%, 51.9%)`（七期新光三越／惠來路二段一帶）觸發平面快速移動
- **現象**：
  1. 傳送落地瞬間（`01-ui/08-bigmap-click-ground.jpg`）車輛直接卡進地表下方／路緣結構內部並呈 `26 km/h` 下滑；
  2. 僅 `0.6 s` 後（`01-ui/09-night-city.jpg`）車輛已完全墜入整座城市地底深藍虛空之中（`49 km/h` 持續下墜，上方可見懸空高樓底面）。
- **確認根因與修復內容**：
  1. `src/world/chunks.ts`：`addRiverBridgeRailings` 原未限制只處理命名橋樑，導致 `惠來路二段 × 臺灣大道三段` 跨越市區暗溝（惠來溪）時在十字路口中央長出 `1.0 m` 高混凝土橋欄碰撞牆，傳送落地瞬間將車體擠壓穿入地表；現已限定僅針對命名跨河橋樑（`r.name.includes('橋') && !r.name.includes('陸橋')`）建立實體橋欄。
  2. `src/main.ts` & `src/world/chunk-manager.ts`：`teleport` 在地形模式（`hasTerrain`）亦同步呼叫 `chunks.loadAll(x, z)` 確保目標格 Rapier 地形碰撞體 100% 就緒才釋放車輛、`isAreaReady` 明確檢查目標中心格已載入，並加上 `p.y < terrainY - 4.0` 虛空墜落自動回彈保護。
- **截圖路徑**：
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/01-ui/08-bigmap-click-ground.jpg`
  - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/01-ui/09-night-city.jpg`

### [BUG-018] P1 — 台 74 線西屯朝馬段高架單向寬度（`9.6 m`）偏窄，導致南北雙向間露出 `6.4–7.3 m` 大空洞，與實景緊靠雙向高架不符
- **狀態**：`VERIFIED`（2026-12-06 四輪 QA 實機複驗通過 ✅：`npx vitest run` 38/38 檔、558/558 測試全過；真實 Chrome 44 點巡檢 0 console/page/HTTP 錯誤、60 fps；肉眼核對西屯朝馬南北雙向、西屯北段、北屯科湳、南屯中／南段與最南端、東段太原、北段洲際、潭興及中清地下道東／西口全部通過，無重疊穿模、無黑洞跳動、無路燈穿隔音牆回歸）
- **世界座標**：
  - 西屯朝馬段北上：`(-2959.8, -101.8)`（`osm=292749357`）與南下 `(-2978.2, -99.1)`（`osm=1044403391`），垂直中心距 `15.96 m`
  - 朝馬南側（`z = +100`）：垂直中心距 `16.88 m`
  - 對照參考：東段太原（`z = 43`）垂直中心距 `8.35 m`；青海分岔段（`z = -400`）`22.63 m`；南屯向上分岔段（`z = 2200`）`24.5 m`
- **重現位置**：台 74 線西屯朝馬段（`環中路三段`／`環河路`／`朝馬路` 至 `青海路` 出口前）
- **現象**：
  - 遊戲中此處南北雙向高架中間露出約 `6.36–7.28 m` 的寬大空隙，可直接看到底下的平面環中路車道、行道樹與對向橋墩；但對照 Google 街景（台 74 朝馬路／青海路出口），實景為雙向各 3 車道＋內外寬路肩（單向總寬約 `13–14 m`），南北雙向幾乎緊貼（中間僅約 `1–2 m` 窄縫並排雙護欄）。
- **根因分析與修正注意事項**：
  1. 地面道路（`臺灣大道三段`、`文心路`、`環中路三段` 等）皆已採用臺中市政府 1:1 真實路寬，**不需要改動地面道路**；
  2. 誤差來源為 `tools/map-build/build.ts` 將所有 `trunk && oneway` 統一壓為 `9.6 m`，比實景少了 `3.5–4.5 m/側`（雙向合計多挖出 `7–9 m` 空洞），加上三輪 `maxMedianGap` 收緊至 `4.5 m` 後強制拆為雙分體橋；
  3. **不可全線一刀切改寬為 `13.5 m`**（東段太原中心距僅 `8.35 m`，一刀切會導致嚴重重疊穿模），應依雙向實際垂直中心距自適應：
     - `perp ≤ 11 m`（東段太原／北段洲際）：維持 `9.6 m` 共構單中央護欄；
     - `perp ≈ 11–18 m`（西屯朝馬等緊靠雙向段）：將單向高架橋面／路肩補足至約 `12.5–13.6 m`（與國道一號同級），收斂為貼近實景的緊靠雙向護欄；
     - `perp > 18–19 m`（青海／向上等實景分岔段）：維持獨立雙分體高架。
- **確認修復內容**：
  1. `tools/map-build/build.ts`：於街道傢俱生成前，依台 74 雙向高架實際垂直中心距（`minPerp`）自適應設定寬度——西／南段 `minPerp ≥ 14.2 m`（共 `28` 條路段，涵蓋西屯朝馬、青海、南屯中／南段、科湳）補足至 `13.6 m`（與國道一號同級 3 車道＋寬路肩），東／北段 `minPerp < 14.2 m`（太原、洲際、潭興、中清地下道東口）維持 `9.6 m` 不動；因提前於家具生成前套用，行道樹／路燈／號誌同步避開加寬橋寬（`furniture.test.ts` 39/39 零違規）。
  2. `src/world/chunks.ts`：`effWidth` 尊重 `trunk && oneway` 建置期自適應寬度（`r.width >= 11 ? r.width : 9.6`），並同步帶入 `elevatedContext` 與門架鋼柱計算。
  3. `src/world/gen/elevated-road.ts`：將 `maxMedianGap` 調至 `5.5 m`，使西屯朝馬（`gap = 2.36 m`）、南屯中段（`gap = 4.65 m`）、南屯南端（`gap = 1.44–2.31 m`）與潭興（`gap ≤ 3.7 m`）皆平順共構單一置中中央護欄、無交界跳動或黑洞，青海／向上寬分岔段（`gap ≥ 9 m`）維持獨立雙橋。
- **截圖路徑**：
  - 修復前遊戲現況：`/Users/cooperfu/.gemini/antigravity/brain/f98f5928-c239-4ce8-ae72-c7586a71e188/.user_uploaded/media_1796564796790_39d11a8b.jpg`
  - Google 街景對照：`/Users/cooperfu/.gemini/antigravity/brain/f98f5928-c239-4ce8-ae72-c7586a71e188/.user_uploaded/media_1796565324293_cea7cb16.jpg`
  - 四輪複驗截圖（`e1aa924`）：
    - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/07-followup/18-bug018-chaoma-nb-chase.jpg`（朝馬北上追尾）
    - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/07-followup/18-bug018-chaoma-nb-top.jpg`（朝馬北上俯視）
    - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/02-t74/23-xitun-chaoma-chase.jpg`（朝馬南下追尾）
    - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/02-t74/24-nantun-mid-top.jpg`（南屯中段俯視）
    - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/07-followup/03-nantun-edge-south-after-drive.jpg`（南屯最南端）
    - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/02-t74/06-taiyuan-chase.jpg`（東段太原）
    - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/02-t74/15-zhouji-siping-top.jpg`（北段洲際）
    - `/Users/cooperfu/Projects/3D_Racing/tests/e2e/out/qa-patrol/07-followup/09-bug004-tanxing-nb-top.jpg`（潭興段）
