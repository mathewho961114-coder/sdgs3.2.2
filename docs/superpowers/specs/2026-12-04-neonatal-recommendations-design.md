# SDG 3.2.2 新生兒死亡率改善建議分頁設計

## 意圖

在既有「新生兒死亡率管理系統」新增「改善方向」分頁。使用者選擇國家／地區與年份後，左側顯示該筆 SDG 3.2.2 指標資料與 SDG 目標參考值，右側呈現可跨國家與年份重用的改善方向、關鍵詞、在地查證指標及來源。

UN 將 SDG 3.2.2 定義為每 1,000 名活產中在出生後 28 天內死亡的新生兒數；Target 3.2 設定 2030 年各國以至少降至每千名活產 12 人為目標。現有 `data.json` 只有國家／年份層級的死亡率估計與不確定區間，沒有死因或醫療服務覆蓋率。因此頁面不能把總死亡率說成某個國家的死因，也不能由單一年份的數字推論哪一項措施最優先。建議內容採 WHO 通用照護指引，並提供可供當地資料查證的關鍵詞與指標。

## 目標與非目標

- 讓使用者從既有網站分頁進入改善建議，選擇一個有資料的地區與年份，查看該年指標、與 12/1,000 參考值的關係，以及一套通用改善方向。
- 以結構化關鍵詞、具體行動、在地監測指標和來源組成建議資料，讓同一套建議可以重複套用到不同地區和年份。
- 以 SQLite 儲存建議，並以版本控管的種子資料在啟動時建立／更新資料庫；維持 Python 標準函式庫，不增加第三方套件。
- 提供可由 GitHub 連到 Render 的部署設定。
- 不做死因預測、個人化醫療建議、依死亡率高低自動判定政策優先級、登入、管理介面或網站內 CRUD。

## 已知專案條件

- `server.py` 使用 Python 標準函式庫的 `ThreadingHTTPServer`，目前提供 `/api/meta`、`/api/series`、`/api/rank`、CSV 與靜態檔案。
- `static/index.html` 和 `static/app.js` 以原生 HTML/CSS/JavaScript 建構；現有頁籤為趨勢圖、單年排名、資料表。
- `data.json` 每個地區每年提供估計值及 95% 不確定區間；有 17 個地區有觀測值，既有地區清單另含尚無觀測值的香港。
- 現有外觀採深藍／藍綠色、卡片邊框、系統字型、深色模式與窄螢幕響應式樣式。新增功能沿用此系統。
- Render 服務的檔案系統預設為暫存；資料庫可由種子檔重建，故不依賴 Render 磁碟或外部資料庫服務。

## 方案

1. **只在前端寫死建議**：實作最少，但不符合 Python 後端與資料庫分離的要求，建議更新也難追蹤。
2. **依每國／每年死亡率規則推斷建議類型**：表面上更個人化，但現有資料沒有死因與服務覆蓋資訊，會把相關性誤當成成因，不採用。
3. **選用：Python API + SQLite 建議庫 + 版本控管種子資料**：建議內容集中在資料層，API 回傳所選地區／年份的死亡率上下文及相同的通用 WHO 行動方向；關鍵詞支援搜尋與跨年份／地區重用。Render 重啟時從種子檔重建，符合目前不需要網站內編輯功能的範圍。

## 設計細節

### 分頁與畫面

- `static/index.html` 新增「改善方向」分頁按鈕，保留現有三個分頁與互動。
- 切換到新分頁時，主畫面改為內嵌雙欄：左欄提供國家／地區與年份選擇、最新指標值／95% 區間、來源、是否高於 SDG 12/1,000 參考值；右欄呈現改善方向清單與關鍵詞搜尋。
- 新分頁隱藏既有圖表查詢側欄，避免重複的國家篩選器。離開該分頁後恢復原側欄。
- 地區選項沿用後端既有 `REGIONS`；有觀測值者預設選擇該地區最新年份。缺少觀測值的地區仍可選取，顯示「此地區／年份無資料」，但通用建議仍可查看。
- 每則建議顯示分類、方向摘要、關鍵詞、可查證的在地指標與 WHO 來源連結。搜尋依標題、摘要和關鍵詞即時篩選。
- 清楚標示建議是通用政策方向；要安排優先順序，需再看當地死因、早產／低出生體重、分娩照護、感染及產後追蹤等分層資料。
- 沿用現有配色、卡片與響應式規則；窄螢幕時雙欄堆疊，控制項維持可觸控尺寸。

