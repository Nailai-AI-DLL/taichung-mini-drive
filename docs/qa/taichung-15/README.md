# 15E 桌機畫質與 GPU 基線

以 a56d07c、圖資 20261214-120150-475998c 執行 `npm run build` 與 `node tests/e2e/render-budget.mjs docs/qa/taichung-15`。重測請另選輸出目錄。

- M1 Pro、Chrome、DPR 1。本機三次選單可用時間 1.52–1.65 秒，首幀 1.73–2.60 秒。
- [原始數據](budget.json) 中 frame 與 gpu 依序為 P5、中位數、P95，單位毫秒。八機位幀間隔 P95 最大 16.8 ms。太原 GPU P95 為 19.216 ms，高於 60 FPS 的 16.67 ms 預算，後續應優先分析該機位。GPU 查詢和呈現幀間隔分開看。
- 此基線不涵蓋實體手機、Safari、Firefox 或正式站網路。手機複測須記錄機型、解析度、畫質、溫度狀態，重跑同機位。GPU 擴充不可用時保留 null。
