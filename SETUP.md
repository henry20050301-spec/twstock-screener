# 通知、事件標籤與財務資料設定

## 一、Telegram 通知（建議，免費）
> LINE Notify 已於 2025 年停止服務，所以這裡不用 LINE。
1. 在 Telegram 搜尋 **@BotFather** → 傳 `/newbot` → 照指示取名 → 取得 **Bot Token**（長得像 `123456:ABC...`）。
2. 搜尋你剛建立的機器人，按「開始」，隨便傳一句話給它。
3. 用瀏覽器打開 `https://api.telegram.org/bot<你的Token>/getUpdates`，找到 `"chat":{"id":數字}`，那個數字就是 **Chat ID**。
4. GitHub repo → Settings → Secrets and variables → Actions → New repository secret，新增：
   - `TG_TOKEN`＝Bot Token
   - `TG_CHAT`＝Chat ID

## 二、Email 每日報告（Gmail 範例）
1. Google 帳號開啟「兩步驟驗證」，再到 https://myaccount.google.com/apppasswords 建立一組 **應用程式密碼**（16 碼）。
2. 新增 GitHub secrets：
   - `SMTP_USER`＝你的 Gmail 地址
   - `SMTP_PASS`＝剛剛的 16 碼應用程式密碼（不是登入密碼）
   - `MAIL_TO`＝收信地址（可不填，預設寄給自己；多個用逗號分隔）

## 三、設定要通知的條件（alerts.json）
- 在選股頁設好條件 →「💾 儲存目前條件」→ 按「🔔 複製通知規則」→ 把複製的內容貼進 repo 根目錄的 `alerts.json`（取代 `rules` 的內容）。
- `"only_when_hits": true`：只有當天有股票符合條件才發通知。
- 沒有設定任何密鑰也沒關係，每天仍會更新 `data/report.md`（盤後摘要）。

## 四、事件標籤
- **處置股、注意股、近 30 天內除權息**：自動從證交所／櫃買中心資料取得。
- **法說會等**：沒有可靠的官方個股行程資料，請手動維護 `events.json`，例如：
  ```json
  { "2330": ["法說會 12/12"], "2317": ["法說會 12/20"] }
  ```
  有寫在這裡的股票會出現標籤，也可以用「有法說會」條件篩選。

## 五、財務資料
- 每天自動更新：產業別、ROE（以淨值比÷本益比估算）、毛利率、營業利益率。
- 每週日自動更新（weekly-fundamentals）：連續配息年數、連續 EPS 成長年數。第一次請到 Actions 手動執行一次 `weekly-fundamentals`，EPS 成長資料會分多週累積完成。

## 六、長期歷史與還原權息
- `weekly-fundamentals` 流程每週會執行 `longhist.py`，用 Yahoo 抓近 2 年日線（不含 ETF），存成 `data/hist_long.json`，並記錄除權息的還原比例。
- 每天更新的 `data/history.json` 維持原狀（約 6 個月），網頁載入時由 `adj.js` 把兩者接起來。
- 分析頁最上方可勾選「使用還原權息價」；選股頁個股視窗的圖表有「還原權息」按鈕，另可切換 1 年、2 年。
- 注意：還原比例每週更新一次。如果某檔剛在本週除息，在下次更新前，還原價會暫時出現一個缺口。
- 資料來源是 Yahoo Finance，偶爾會有缺漏；缺漏的股票會沿用較短的歷史。