### 建議資料與關鍵詞

建立 5–6 組有順序的方向，至少涵蓋：

1. 出生即刻照護與必要時的新生兒復甦。
2. 早產／低出生體重照護、袋鼠式照護、餵食與適當層級轉診。
3. 感染預防、臍帶照護、危險徵象識別和及時轉診。
4. 早期母乳支持、保暖與母嬰肌膚接觸。
5. 出院後早期追蹤與可近性（含適當的社區／居家接觸）。
6. 照護品質、資料品質與新生兒死亡檢討。

每組包含穩定識別碼、分類、標題、摘要、繁體中文關鍵詞、具體行動、建議追蹤的服務覆蓋／品質指標、來源標題與 URL。詞彙供檢索與連結在地證據使用；應用程式不得聲稱僅由死亡率估計「偵測」出當地成因。

### Python、API 與 SQLite

- 新增 `recommendations_seed.json` 為可審閱的建議來源，含有版本控管的 WHO 來源連結。
- 新增 `recommendations.py` 管理 SQLite schema、連線、初始建庫／種子同步與建議查詢。資料表以穩定 ID 儲存分類、呈現順序及 JSON 欄位（關鍵詞、行動、追蹤指標、來源）。
- 啟動伺服器時建立或同步 `recommendations.sqlite3`。預設位置在專案根目錄；`DATABASE_PATH` 可覆寫位置。SQLite 連線按請求建立，適用於既有多執行緒伺服器。
- 新增 `GET /api/recommendations?code=<ISO>&year=<year>`。API 驗證地區代碼與年份、回傳所選指標值／不確定區間／來源與 SDG 參考值，並回傳同一份有序通用建議。無指標時仍回傳建議並把 rate 設為 null；格式或參數錯誤回傳 400。
- `/api/meta` 的既有地區項目附加各地區有資料的年份，前端可提供有效年份選單；現有端點欄位均保留。
- Python `sqlite3` 為標準函式庫，`requirements.txt` 不需外部資料庫套件。

### Render / GitHub

- 新增 `render.yaml`：以 Python web service 執行 `python server.py`，健康檢查使用 `/api/meta`。Render 的 `PORT` 與綁定 `0.0.0.0` 已由伺服器支援。
- SQLite 檔案是由種子資料重建的衍生檔，不提交至 Git；每次重啟或部署重建即可，不需要 Render persistent disk。未來若增加線上編輯，再改用持久資料庫並補上資料遷移方案。
- 更新 README 說明本機啟動、GitHub 連接 Render Blueprint 的部署步驟、種子資料修改方式與通用建議的使用限制。

## 主要檔案

- 修改 `server.py`、`static/index.html`、`static/app.js`、`static/style.css`、`README.md`。
- 新增 `recommendations.py`、`recommendations_seed.json`、`render.yaml` 與忽略產生之 SQLite 資料庫的 `.gitignore`。

## 依據

