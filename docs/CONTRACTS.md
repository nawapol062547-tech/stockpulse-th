# StockPulse TH — Authoritative Interface Contracts (`docs/CONTRACTS.md`)

เอกสารนี้คือ **สัญญาการเชื่อมต่อระหว่างหน่วย (Inter-Unit Interface Contracts)** ของโปรเจกต์ StockPulse TH โดยมี **Commander** เป็นผู้ดูแลและล็อกเวอร์ชัน การเปลี่ยนแปลงใดๆ ที่กระทบเส้นทาง API, รูปแบบ JSON/SSE, Export ของ Service, โครงสร้าง SQLite, หรือ DOM/Chart API ต้องได้รับการอนุมัติและอัปเดตเอกสารนี้ (พร้อม `.agents/team-manifest.json`) ก่อนลงมือแก้โค้ด

---

## 1. HTTP JSON & SSE Envelope Contract (`unit-backend` ↔ `unit-frontend`)

### 1.1 Standard JSON Response Envelope
- **Success (`200 OK` / `201 Created`):** `{ "ok": true, ...payload }`
- **Error (`400` / `404` / `502` / `500`):** `{ "ok": false, "error": "<ข้อความอธิบายที่ชัดเจน>" }`
- Client (`public/js/app.js` → `apiRequest`) ตรวจสอบทั้ง HTTP status และฟิลด์ `ok === true`

### 1.2 Complete 26 REST & SSE Route Inventory (1:1 Parity with `src/routes/api.js`)

> ตัวตรวจสอบอัตโนมัติ `scripts/verify-team-system.js` ตรวจสอบความตรงกัน 1:1 ระหว่าง `src/routes/api.js`, `.agents/team-manifest.json` (`apiContract`), และตารางด้านล่างนี้

