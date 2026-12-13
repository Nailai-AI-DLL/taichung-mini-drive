# 10B 店面、附屬建物與騎樓入口

原本 271 個受阻開間有 **43 個恢復通行**。38 個可從正面進入，5 個從同店其他開間轉入。全圖 16,655 處店面、26,452 個開間完整配對，26,181 個原先可通行的開間全部保留，沒有新增或退樣。目前通過 26,224 個，另有 [228 個未通過](frontage/entry-unresolved.csv)。通行指遊戲內的步行膠囊測試，沒有把門口改成可開車的巷道。

## 取捨與外觀

[逐筆覆核](passage-review.json)把 10A 的 271 個問題連回障礙物。86 個開間前方有市府 b114 記為一層鐵架搭建的建物。24 個因牆面、角度、厚度或支撐不足而保留，19 個起步處離車道太近，4 個跨圖磚，1 個有其他結構限制。其餘 38 個分布在 16 條路、17 棟附屬物與 25 棟店家。另 185 個首個障礙並非這類建物。

開口位置由遊戲依兩面牆及臨街條件推估，市府資料只提供輪廓、結構與樓層。保留屋頂、外輪廓和側牆，沿原開間正中線設置 1.36 m 寬的人行通道，採鋼板分縫、基腳和封簷板。原店招移至臨路一面，保留文字、比例及夜間亮度。遇到號誌桿時沿封簷板小幅偏移，不移動路口設施。圖磚、牆面、開間或高差與核准資料不符時維持實牆。14 個開口跨 250 m 格，兩端均位於同張圖磚。

| 路段 | 10A | 10B |
|---|---|---|
| 豐功路58巷連排入口 | [原狀](before/8011217792.jpg) | [分格開門](after/8011217792.jpg) |
| 旱溪東路一段 | [白天](before/8037106496.jpg)・[夜間](before/8037106496-night.jpg) | [白天](after/8037106496.jpg)・[夜間](after/8037106496-night.jpg) |
| 瀋陽北路 | [原狀](before/8029689728.jpg) | [側牆與簷底](after/8029689728.jpg) |
| 宜昌路夜間 | [原狀](before/8041790784-night.jpg) | [橫招與號誌](after/8041790784-night.jpg) |
| 新英街 | [原狀](before/8042001984.jpg) | [穿越 2.66 m 附屬物](after/8042001984.jpg) |

## 物理與繪圖驗收

- [完整開間配對](frontage/entry-regression.json)按中心、偏移、繞行的順序去重。舊有 43 條繞行全部保留，48 條均在獨立程序重播通過。[43 筆變動](frontage/entry-changes.csv)只列出通行狀態改變的開間。
- [串流重載](sweeps.json)每處獨立載入街道物件、地形、建物及橋面，卸載後無碰撞物殘留。使用半徑 0.32 m 膠囊，正中及左右各偏 22 cm 從簷外起步，連同 5 條繞行共 258 次雙向分段掃掠均通過。中點量得淨寬 1.3598–1.3602 m，地面至簷底 2.4165–2.9119 m。起步點到最近路緣至少 0.932 m。[105 處跨格共有壁](arcade-seams.json)共 210 次通過，29 處跨磚分別卸除、重載兩側也均通過。
- [全圖摘要](frontage/summary.json)中，以歷史 CSV 三位小數重播的 pinned.worse 有 1 筆。建物 8012326720 在 10A 原本便有相同捨入差，前後使用遊戲原精度均為 5 個開間全通過。全圖水平截面在 1.50 m 高減少 57.518 m²，在 2.55 m 高僅相差 0.007 m²。平面占地維持 28,970,942.31 m²。
- 橫招 26,409 面，正前方 3 m 中心射線暢通由 25,854 增至 25,890。仍有 519 面受遮擋。此檢查不保證所有視角都看得見整塊招牌，實景會有樹冠和路桿。全圖新增 2,224 個建物碰撞三角形。[十組固定鏡位](views.json)的 [前](before/capture.json)、[後](after/capture.json) 繪圖呼叫數逐組相同，未出現瀏覽器錯誤。
- 105 個單元測試檔共 934 項、研究工具 26 項、正式建置及 134 張遊戲分區雜湊均通過。保留既有大型分包警告。

## 重驗

採用 10A 鎖定圖資。重新推導鐵架候選另需本機市府 b114 原始檔。下列指令只輸出至新目錄，未覆寫正式路線。

```sh
out=$(mktemp -d)
node --max-old-space-size=4608 --import tsx tools/research/plan-passages.mjs "$out"
cmp "$out/front-passages.json" src/world/gen/front-passages.json
node tools/research/entry-refresh.mjs "$out/frontage" public/map --10a
cmp "$out/frontage/routes.json" src/world/gen/arcade-routes.json
node --import tsx tests/e2e/front-passages.mjs "$out/passage-review.json" "$out/sweeps.json"
node --import tsx tests/e2e/arcade-seams.mjs "$out/arcade-seams.json"
node tools/research/verify-sections-10.mjs
node tools/research/verify-access-10.mjs
```
