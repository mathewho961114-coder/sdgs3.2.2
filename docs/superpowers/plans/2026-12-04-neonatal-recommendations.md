# 新生兒死亡率改善建議分頁實作計劃

## 檔案與責任

實作來源是使用者提供的 `C:\Users\matth\OneDrive\桌面\sdg` 專案。因目前可寫入工作區為 `C:\Users\matth\OneDrive\ドキュメント\ChatGPT\sgds3.2.2`，先將指定來源複製到工作區內完成與檢視，再把修改檔同步回使用者指定的專案路徑。

- `server.py`：沿用既有 HTTP/API，新增建議資料 API 與地區有效年份 metadata。
- `recommendations.py`：SQLite schema、種子同步、查詢與資料路徑設定。
- `recommendations_seed.json`：版本控管的通用建議、關鍵詞、行動、在地監測指標與來源。
- `static/index.html`：新增「改善方向」分頁。
- `static/app.js`：國家／年份選取、指標呈現、建議載入與關鍵詞搜尋；保留既有功能。
- `static/style.css`：沿用既有視覺樣式，補上建議分頁雙欄與窄螢幕排版。
- `render.yaml`：Render Python web service、啟動指令與健康檢查。
- `.gitignore`：忽略 Python 快取與由種子資料產生的 SQLite 檔。
- `README.md`：本機執行、建議內容更新方式與 GitHub→Render 部署說明。
- `data.json`、`requirements.txt`：只複製，不改動；資料仍為既有指標來源，依賴維持標準函式庫。

## 工作項目

### 1. 整備工作副本並完成資料層/API

- 將使用者列出的七個專案檔案放入工作區對應路徑，確保 `data.json` 原樣保留。
- 定義 5–6 組 WHO 對應的通用建議記錄，每筆具穩定 ID、排序、分類、摘要、繁體中文關鍵詞、具體行動、在地監測指標及來源連結。
- 在 `recommendations.py` 建立 SQLite 資料表與種子同步函式。資料庫位置預設為專案根目錄，可由 `DATABASE_PATH` 覆寫；每次伺服器啟動時將版本控管種子同步到 SQLite。
- 在 `server.py` 啟動時初始化資料庫，並擴充 `/api/meta` 讓地區項目包含該地區可用年份。
- 新增 `/api/recommendations?code=<ISO>&year=<year>`：驗證參數，回傳國家名稱、年份、指標值、不確定區間、資料來源、SDG 12/1,000 參考值，以及相同的有序通用建議。若該地區無指標，回傳 `rate: null` 但仍回傳建議；無效參數回 400。
- 建議清單不因國家或年份改變；只更新指標上下文，並明確告知單一死亡率不能判斷死因或決定政策優先順序。

### 2. 建立改善方向分頁互動

- 加入新頁籤；原趨勢圖、排名、資料表與 CSV 行為維持原樣。
- 在改善方向頁籤中隱藏既有多選圖表側欄，改以內嵌左側單一國家／年份／指標上下文和右側建議清單呈現。
- 國家切換時預設該地區最新有資料的年份；無資料地區仍可選，且仍可讀建議。
- 建議卡片顯示標題、行動方向、關鍵詞、需在地查證的指標及 WHO 來源連結；搜尋即時比對標題、摘要與關鍵詞。
- 使用 HTML escaping 顯示動態 API／搜尋內容；標籤與表單可由鍵盤操作。
- 手機窄螢幕改為上下堆疊，保留現有配色、深色模式與可觸控控制尺寸。

### 3. 加入部署與使用說明

- `render.yaml` 使用 Python runtime、`pip install -r requirements.txt`、`python server.py`，健康檢查 `/api/meta`；不新增資料庫服務或持久磁碟，因 SQLite 能由種子重建。
- `.gitignore` 排除生成資料庫與 Python 快取。
- README 記載 Render 從 GitHub repository 建立 Blueprint 的步驟、無需額外環境變數的預設部署，以及如何更新種子建議。

### 4. 手動檢視、修整與同步

- 啟動伺服器，手動確認 `/api/meta`、有效地區／年份建議回應、無資料地區回應及無效參數錯誤。
- 使用 Codex 的 in-app Browser 檢視桌面與窄螢幕版，操作頁籤、國家、年份與關鍵詞搜尋，確認舊頁籤仍可使用。
- 若檢視發現版面或互動問題，先修整再交付。
- 將完成的應用檔案同步回 `C:\Users\matth\OneDrive\桌面\sdg`；寫回使用者提供的外部路徑需透過受控的沙箱升權審查。

## 完成條件

- 建議資料確實由 SQLite 查詢，啟動時由版本控管種子建立／同步。
- 新分頁左側可選地區與年份並查看指標上下文，右側可搜尋及閱讀跨國／跨年通用改善方向。
- 原有圖表、排名、資料表和 CSV 功能可繼續運作。
- Render Blueprint 與 README 足以由 GitHub repository 建立 Python web service。
- 視覺與互動經桌面及窄螢幕的瀏覽器手動檢視，修改已回寫到使用者列出的專案路徑。
