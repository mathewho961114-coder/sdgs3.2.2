# 新生兒死亡率管理系統（SDG 3.2.2）

Python 標準函式庫後端，搭配原生 HTML、CSS、JavaScript 前端。系統呈現新生兒死亡率趨勢、單年排名、資料表與可跨國家／年份重用的改善方向。

## 本機執行

需要 Python 3.8 或更新版本，不需安裝第三方套件。

```powershell
python server.py
```

開啟 `http://127.0.0.1:8000`。也可指定埠號：

```powershell
python server.py 9000
```

SQLite 建議資料庫會在伺服器啟動時由 `recommendations_seed.json` 自動建立或同步，預設檔名為 `recommendations.sqlite3`。若要指定位置，可設定 `DATABASE_PATH` 環境變數。資料庫是可重建的衍生檔，不需要提交到 Git。

## 改善方向資料

`recommendations_seed.json` 是建議內容的版本控管來源。每筆資料包含分類、行動方向、可搜尋關鍵詞、可搭配查證的在地指標與 WHO 指引來源。修改種子檔後重新啟動伺服器即可更新 SQLite。

新生兒死亡率是結果指標，不能單靠國家／年份的死亡率推斷直接死因。改善方向為 WHO 指引整理的通用政策選項，應搭配當地死因、早產與低出生體重、分娩照護、感染、產後追蹤及服務覆蓋資料決定優先順序。SDG 3.2 的 2030 參考目標為每 1,000 名活產 12 名新生兒死亡。

台灣與澳門數值依目前資料來源標示為官方統計，並非 WHO 模型估計；與其他地區不完全可比。各地區可用年份及 95% 不確定區間以資料集為準。

## 部署到 Render

專案包含 `render.yaml` Blueprint 設定。將專案推送到 GitHub 後：

1. 在 Render Dashboard 選擇 **New → Blueprint**。
2. 連接包含此專案的 GitHub repository，選擇分支並套用 Blueprint。
3. Render 會使用 `pip install -r requirements.txt` 建置、以 `python server.py` 啟動服務，並以 `/api/meta` 健康檢查。

本服務以 Render 的 Python web service 同時提供前端與 API。改善建議的 SQLite 資料會在啟動時由 GitHub 中的種子檔重建，因此預設不需要 Render PostgreSQL 或 persistent disk。更新建議時，修改並推送 `recommendations_seed.json` 即可觸發部署及重建資料庫。

## 專案檔案

- `server.py`：HTTP 伺服器、指標 API、建議 API 與靜態檔案服務。
- `recommendations.py`：SQLite schema、種子同步與建議查詢。
- `recommendations_seed.json`：版本控管的通用改善建議與來源。
- `data.json`：既有國家／年份死亡率資料。
- `static/index.html`：頁面結構與分頁。
- `static/style.css`：響應式樣式與深色模式。
- `static/app.js`：圖表、表格、建議搜尋與前端互動。
- `render.yaml`：Render Blueprint。
