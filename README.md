# StockPulse TH (Full-Stack v2.0)

เว็บแอปพลิเคชัน Full-Stack สำหรับดูข่าวหุ้นไทย (SET) และหุ้นสหรัฐ (US) วิเคราะห์หุ้นน่าซื้อประจำวัน พร้อมโซนราคาเข้าซื้อ เป้าหมาย จุดตัดขาดทุน กราฟแท่งเทียน Real-Time (TradingView Lightweight Charts), พอร์ตติดตามกำไร/ขาดทุนสด, ระบบแจ้งเตือนราคา Real-Time, ฐานข้อมูล SQLite และ REST/SSE API

## สถาปัตยกรรม Full-Stack

- **Frontend**: Vanilla HTML5/CSS3/JS + TradingView Lightweight Charts 4.2.3 (Candlestick/Area, Volume, EMA 20/50/200, Chandelier ATR Trailing Stop, Bollinger Bands 20/2, Auto Trendlines, News/Candle BUY-SELL Markers, Trade Plan Lines, RSI 14, MACD 12/26/9, Interactive Backtest Canvas)
- **Backend**: Node.js 22 + Express 5 (`^5.3.0`) + Server-Sent Events (SSE) สำหรับสตรีมราคาและแจ้งเตือนสด
- **Database**: Built-in SQLite (`node:sqlite`, WAL mode) เก็บข้อมูลถาวร 5 ตาราง:
  - `tracked_stocks` — รายชื่อหุ้นในเครื่องสแกนประจำวัน พร้อมกลุ่มหุ้น (`MAG7`, `SET50`, `SP500`, `NDX100`) เพิ่ม/ลบได้เอง
  - `watchlist` — รายการหุ้นที่ติดตาม
  - `price_alerts` — การแจ้งเตือนราคาเมื่อถึงโซนซื้อหรือเป้าหมาย
  - `portfolio_positions` — พอร์ตจำลองและคำนวณกำไร/ขาดทุน Real-Time
  - `analysis_history` — ประวัติผลวิเคราะห์และคะแนนย้อนหลัง

## เริ่มต้นใช้งานบนเครื่อง (Local)

```bash
npm install
npm run verify:all
npm start
```

เปิดเบราว์เซอร์ไปที่ `http://localhost:3000`

## ระบบพัฒนาเว็บแบบทีม (1 หัวหน้าทีม + 5 หน่วยหน้าที่)

โปรเจกต์นี้มีระบบการทำงานพัฒนาเว็บแบบเป็นระบบภายใต้กฎ **1 Commander (หัวหน้าทีม 1 คน สื่อสารภาษาไทย)** และ **5 หน่วยเฉพาะทาง** ที่มีขอบเขตไฟล์แยกขาดกัน 100% พร้อมเครื่องมือตรวจสอบอัตโนมัติ:

- **กฎหลักของหัวหน้าทีม (Always-On):** [`AGENTS.md`](AGENTS.md)
- **คู่มือการใช้งานภาษาไทย & คำสั่งพร้อมคัดลอก:** [`docs/TEAM_OPERATING_SYSTEM.md`](docs/TEAM_OPERATING_SYSTEM.md)
- **สัญญาการเชื่อมต่อระบบ (26 APIs, Services, SQLite, 133 DOM IDs):** [`docs/CONTRACTS.md`](docs/CONTRACTS.md)
- **หน่วยเฉพาะทาง (Antigravity Skills):** `unit-frontend`, `unit-backend`, `unit-quant-data`, `unit-qa`, `unit-devops` (ภายใต้ `.agents/skills/`)
- **คำสั่งตรวจสอบคุณภาพทั้งระบบ:** `npm run verify:all` (รัน `verify:team`, `verify:frontend`, `verify:backend`, `verify:quant` และ `npm test`)

## Deploy ออนไลน์ด้วย Docker หรือ Render

### Docker
```bash
docker build -t stockpulse-th .
docker run -d -p 3000:3000 -v $(pwd)/data:/app/data stockpulse-th
```

### Render.com (1-Click Blueprint)
อัปโหลดโค้ดขึ้น GitHub แล้วเชื่อมกับ Render ด้วยไฟล์ `render.yaml` ที่เตรียมไว้ให้แล้ว

