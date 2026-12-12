# 8B　開場與繪製成本

使用同一版鎖定圖資、Chrome 159、Apple M1 Pro、1920 × 1080、DPR 1、平衡畫質。地圖及時段固定，關閉車流。開場使用 3 個獨立的新頁面，自導覽起算，報中位數。機位含七期回訪，先讓串流運作 95 幀，再取 48 幀。GPU 記錄為每幀第一次 WebGL clear 至該幀結束的 timer query，涵蓋多次繪製。任一次 disjoint 或樣本不足即留空。瀏覽器、快取與背景負載均有波動。

| 實測 | [8A](8a/budget.json) | [8B](8b/budget.json) |
|---|---:|---:|
| 觀測到遊戲介面 | 1,590 ms | 1,305 ms |
| 首幀 | 1,767 ms | 1,510 ms |
| 主車載妥 | 1,845 ms | 1,651 ms |
| 首批圖磚，未壓縮 | 14 張，6,679,091 B | 6 張，2,834,390 B |
| 8 機位單幀三角形合計 | 33,382,390 | 10,210,487 |
| 8 機位單幀繪製呼叫合計 | 1,584 | 1,566 |
| 各機位 GPU 中位耗時的算術平均 | 11.46 ms | 8.56 ms |
| 各機位 P95 幀間隔 | 16.7–16.8 ms | 16.7–16.8 ms |
| 七期回訪時已配置的幾何與貼圖數 | 238、43 | 237、42 |

兩版在此環境大多維持約 60 FPS。渲染資源數不能換算為 VRAM 位元組，亦未驗證數小時的記憶體曲線。首批位元組只含圖磚，不含骨架、模型與程式。圖資、Three.js、Rapier 分開快取後，8B 遊戲入口約 345 kB，但首訪仍需載入全部靜態依賴，Rapier 約 4.33 MB，仍有 Vite 大檔警告。街道物件保留原模型，用相機和太陽視錐共同篩選，遠景店招依螢幕像素選取獨立圖格內的 mip 層級。

[出生區碰撞](spawn.json)比較載入 1,500 m 與預設 800 m 的實體資料，均生成 45 格，碰撞雜湊相同，卸載後剛體和碰撞體清零。另測[跨區切換](travel.json)和[日夜三種畫質](quality.json)。

```sh
npm run build
node --import tsx tests/e2e/spawn-budget.mjs
node tests/e2e/render-budget.mjs tests/e2e/out/budget dist
node tests/e2e/travel.mjs dist tests/e2e/out/travel.json
STREET_SHOTS=docs/qa/city-scale-2026-12-12/focus.json node tests/e2e/streets.mjs tests/e2e/out/quality portal,grain,shops-night --quality
```
