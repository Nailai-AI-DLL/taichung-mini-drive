# 8C　駕駛與碰撞

[控制變因量測](vehicle-handling.json)使用 Rapier 0.21.0、60 Hz、無車流、固定平台，前後各跑一次。舊版車輛、參數及物理世界來源已與 cb7c64d 逐檔比對。數字用於比較遊戲手感，沒有以實車煞停距離校正。

| 情境 | 8B | 8C |
|---|---:|---:|
| 60 km/h 同按 W、S，4 秒後縱向速度 | 119.05 km/h | 0 km/h，煞停距離 12.24 m |
| ±6.84% 斜坡，手煞車 10 秒滑移 | 27.4 cm | 1.86 cm |
| 落地後車高進入穩定值 ±5 mm 的時間，自釋放起算 | 0.633 s | 0.483 s |
| 120 km/h 向右輕點 0.15 秒後回正 2 秒，車頭轉角 | 11.32° | 7.76° |
| 40 km/h 同一操作 | 5.74° | 5.74° |

保留單按 S 倒車、放開自然滑行、手煞車甩尾。速度改讀水平速度，重置後立即歸零。碰撞先檢查單步速度變化，再確認車身接觸的水平衝量及剛體身分。真實物理測試涵蓋旁車靠近時撞牆、撞車、垂直落地與無接觸減速。

- [引道高度](deck.json)在 667428330、667428331 以 18 個車流樣點和一個 R 回位點對照實際三角形射線。保留定位基準比橋板低 3 cm 的約定，扣除此差值後最大誤差從 10.20 cm 降至 0.006 mm 以內。前值在同一地圖重算舊插值方式。另有[全油門短程](bridge-drive.csv)42 組與 24 對照、[引道接觸](contacts/bridge-drive.csv)8 組全部通過。
- 追尾鏡頭會避開固定牆面和橋板，第一人稱視點與引擎蓋共用平滑姿態。測試重播四秒上坡彎道，疊加 6 Hz、±8 cm 震動。在 30、60、120 Hz 及交替幀率下，三種駕駛視角的同時刻位置差小於 4.1 mm，角度差小於 0.061°。這是模擬軌跡的幀率差異。
- [Chrome 鍵盤實測](controls/controls.json)惠來路二段由 32.13 km/h 開始重疊煞車，至低於 0.5 km/h 前行 3.53 m，再保持 1.2 秒滑移約 1 cm。[追尾](controls/chase.jpg)切換至[左駕](controls/eye.jpg)後重新加速、回位，表速立即歸零。[台 74](drive30.json)無車流連續 30 秒 401 m，三個十秒區段均約 60 FPS。14 檔 113 項專測及建置通過。

```sh
# BEFORE 指向已備妥依賴的 cb7c64d 原始碼目錄
node --import tsx tools/research/vehicle-check.mjs "$BEFORE" .
node --import tsx tools/research/check-deck-height.mjs
node --import tsx tools/research/bridge-drive.mjs tests/e2e/out/bridge
node --import tsx tools/research/bridge-drive.mjs tests/e2e/out/contacts public/map/range-a --contacts
npm run build
node tests/e2e/controls.mjs
node tests/e2e/drive-route.mjs 30
```
