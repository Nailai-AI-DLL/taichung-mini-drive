# 台中 22 效能驗收

22A 執行 npm run build 後以 node tests/e2e/render-budget.mjs /tmp/profile dist --profile 量測。每組各 48 幀，GPU 數字為毫秒 P5、P50、P95。full 和 repeat 是首尾完整場景。solid 暫隱建物、街具和橋面合批，road 暫隱道路表面及標線，shadow 凍結日間陰影更新，bloom 停用夜間泛光。遮蔽和溫度會隨組別變動，耗時差不可相加。日間關閉 solid 後仍送繪 158 萬三角形，夜間停泛光 P95 降至 7.36 ms，優先檢查遠處實例和泛光解析度。
