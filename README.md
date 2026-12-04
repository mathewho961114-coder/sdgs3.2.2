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

此接生快照已從原本僅有的 13 國最新值擴充為 WHO xMart 本次可取得的 260 筆歷年國家資料（2000–2024，各國年份不同），不再只保留最新值。其他官方條件數列另存於 `condition_observations_seed.json`。不同年只以「參考資料（年份）」呈現，不能當作所選年份現況。國家總量不能顯示地區／群體差異或照護品質；缺值也不代表服務不足。

更新流程：從 WHO xMart 重新匯出並核對國家碼、指標識別碼、觀測年份、單位及定義，再更新 `country_indicators_seed.json` 的快照日期與來源註記。提交種子檔並重新啟動即可重建 SQLite。勿以其他年份的資料冒充當年值，也勿依單一覆蓋率或死亡率自行推斷原因。

WHO 參考資料：[MNCAH 國家資料入口](https://platform.who.int/data/maternal-newborn-child-adolescent-ageing)、[熟練醫療人員接生指標說明](https://www.who.int/data/gho/indicator-metadata-registry/imr-details/25)、[新生兒死亡率指標定義](https://www.who.int/data/gho/data/indicators/indicator-details/GHO/neonatal-mortality-rate-(per-1000-live-births))。

台灣與澳門數值依目前資料來源標示為官方統計，並非 WHO 模型估計；與其他地區不完全可比。各地區可用年份及 95% 不確定區間以資料集為準。

### 改善條件關鍵詞題庫

改善方向頁優先顯示六個通用改善方向與關鍵詞搜尋；官方條件指標移至「官方資料」分頁，可依所選國家與年份查看。關鍵詞題庫資料仍保存在種子檔及 API 中，但不在頁面上顯示。

死亡率以未四捨五入的點估計配對本站自訂區間：`0 ≤ r < 5`、`5 ≤ r ≤ 12`、`12 < r ≤ 20`、`r > 20`，單位均為每 1,000 名活產。只有 12 是 SDG 2030 目標參考，其餘分界和各面向的排列是網站編輯規則，不是 WHO 風險分級或該國改善優先級。95% 不確定區間跨越分界時會明示。所有面向適用所有區間；死亡率不會被換算成醫院衛生分數，也不會用來斷定哪項服務不足。國家選定後可選資料集內任一年，該年死亡率缺漏會標示待查。

`keyword_bank_seed.json` 保存區間、面向、關鍵詞、問題、指標、條件行動和來源，啟動時同步到 SQLite 的 `question_bank_config` 及 `question_bank_topics` 表。題目依 WHO 與 WHO／UNICEF JMP 指引整理；除已接入的熟練接生指標外，各題指標是本站定義的資料需求，並不表示 WHO 已提供每國每年的對應數列。

服務覆蓋題以 100% 完整覆蓋為本站查核參考，並非 WHO 的統一評分門檻。只有同資料年、相同定義、相同單位及適用範圍的資料才能比較；跨年資料只作參考。調查年可能涵蓋調查前數年的出生個案，即使與選定年相同，也只標示「調查期間資料」，不判定當年缺口。WHO／UNICEF 公布的年度模型或 JMP 估計值明標「官方估計」，保留其底層資料年與限制。低出生體重、早產等出生結果另列背景資料，不作100%服務覆蓋比較。資料不完整不代表服務不足，條件差距也不能證明新生兒死亡原因。

`condition_observations_seed.json` 已收錄 1,009 筆核實條件資料；另由 `country_indicators_seed.json` 讀取 260 筆接生比例，合計 1,269 筆，涵蓋現有18國／地區、16項指標。各國和各指標年份不同，資料跨度為1990–2025，不表示每一年、每個條件皆有資料。`condition_data_coverage.json` 列出各國的筆數、指標和可用年份。原始下載、正規化候選資料和來源說明保留在 `data_sources/`，供稽核；不需要上傳到Render才能執行網站。

`binary_answers_seed.json` 保存來源直接支持的題目是非答案，啟動時寫入 SQLite。每筆須有 `country_code`、`question_id`、整數 `year`、布林值 `answer`、`evidence`、`source_title` 及 `source_url`（HTTPS）；僅完全相符的國家、題目與年份顯示「是」或「否」。預設清單為空，既有百分比、估計與跨年資料不自動變成是非答案；沒有直接證據時仍顯示原本的資料狀態或待查。

本次來源包括 [WHO xMart 接生比例](https://data.who.int/indicators/i/F835E3B/1772666)、[WHO／UNICEF JMP 醫療機構 WASH](https://washdata.org/data/api)、[UNICEF 產後照護定義](https://data.unicef.org/indicator-profiles/MNCH_PNCNB/)、[台灣出生通報統計](https://www.hpa.gov.tw/Pages/Detail.aspx?nodeid=4524&pid=20269)、[香港母乳餵哺監察](https://www.fhs.gov.hk/english/reports/files/BF_survey_2025.pdf)與澳門統計暨普查局人口統計。新增4道與官方定義相符的題目：機構分娩、出生後兩天內產後檢查、一小時內開始母乳餵養、至少四次產前照護。原本的24小時照護、完整追蹤時程等題目不以不同定義資料替代。五次以上產檢、地方樣本、家庭用水等不混入對應題目。

JMP 全體醫療機構的基本服務估計只在中國大陸、義大利、日本和香港的部分項目有資料；估計可能由較早調查、代表性機構分組或監管資料產生，不能寫成每年實地觀測。台灣醫師／助產士接生職別比例與 WHO 熟練接生能力指標分開列；澳門已知出生體重／孕週的分母也與全體活產指標分開。PRK 缺乏符合模型條件的當地輸入數列時，出生結果模型資料另有明示。

要新增資料，在核實原始報告後加入下列欄位（勿直接把佔位文字當資料）：

- `country_code`：與系統一致的三碼國家碼。
- `year`：整數，來源統計年、估計適用年或調查年，不能改寫成選定年。
- `metric_id`：題目 `metric.id`，須核對原始資料的定義與分母。
- `value`：0–100 的數字；`unit` 固定為 `%`。
- `scope`：固定為 `national`；單一醫院、地區資料不能當全國資料。
- `source_title`、`source_url`：原始資料報告名稱與可追查的 HTTPS 來源。
- `data_kind`：`administrative`、`official_series`、`survey` 或 `official_estimate`；`year_type`：`annual`、`survey_year`、`multi_year_period` 或 `estimate_year`。調查與估計必須保留其期間、底層來源及方法限制。
- 建議附 `definition` 記錄指標分母與限制，以及 `retrieved_at` 記錄取得日期。

同一國家／指標／年份只保留一筆核實觀測；若與既有熟練接生數列同年重複，新增觀測檔優先，維護者應先確認替換理由。更新種子檔後重新啟動伺服器，即同步到 `condition_observations` 表。API 在 `/api/recommendations` 的既有欄位之外新增 `question_bank`，包含區間說明、跨界標示和每道題的評估結果。

規則與資料語意的回歸測試可執行 `python -m unittest discover -s tests -v`，不需第三方測試套件。

## 部署到 Render

專案包含 `render.yaml` Blueprint 設定。將專案推送到 GitHub 後：

1. 在 Render Dashboard 選擇 **New → Blueprint**。
2. 連接包含此專案的 GitHub repository，選擇分支並套用 Blueprint。
3. Render 會使用 `pip install -r requirements.txt` 建置、以 `python server.py` 啟動服務，並以 `/api/meta` 健康檢查。

本服務以 Render 的 Python web service 同時提供前端與 API。改善建議的 SQLite 資料會在啟動時由 GitHub 中的種子檔重建，因此預設不需要 Render PostgreSQL 或 persistent disk。更新建議時，修改並推送 `recommendations_seed.json` 即可觸發部署及重建資料庫。

## 專案檔案

- `server.py`：HTTP 伺服器、指標 API、建議 API 與靜態檔案服務。
- `recommendations.py`：SQLite schema、種子同步與建議查詢。
- `question_bank.py`：題庫資料同步、死亡率區間及國家／年份條件配對。
- `keyword_bank_seed.json`：版本控管的 12 面向、40 題、關鍵詞及條件行動。
- `condition_observations_seed.json`：已核實的官方條件資料、估計與期間註記。
- `condition_data_coverage.json`：18國／地區的資料涵蓋情況，不代表每國每年每項完整。
- `recommendations_seed.json`：版本控管的通用改善建議、關鍵詞、句型範本與來源。
- `country_indicators_seed.json`：版本控管的 WHO 國家指標快照。
- `data.json`：既有國家／年份死亡率資料。
- `static/index.html`：頁面結構與分頁。
- `static/style.css`：響應式樣式與深色模式。
- `static/app.js`：圖表、表格、建議搜尋與前端互動。
- `render.yaml`：Render Blueprint。