| # | Route Contract | Query / Body Parameters | Response Contract Highlights | Backing Module |
|---:|---|---|---|---|
| 1 | `GET /api/health` | — | `{ ok, service, version, uptimeSec, timestamp, database, config, endpoints }` | `database`, `config` |
| 2 | `GET /api/market-overview` | — | `{ ok, updatedAt, data[] }` (`^SET50.BK`, `^GSPC`, `^NDX`, `^SET.BK`, `THB=X`, `GC=F`) | `marketService` |
| 3 | `GET /api/search` | `?q=<query>` | `{ ok, data: [] }` (เมื่อ `q` ว่าง) หรือ `{ ok, query, data[] }` | `marketService` |
| 4 | `GET /api/stocks` | `?market=ALL\|TH\|US\|MAG7\|SET50\|SP500\|NDX100` | `{ ok, count, data[] }` | `database` |
| 5 | `POST /api/stocks` | `{ symbol, name?, sector? }` *(ไม่รับ `groups`)* | `201 { ok, message, data }` (ตรวจราคาจริงผ่าน `fetchQuote` + ล้าง cache) | `marketService`, `database` |
| 6 | `DELETE /api/stocks/:symbol` | — | `200 { ok, message }` หรือ `404` | `database` |
| 7 | `GET /api/quote/:symbol` | — | `{ ok, data, triggeredAlerts[] }` | `marketService`, `database` |
| 8 | `GET /api/chart/:symbol` | `?range=1d\|5d\|1mo\|3mo\|6mo\|1y&interval=...` | `{ ok, data: { ...chart, indicators, trendlines, signals[] } }` | `marketService`, `newsService`, `analysisService` |
| 9 | `GET /api/signals/:symbol` | `?range=3mo\|6mo\|1y...` | `{ ok, symbol, range, macroEma200, count, newsSignalsCount, candleSignalsCount, trendlines, data[] }` | `marketService`, `newsService`, `analysisService` |
| 10 | `GET /api/backtest/:symbol` | `?years=1\|3\|5\|10\|20` | `{ ok, data: { symbol, displaySymbol, name, currency, requestedYears, startDate, endDate, barsTested, initialCapital, feePercentPerSide, strategies[3], curves, recentTrades } }` | `backtestService` |
| 11 | `GET /api/news` | `?market=ALL\|TH\|US\|MAG7\|SET50\|SP500\|NDX100&symbol=&limit=5..40` | `{ ok, market, symbol, count, updatedAt, data[] }` (พร้อม `sentiment`, `sentimentLabelTh`, `sentimentScore`, `keywords`) | `newsService` |
| 12 | `GET /api/analyze/:symbol` | `?ai=0\|1\|true` | `{ ok, data: { score, scoreBreakdown, signal, signalLabelTh, regime, regimeLabelTh, tradePlan, hybridPlan, technicals, newsSummary, reasons[], risks[], aiThesis?, ... } }` | `analysisService` |
| 13 | `GET /api/recommendations` | `?market=ALL\|TH\|US\|MAG7\|SET50\|SP500\|NDX100&limit=1..30` | `{ ok, market, count, updatedAt, data[] }` | `analysisService` |
| 14 | `GET /api/history/:symbol` | `?limit=...` | `{ ok, symbol, count, data[] }` | `database` |
| 15 | `GET /api/watchlist` | — | `{ ok, count, data[] }` | `database` |
| 16 | `POST /api/watchlist` | `{ symbol }` | `201 { ok, count, data[] }` / `400` | `database` |
| 17 | `DELETE /api/watchlist/:symbol` | — | `{ ok, count, data[] }` | `database` |
| 18 | `GET /api/alerts` | `?symbol=&status=ACTIVE\|TRIGGERED` | `{ ok, count, data[] }` | `database` |
| 19 | `POST /api/alerts` | `{ symbol, condition: 'ABOVE'\|'BELOW', targetPrice, note? }` | `201 { ok, message, data }` / `400` | `database` |
| 20 | `DELETE /api/alerts/:id` | — | `{ ok, message }` / `404` | `database` |
| 21 | `GET /api/portfolio` | — | `{ ok, count, summary: { THB, USD }, data[] }` | `database`, `marketService` |
| 22 | `POST /api/portfolio` | `{ symbol, shares, avgCost, targetPrice?, stopLoss?, currency?, note? }` | `201 { ok, message, data }` / `400` | `database` |
| 23 | `DELETE /api/portfolio/:id` | — | `{ ok, message }` / `404` | `database` |
| 24 | `GET /api/stream` | `?symbols=SYM1,SYM2,...` (SSE) | `Content-Type: text/event-stream`; events: `quotes`, `alerts`, `: ping` | `marketService`, `database` |
| 25 | `GET /api/config` | — | `{ ok, data (masked keys), database, endpoints }` | `config`, `database` |
| 26 | `POST /api/config` | `{ finnhubApiKey?, geminiApiKey?, openaiApiKey?, streamIntervalMs? }` | `{ ok, message, data (masked keys) }` (ล้าง cache; **ข้อควรระวัง:** ยังไม่มี auth) | `config` |

### 1.3 Real-Time SSE Contract (`GET /api/stream`)
- **Headers:** `Content-Type: text/event-stream`, `Cache-Control: no-cache`, `Connection: keep-alive`
- **Events:**
  - `event: quotes` → `data: {"timestamp":1734000000000,"quotes":[...]}` (`timestamp` เป็นตัวเลข Unix epoch milliseconds จาก `Date.now()`) ส่งทุก `runtimeConfig.streamIntervalMs` (ค่าเริ่มต้น `8000ms`, ช่วง `3000–60000ms`)
  - `event: alerts` → `data: {"timestamp":1734000000000,"alerts":[...]}` (`timestamp` เป็นตัวเลข Unix epoch milliseconds จาก `Date.now()`) ส่งเมื่อมี Price Alert ถูก Trigger
  - `: ping\n\n` → Heartbeat comment ทุก `15000ms`
- **Resource Cleanup:** ต้องล้าง `setInterval` ทั้งหมดใน `req.on('close')` เสมอ

---

## 2. Internal Backend ↔ Quant/Data Service Contracts (`unit-backend` ↔ `unit-quant-data`)

