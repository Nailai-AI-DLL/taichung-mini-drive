# 9B　匝道與橋梁驗收

使用 9A 同一份已保留高架走廊的地圖。新增路段由遊戲在切割圖磚之前，以有向道路編號、名稱、接點位置、高程、單行方向與斷面整組核對。任一段缺失時不開放該條匝道。未重新上傳或變更市府測繪資料。

[舊版 175 段](baseline/ramp-inventory.csv)逐段對照[新版 164 段](ramp-inventory.csv)，其中 132 段抬高、32 段平面。其餘道路仍有圖界缺接、圖內斷點與高差等問題。中心線篩選僅做優先排序。西屯一即使中心線符合條件，實際護欄與橋體仍可能阻擋匝道，暫不開放。

| 交流道 | 新增段數 | 完整路徑 | 長度 | 實板最大縱坡 | 匝道與承接處掃掠 |
|---|---:|---:|---:|---:|---:|
| 西屯三 | 5 | 4 | 1,377.48 m | 6.86% | 4,995 |
| 南屯一 | 6 | 2 | 905.40 m | 6.83% | 3,417 |

[逐段清單](ramp-sweep.csv)與[碰撞量測](ramp-sweep.json)包含中央和左右偏移 0.35 m，以間距至多 1 m 取樣。22 個有向端點均有承接，8,412 站沒有障礙命中或缺少支撐。新德街入口前段僅能取到 16.29 m。主線外翼原先在西屯三下匝道的偏移測試碰到車身，於同向分流的開口處收回翼板，保留既有橋面和外側護欄。另補上橋下斜腹、護欄端部與墩腳等可見接縫，裝飾面不參與碰撞。

[連續駕駛](ramp-drive.json)每次僅在起點定位，保留圖磚、地形、橋梁、建物與傢俱碰撞體，以原車輛物理每秒 60 步駕駛。每條從承接路出發、完整經過匝道、駛入另一端道路，以目標時速 35、52 km/h 各跑一次。12 次皆通過，全程沒有車身接觸衝量。此為無其他車輛下的路徑追蹤，52 km/h 組的最大橫向偏移為 1.18 m，無法涵蓋玩家所有切入角度。

[全圖啟用橋面](bridge-summary.json)檢查 130 個抬高路段、437 個接點、12,750 個接地樣本與 41,620 個標線樣本。未發現接點高差超過 10 cm、接地低於地面 5 cm、匝道開口空隙超過 20 cm、標線無承接面等問題。[原有 66 次測試](bridge-drive.json)和[接地 8 次測試](contacts/bridge-drive.json)保留原條件。

[接送測試](orders.json)中，原本能選到距圖界約 70 m 的筏子溪橋單向路段，接到乘客後無法再到下一站。選點時快取反向可達性，目的地須能合法返回出生點所屬路網。此規則也會排除和出生點隔離的獨立路網。維持原來的隨機種子與距離限制，30 單、60 路段和 82 個地點通過。

## 重跑

```sh
node tools/research/verify-interchanges.mjs
out=tests/e2e/out/interchanges
mkdir -p "$out"
node --import tsx tools/research/ramp-inventory.mjs "$out/baseline" public/map/range-a 太原交流道
node --import tsx tools/research/ramp-inventory.mjs "$out"
node --import tsx tools/research/ramp-sweep.mjs "$out"
node --import tsx tools/research/ramp-drive.mjs "$out/ramp-drive.json"
node --import tsx tools/research/bridge-survey.mjs "$out"
node --import tsx tools/research/bridge-drive.mjs "$out"
node --import tsx tools/research/bridge-drive.mjs "$out/contacts" public/map/range-a --contacts
node --import tsx tests/e2e/route-audit.mjs > "$out/orders.json"
npm run build
STREET_SHOTS=docs/qa/taichung-9-2026-12-13/bridges/views.json node tests/e2e/streets.mjs "$out/after"
```