## แหล่งข้อมูลและ API Keys

- **ใช้งานได้ทันทีฟรี (ไม่ต้องใส่ API Key):** Yahoo Finance Chart/Search API, Google News RSS (ไทย/อังกฤษ) และ Quant + News NLP Engine ในตัว
- **API Keys เสริม (ใส่ใน `.env` หรือผ่านปุ่ม `API & ตั้งค่า` บนหน้าเว็บ):**
  - `FINNHUB_API_KEY` — เสริมความเร็วราคา/ข่าวหุ้นสหรัฐ
  - `GEMINI_API_KEY` — บทวิเคราะห์ภาษาไทยด้วย Google Gemini 2.5 Flash
  - `OPENAI_API_KEY` — บทวิเคราะห์ภาษาไทยด้วย GPT-4o-mini

## REST & Real-Time SSE API Endpoints

| Method | Endpoint | คำอธิบาย |
|---|---|---|
| `GET` | `/api/health` | สถานะเซิร์ฟเวอร์, Uptime และสถิติฐานข้อมูล SQLite |
| `GET` | `/api/market-overview` | ดัชนี SET50, S&P 500, NASDAQ 100, SET, USD/THB, Gold |
| `GET` | `/api/recommendations?market=ALL\|TH\|US\|MAG7\|SET50\|SP500\|NDX100` | จัดอันดับหุ้นน่าซื้อวันนี้พร้อมโซนซื้อ เป้าหมาย ตัดขาดทุน Hybrid 50/50 และเหตุผล |
| `GET` | `/api/analyze/:symbol?ai=1` | วิเคราะห์หุ้นรายตัว (EMA200 Regime + ATR Trailing + Hybrid Plan) + บันทึกประวัติลง SQLite |
| `GET` | `/api/chart/:symbol?range=3mo` | ข้อมูลแท่งเทียน OHLCV + EMA 20/50/200, ATR Trailing, Bollinger, RSI 14, MACD, Trendlines และจุด Buy/Sell |
| `GET` | `/api/signals/:symbol?range=3mo` | ดึงสัญญาณจุด Buy/Sell (ข่าวจริง + แท่งเทียน + เทรนไลน์), Macro EMA200 และ Trendlines |
| `GET` | `/api/backtest/:symbol?years=5` | ทดสอบย้อนหลังแบบ Causal (1Y–20Y) เปรียบเทียบ Buy & Hold vs V2 vs V3 Hybrid |
| `GET` | `/api/quote/:symbol` | ราคาหุ้นล่าสุด + ตรวจเช็ก Price Alerts |
| `GET` | `/api/news?market=ALL\|TH\|US\|MAG7\|SET50\|SP500\|NDX100&symbol=...` | ข่าวหุ้นพร้อมวิเคราะห์ Sentiment ไทย/อังกฤษ |
| `GET` | `/api/search?q=KBANK` | ค้นหาชื่อหุ้นไทยและต่างประเทศ |
| `GET` / `POST` / `DELETE` | `/api/stocks` (`?market=MAG7\|SET50\|SP500\|NDX100\|TH\|US\|ALL`), `DELETE /api/stocks/:symbol` | จัดการรายชื่อหุ้นในเครื่องสแกนประจำวัน |
| `GET` / `POST` / `DELETE` | `/api/watchlist`, `DELETE /api/watchlist/:symbol` | จัดการ Watchlist ใน SQLite |
| `GET` / `POST` / `DELETE` | `/api/alerts`, `DELETE /api/alerts/:id` | จัดการการแจ้งเตือนราคา Real-Time |
| `GET` / `POST` / `DELETE` | `/api/portfolio`, `DELETE /api/portfolio/:id` | จัดการพอร์ตลงทุนและคำนวณ P&L สด |
| `GET` | `/api/history/:symbol` | ดูประวัติผลวิเคราะห์ย้อนหลัง |
| `GET` | `/api/stream?symbols=BDMS.BK,NVDA` | SSE สตรีมราคาและแจ้งเตือนสดแบบ Real-Time |
| `GET` / `POST` | `/api/config` | ดูสถานะและบันทึก API Keys เสริม |
