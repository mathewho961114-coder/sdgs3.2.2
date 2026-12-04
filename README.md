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

`recommendations_seed.json` 是通用建議內容的版本控管來源。每筆資料包含分類、行動方向、可搜尋關鍵詞、對應的證據面向、可搭配查證的在地指標與 WHO 指引來源。修改種子檔後重新啟動伺服器即可更新 SQLite。

每筆建議也有一個經人工撰寫的 `sentence_template`，可使用 `{country}`、`{year}`、`{keywords}` 和 `{evidence_clause}` 四個佔位符。後端 Python 會將選定的國家、年份、最多三個該主題關鍵詞，以及同年資料／跨年參考／待查的證據狀態填入句型，形成各國各年的情境句；它不會由死亡率數值推導個別國家的政策處方。新生兒死亡率的國家／年份摘要只顯示一次，右側另列 SDG 3.2.2 定義、單位、2030 參考值與聯合國來源。關鍵詞搜尋會同步篩選情境句和改善方向卡片。

WHO 沒有逐國逐年發布與 SDG 3.2.2 數值一一配對的政策處方。本網站將 WHO 通用照護指引整理成可跨國、跨年份重用的建議，再以能取得的 WHO 國家指標補充情境。新生兒死亡率是結果指標，不能單靠死亡率推斷直接死因或服務缺口；SDG 3.2 的 2030 參考目標為每 1,000 名活產 12 名新生兒死亡。

### WHO 國家指標快照

`country_indicators_seed.json` 是版本控管的 WHO 指標快照，資料來自 [WHO Global Health Observatory xMart](https://xmart-api-public.who.int/DATA_/RELAY_WHS)，指標為「由熟練醫療人員接生的出生比例」。快照日期、實際觀測年份、數值、單位、來源更新時間和定義限制會一併寫入 SQLite，API 再把它配對到改善方向的證據面向。

本快照僅含本次核實的 13 國最新觀測值，不是即時 API 或完整歷史資料；其他國家／年份及機構分娩、產前／產後照護、早產／低出生體重、死因和系統品質面向，頁面會標示「待查」。同年觀測才標示「同年資料支持」；不同年只以「參考資料（年份）」呈現，不能當作所選年份現況。國家總量不能顯示地區／群體差異或照護品質；缺值也不代表服務不足。

更新流程：從 WHO xMart 重新匯出並核對國家碼、指標識別碼、觀測年份、單位及定義，再更新 `country_indicators_seed.json` 的快照日期與來源註記。提交種子檔並重新啟動即可重建 SQLite。勿以其他年份的資料冒充當年值，也勿依單一覆蓋率或死亡率自行推斷原因。

WHO 參考資料：[MNCAH 國家資料入口](https://platform.who.int/data/maternal-newborn-child-adolescent-ageing)、[熟練醫療人員接生指標說明](https://www.who.int/data/gho/indicator-metadata-registry/imr-details/25)、[新生兒死亡率指標定義](https://www.who.int/data/gho/data/indicators/indicator-details/GHO/neonatal-mortality-rate-(per-1000-live-births))。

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
- `recommendations_seed.json`：版本控管的通用改善建議、關鍵詞、句型範本與來源。
- `country_indicators_seed.json`：版本控管的 WHO 國家指標快照。
- `data.json`：既有國家／年份死亡率資料。
- `static/index.html`：頁面結構與分頁。
- `static/style.css`：響應式樣式與深色模式。
- `static/app.js`：圖表、表格、建議搜尋與前端互動。
- `render.yaml`：Render Blueprint。