### 2.1 Exports Provided by `unit-backend` (`src/config.js`, `src/db/database.js`)
- `src/config.js`: `runtimeConfig`, `updateApiKeys`, `getPublicConfig`, `STOCK_UNIVERSE`, `MARKET_INDICES`, `cache`, `findStockMeta`
- `src/db/database.js`: `db`, `seedDefaults`, `listTrackedStocks`, `upsertTrackedStock`, `removeTrackedStock`, `getWatchlist`, `addWatchlist`, `removeWatchlist`, `listAlerts`, `createAlert`, `deleteAlert`, `evaluateAlertsForQuote`, `listPositions`, `createPosition`, `deletePosition`, `recordAnalysisSnapshot`, `getAnalysisHistory`, `getDbStats`
- **Cross-Unit Touchpoints:** `analysisService.js` เรียก `db.recordAnalysisSnapshot` และ `db.listTrackedStocks` และทุก service ใช้ `config` (`cache`, `runtimeConfig`, `MARKET_INDICES`, `findStockMeta`).

### 2.2 Exports Provided by `unit-quant-data` (`src/services/*.js`)
- `src/services/marketService.js`:
  - `fetchChartData(symbol, range = '3mo', interval)`
  - `fetchQuote(symbol)`
  - `fetchMarketOverview()`
  - `searchSymbols(query)`
- `src/services/newsService.js`:
  - `analyzeHeadlineSentiment(title, summary = '')`
  - `fetchSymbolNews(symbol, limit = 14)`
  - `fetchMarketNews({ market = 'ALL', symbol = '', limit = 24 } = {})`
- `src/services/analysisService.js`:
  - `calcEMA`, `calcRSI`, `calcATRSeries`, `calcMACD`, `computeIndicatorSeries`
  - `computeTrendlines`, `serializeTrendlines`, `detectCandlestickPattern`, `generateChartBuySellSignals`
  - `analyzeStock`, `generateAiDeepDive`, `getDailyRecommendations`
- `src/services/backtestService.js`:
  - `runBacktestOnCandles(candles, requestedYears = 5)` (pure/offline causal engine)
  - `runSymbolBacktest(symbol, yearsParam = 5)`
- **Router Helper Note:** `src/routes/api.js` มี `getMacroEma200Series` ที่เรียก `marketService.fetchChartData` (`2y`/`1d`) และ `analysisService.calcEMA(..., 200)` — ห้ามเปลี่ยน signature ของสองฟังก์ชันนี้โดยไม่ผ่าน Contract Change Request

---

## 3. SQLite Database Schema Contract (`src/db/database.js` — `node:sqlite` WAL)

- **Configuration:** `PRAGMA journal_mode = WAL;`, `PRAGMA foreign_keys = ON;`, อ่าน path จาก `process.env.DB_DIR` / `process.env.DB_PATH` (default `./data/stockpulse.db`)
- **5 Tables:**
  1. `tracked_stocks` (`symbol PK`, `display_symbol`, `name`, `name_en`, `market`, `sector`, `currency`, `news_query`, `groups DEFAULT ''`, `is_default`, `created_at`) + idempotent `ALTER TABLE` migration สำหรับคอลัมน์ `groups`
  2. `watchlist` (`symbol PK`, `added_at`)
  3. `price_alerts` (`id PK AUTOINCREMENT`, `symbol`, `condition CHECK('ABOVE','BELOW')`, `target_price`, `note`, `status CHECK('ACTIVE','TRIGGERED')`, `triggered_price`, `triggered_at`, `created_at`)
  4. `portfolio_positions` (`id PK AUTOINCREMENT`, `symbol`, `shares`, `avg_cost`, `target_price`, `stop_loss`, `currency`, `note`, `created_at`)
  5. `analysis_history` (`id PK AUTOINCREMENT`, `symbol`, `price`, `score`, `signal`, `entry_low`, `entry_high`, `target_price`, `stop_loss`, `rsi14`, `created_at`) — dedupe สูงสุด 1 snapshot ต่อ 30 นาทีต่อหุ้น