- [UN SDG 3.2.2 metadata](https://unstats.un.org/sdgs/metadata/files/Metadata-03-02-02.pdf)：指標定義與 2030 目標。
- [WHO Essential newborn care](https://www.who.int/teams/maternal-newborn-child-adolescent-health-and-ageing/newborn-health/essential-newborn-care)：出生即刻照護、復甦、餵食、保暖、感染預防、危險徵象與轉診。
- [WHO newborn interventions handbook](https://www.who.int/teams/maternal-newborn-child-adolescent-health-and-ageing/handbooks/programme-manager-s-handbook-mncah/recommendations-on-interventions-along-life-course/newborn)：出生、產後與早產／低出生體重兒的照護方向。
- [WHO newborn mortality fact sheet](https://www.who.int/news-room/fact-sheets/detail/newborns-reducing-mortality)：高品質產前、分娩、產後及小型／患病新生兒照護的整體脈絡。
- [Render persistent disks](https://render.com/docs/disks)：Render 檔案系統與持久磁碟行為。

## 留給實作者的細節

可在不偏離上述資料格式、通用建議限制、既有視覺樣式及 API 相容性的前提下，決定 SQL 建庫語句、卡片標記與錯誤文案的實作細節。

---

## 設計增補：以 WHO 國家指標支援國家／年份改善分析

### 使用者選定的方向

使用 WHO 國家指標作為國家情境證據；只有指標實際有資料時才據此分析。指標或年份缺漏時明確標示「待查」，不可將空白資料解讀成醫療服務不足，也不可由死亡率反推死因。

### WHO 資料結論

WHO 沒有逐國逐年發布一套對應 SDG 3.2.2 數值的官方改善建議供直接貼上。WHO 提供跨國適用的照護指引與可按國家／年份查詢的衛生指標、國家資料頁及死因資料。改善建議應以繁體中文摘要 WHO 指引，再根據可取得的國家指標標出支持它的證據；不複製整段受版權保護的原文。

### 資料與配對規則

- 保留現有 `recommendations_seed.json` 作為有版本控管的 WHO 指引摘要與行動庫。
- 新增有版本控管的 WHO 國家情境指標資料種子，並同步至 SQLite `country_indicators` 表。最少記錄國家代碼、指標識別碼、數值、單位、資料年份、來源標題／網址與資料發布或擷取時間。
- 優先涵蓋五個政策面向：新生兒死因（早產／低出生體重、分娩相關併發症、感染等）、分娩照護覆蓋（熟練人員與機構分娩）、產前與產後照護、早產兒照護能力，以及衛生系統／資料品質。只納入 WHO 資料頁實際能提供且有方法說明的指標；未能取得者保留面向並標為待查。
- 只有資料年份與使用者所選年份相同，才標為「同年資料支持」。若只找到其他年份，須同時顯示資料實際年份並標為「較早／較新參考資料，不能代表所選年」，不得把它偽裝成該年度現況。若沒有可用國家值，顯示「待查」。
- 不以單一指標或自行設定的任意門檻診斷照護缺口。若資料本身有明確目標或可解讀的死因比例，說明比較基準；否則顯示數值、年份與建議查證事項，讓使用者查看來源。
- API 回傳每個改善面向的證據狀態與觀測資料。建議仍可跨國／年重用，但證據標籤和排序只依實際配對資料變化；沒有證據時不推稱優先級。

### 介面與資料限制

- 改善方向頁左側仍顯示所選地區、年份及新生兒死亡率。
- 右側新增「國家／年份情境分析」摘要，並在改善卡片上標示「同年資料支持」、「參考資料（YYYY）」或「待查」及其來源；使用者可搜尋既有關鍵詞。
- 資料不會涵蓋每一個國家與歷史年度。保留通用 WHO 指引，並清楚列出資料年份、缺漏面向和來源更新時間。WHO 調整估計方法或指標定義時，來源種子須可版本追溯；不同來源與年份的觀測不可默默混為同一年度。
- 新增情境資料種子與 SQLite 匯入後，更新 API、前端、README 和本機／Render 部署方式；仍不加入網站內編輯介面。

### WHO 來源

- [WHO MNCAH data portal](https://platform.who.int/data/maternal-newborn-child-adolescent-ageing)：可按國家瀏覽並匯出涵蓋死亡率／死因、覆蓋、健康系統準備度及政策的資料。
- [WHO neonatal mortality indicator metadata](https://www.who.int/data/gho/data/indicators/indicator-details/GHO/neonatal-mortality-rate-(per-1000-live-births))：說明 0–27 天定義、資料來源及模型估計方法；估計值不必然等於官方國家統計。
- [WHO neonatal causes of death](https://platform.who.int/data/maternal-newborn-child-adolescent-ageing/maternal-and-newborn-data/maternal-and-newborn---mortality-causes-of-death)：說明新生兒主要死因類別。
- [WHO births attended by skilled health personnel metadata](https://www.who.int/data/gho/indicator-metadata-registry/imr-details/25)：說明助產覆蓋的定義、估計與調查年份限制。
- [WHO Essential newborn care](https://www.who.int/teams/maternal-newborn-child-adolescent-health-and-ageing/newborn-health/essential-newborn-care)：通用照護行動依據。
