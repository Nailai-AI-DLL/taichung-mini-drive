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

### [BUG-002] P1 — 遠景山脈懸空浮在藍天之上，與地面地平線斷開
- **狀態**：`FIXED`（待 QA 複驗／待確認後 commit）
- **位置**：全地圖高架視角（尤其台 74 `8.5 m` 高架沿線往遠方看）
- **參考截圖**：
  - `/Users/cooperfu/.gemini/antigravity/brain/6d00a196-3bd3-465e-a48f-2a74a05b8e2f/.user_uploaded/media_1796130010135_6da471e7.jpg`
- **現象**：
  - 地表 Chunk 在載入半徑（約 600–800 m）外切斷露出藍色背景，上方浮著一條與地面斷開的低面數鋸齒狀山脈，中間露出一大條刺眼藍天縫隙。
- **確認根因與修復內容**：
  - `src/render/scene.ts`：`hasTerrain` 模式下原只在 `y = -45` 放置低平面，且地圖北界 `minZ = -4000` 距離台 74 僅 `120 m`，造成北向視角地面陡斷露空；新增 `outerTerrainSkirtGeometry` 沿邊界外延 `GROUND_MARGIN`（`1000 m`）真實地表高程與大氣霧銜接。
  - `src/render/mountains.ts` & `src/main.ts`：將山脈底緣下延至 `-4°`、收斂低平地平線的徑向鋸齒抖動並以 `onBeforeCompile` 著色器平滑將山腳融入 `uHorizonColor`；同步新增半徑 `1440 m` 地平線霧色底盤（`createHorizonSkirt`），並透過 `onLightChange`／`setMountainsHorizon` 與日照／夜景模式即時同步色票，消除山脈懸空藍天縫隙。

### [BUG-003] P1 — 環中東路一段／大新路 43 巷交會處護欄消失、防眩板飄在柏油上、左隔音牆破大洞
- **狀態**：`FIXED`（待 QA 複驗／待確認後 commit）
- **位置**：台 74 環中東路一段／大新路 43 巷附近（有迴轉道／橋面交會處）
- **參考截圖**：
  - `/Users/cooperfu/.gemini/antigravity/brain/6d00a196-3bd3-465e-a48f-2a74a05b8e2f/.user_uploaded/media_1796129977319_de527562.jpg`
- **現象**：
  - 交會處中央護欄整段消失，原本立在護欄頂部的綠色防眩板直接漂浮在柏油路面上，左側外側隔音牆裂開一個大缺口。
- **確認根因與修復內容**：
  - `src/world/gen/geom.ts` & `src/world/gen/elevated-road.ts`：分塊裁切（`clipPolyline` / `clipPolyline3D`）在壓線點 `x = 4750` 處產生零長度重複頂點，導致 `miterEdges` 算出 `[0, -1]` 假法向量與 `2.5×`（`12 m`）尖刺破面，將防眩板甩入車道並使鄰段略過左側隔音牆造成破洞；現已於裁切端與 `addElevatedRoads` 雙重濾除重複頂點並強化 `miterEdges`。
  - `src/world/gen/elevated-road.ts`：`findOppositeMedianGap` 原允許高達 `1.8 m` 的對向高程差，使此處爬升至 `10.2 m` 的西行橋面跨過 `8.7 m` 東行橋面鋪設水平 `medianDeck` 蓋板、將低層中央護欄埋進路面並只露出防眩板；已將高程差門檻收緊至 `0.35 m`，分層爬坡處兩橋各自獨立保留完整內側護欄與隔音牆（真實 Chrome 雙向實測複驗無破洞、無浮板）。

### [BUG-004] P1 — 潭興路一段／洲際路一帶（東西向與微彎處）中央護欄單雙牆跳動、露底與路燈切換異常
- **狀態**：`FIXED`（待 QA 複驗／待確認後 commit）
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

### [BUG-005] P2 — QA 持續巡檢補充區
- （由 QA Session 巡檢全地圖後持續新增於此）