- **2 Indexes:** `idx_alerts_symbol_status(symbol, status)`, `idx_history_symbol_time(symbol, created_at DESC)`

---

## 4. Frontend DOM & Chart Controller Contract (`unit-frontend`, verified by `unit-qa`)

### 4.1 Script Load Order (`public/index.html`)
1. `/css/styles.css`
2. `/js/vendor/lightweight-charts.js` (`window.LightweightCharts` v4.2.3)
3. `/js/chart.js` (`window.StockChartController`)
4. `/js/app.js`

### 4.2 `window.StockChartController` Public Methods & Properties (`public/js/chart.js` ↔ `public/js/app.js`)
**11 Public Methods:**
1. `applyTheme(theme)`
2. `setChartType(type)`
3. `setShowTrendlines(enabled)`
4. `setShowSignals(enabled)`
5. `setShowEma(enabled)`
6. `setShowTrailingStop(enabled)`
7. `setShowBollinger(enabled)`
8. `setShowLevels(enabled)`
9. `applyTradePlanLines(tradePlan)`
10. `render(chartPayload, tradePlan)`
11. `updateLiveQuote(quote)`

**Public Properties (read by `public/js/app.js` on RSI/MACD panel toggles):**
- `lastChartData` — payload กราฟล่าสุดที่ส่งเข้า `render(...)` ใช้ re-render เมื่อเปิด/ปิดแผง RSI หรือ MACD
- `lastTradePlan` — แผนการเทรดล่าสุดที่ส่งเข้า `render(...)` ใช้คู่กับ `lastChartData`

### 4.3 133 DOM ID Integrity Contract
- `public/js/app.js` อ้างอิง **131** IDs และ `public/js/chart.js` อ้างอิง **2** IDs (`rsi-live-value`, `macd-live-value`) — รวม **133** IDs ที่ต้องมีอยู่ใน `public/index.html` ครบ 100% (ตรวจอัตโนมัติด้วย `npm run verify:frontend`)
- **Legacy ID Mapping Warning:** `#tech-ema20` แสดง `EMA 20 / 50`, `#tech-ema50` แสดง `EMA 200`, และ `#tech-sr` แสดง `ATR Trailing` — หากจะเปลี่ยนชื่อต้องแก้พร้อมกันใน `public/index.html` และ `public/js/app.js`

---

## 5. QA & DevOps Release Gates (`unit-qa` & `unit-devops`)

1. **Automated Verification Gate (`npm run verify:all`):** ต้อง exit `0` ครบทุกขั้น (`verify:team`, `verify:frontend`, `verify:backend`, `verify:quant`, `npm test`)
2. **Antigravity Governance Compliance:**
   - `AGENTS.md` ขนาดไม่เกิน `24,000` bytes (เป้าหมาย `<= 10 KB`)
   - ทุก `.agents/skills/<dir>/SKILL.md` มี YAML frontmatter ที่ถูกต้อง (`name === <dir>` และ `description` ไม่ว่าง)
   - ห้ามมีไฟล์ `AGENTS.md` หรือ `GEMINI.md` ภายใต้ `.agents/teamwork/`
   - ทุกไฟล์ที่ไม่ถูก ignore มีเจ้าของใน `.agents/team-manifest.json` **เท่ากับ 1 เจ้าของเท่านั้น**
3. **Packaging & Deployment Hygiene:**
   - `.gitignore` ต้อง ignore `.agents/teamwork/` และต้อง **ไม่** ignore `.agents/skills/`
   - `.dockerignore` ต้อง ignore `.agents`, `AGENTS.md`, `GEMINI.md`, `docs`, `scripts`, `test`, `PROJECT.md`
   - `package.json` และ `package-lock.json` ต้องตรงกันทั้ง `name` (`stock-pulse-th`) และ runtime `dependencies` (`express ^5.3.0`, `dotenv ^18.0.10`, `cors ^2.8.6`, `lightweight-charts ^4.2.3`)
   - `Dockerfile` `HEALTHCHECK` และ `render.yaml` `healthCheckPath` ต้องชี้ไปที่ `/api/health`
