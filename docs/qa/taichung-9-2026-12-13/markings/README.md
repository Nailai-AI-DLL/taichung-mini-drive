# 9C　路口標線與分隔島

[同一機位改前](before/xitun-turn.jpg)與[改後](after/xitun-turn.jpg)可見西屯路左右兩個複合方向。[臺灣大道](after/avenue-box.jpg)顯示機車框與停止線間的空隙，[跨格案例](after/chunk-box.jpg)檢查切片，[分隔島](after/median-civic.jpg)使用實際島面。

- 9A 在柳川東路二段 63 巷量到一處白線端點穿入停止線中軸 3.2 cm。獨立折線也納入末端銜接，沿垂線退到距中軸 15 cm 處，保留 5 cm 漆面搭接。停止線與原圖座標不變。全圖 14,351 組標線重新組網後，中心線相交由一組降至零。
- [來源與淘汰原因](approaches.json)可回查 2026-11-20 的 OSM 路段、11-29 的號誌、地圖及輸出雜湊。69 個具轉向資料的方向中，27 個配到有號誌的停止線，25 個符合車道數和方向。50 支箭頭含 30 直、4 左直、16 直右。機車框是遊戲示意，只選有機慢車道實線、有足夠空間的 312 個進口。這些符號不設定路權，也未逐點比對現場照片。
- 某些路段在兩格間由單側柏油端蓋覆蓋，另一格沒有可貼附表面。對照完整圖案的面積後，排除 5 個機車框，修改複合箭頭的主幹與側翼後，原本跨格缺片的箭頭已能在 8.5 m 退距完整繪製。圖案先依格界分片，再依真實柏油三角面裁切，取各面高程。地圖版次或 OSM 時間不同即跳過這批固定位置的圖案。
- 427 個島頭各加 22 個三角形。保留路口方向、島內縮距與既有樹木、橋面和設備的避讓。黃黑導引和反光片沿用原標線批次，不增設光源、材質或碰撞。判斷實際島面包含邊緣與植栽。
- [實際繪出清單](mark-junctions.json)列出方向、面積、所在格數與三角數。驗收檢查每個符號三角的頂點及重心，島頭檢查四角和中心。對照既有標線、行穿線、地形、最高柏油面和分隔島。全圖面積相對差要求不超過 0.5%。[全圖掃描](mark-summary.json)另列雙黃線間距、反折及覆蓋檢查結果。

## 重跑

圖案生成需專案原始 OSM，驗收使用鎖定地圖即可。測量資料先寫入獨立目錄。基準圖由 9B 的建置檔在同一份地圖拍攝。

```sh
out=tests/e2e/out/9c
qa=docs/qa/taichung-9-2026-12-13/markings
node --import tsx tools/research/approach-marks.mjs "$out"
cmp "$out/approach-marks.json" src/world/gen/approach-marks.json
node --import tsx tools/research/mark-space.mjs "$out" --junctions
npm run build
STREET_SHOTS="$qa/views.json" node tests/e2e/streets.mjs "$out/after"
node tools/research/verify-junctions.mjs "$qa"
```
