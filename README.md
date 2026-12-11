# StockPulse TH (Full-Stack v2.0)

เว็บแอปพลิเคชัน Full-Stack สำหรับดูข่าวหุ้นไทย (SET) และหุ้นสหรัฐ (US) วิเคราะห์หุ้นน่าซื้อประจำวัน พร้อมโซนราคาเข้าซื้อ เป้าหมาย จุดตัดขาดทุน กราฟแท่งเทียน Real-Time (TradingView Lightweight Charts), พอร์ตติดตามกำไร/ขาดทุนสด, ระบบแจ้งเตือนราคา Real-Time, ฐานข้อมูล SQLite และ REST/SSE API

## สถาปัตยกรรม Full-Stack

- **Frontend**: Vanilla HTML5/CSS3/JS + TradingView Lightweight Charts (Candlestick/Area, Volume, EMA 20/50, Bollinger Bands 20/2, Trade Plan Lines, RSI 14, MACD 12/26/9)
- **Backend**: Node.js 22 + Express 5 + Server-Sent Events (SSE) สำหรับสตรีมราคาและแจ้งเตือนสด
- **Database**: Built-in SQLite (`node:sqlite`, WAL mode) เก็บข้อมูลถาวร 5 ตาราง:
  - `tracked_stocks` — รายชื่อหุ้นในเครื่องสแกนประจำวัน (เพิ่ม/ลบได้เอง)
  - `watchlist` — รายการหุ้นที่ติดตาม
  - `price_alerts` — การแจ้งเตือนราคาเมื่อถึงโซนซื้อหรือเป้าหมาย
  - `portfolio_positions` — พอร์ตจำลองและคำนวณกำไร/ขาดทุน Real-Time
  - `analysis_history` — ประวัติผลวิเคราะห์และคะแนนย้อนหลัง

## เริ่มต้นใช้งานบนเครื่อง (Local)

```bash
npm install
npm test
npm start
```

เปิดเบราว์เซอร์ไปที่ `http://localhost:3000`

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
| `GET` | `/api/market-overview` | ดัชนี SET, S&P 500, NASDAQ, Dow Jones, USD/THB, Gold |
| `GET` | `/api/recommendations?market=ALL\|TH\|US` | จัดอันดับหุ้นน่าซื้อวันนี้พร้อมโซนซื้อ เป้าหมาย ตัดขาดทุน และเหตุผล |
| `GET` | `/api/analyze/:symbol?ai=1` | วิเคราะห์หุ้นรายตัว + บันทึกประวัติลง SQLite |
| `GET` | `/api/chart/:symbol?range=3mo` | ข้อมูลแท่งเทียน OHLCV + EMA 20/50, Bollinger Bands, RSI 14, MACD |
| `GET` | `/api/quote/:symbol` | ราคาหุ้นล่าสุด + ตรวจเช็ก Price Alerts |
| `GET` | `/api/news?market=ALL\|TH\|US&symbol=...` | ข่าวหุ้นพร้อมวิเคราะห์ Sentiment |
| `GET` | `/api/search?q=KBANK` | ค้นหาชื่อหุ้นไทยและต่างประเทศ |
| `GET` / `POST` / `DELETE` | `/api/stocks` | จัดการรายชื่อหุ้นในเครื่องสแกนประจำวัน |
| `GET` / `POST` / `DELETE` | `/api/watchlist` | จัดการ Watchlist ใน SQLite |
| `GET` / `POST` / `DELETE` | `/api/alerts` | จัดการการแจ้งเตือนราคา Real-Time |
| `GET` / `POST` / `DELETE` | `/api/portfolio` | จัดการพอร์ตลงทุนและคำนวณ P&L สด |
| `GET` | `/api/history/:symbol` | ดูประวัติผลวิเคราะห์ย้อนหลัง |
| `GET` | `/api/stream?symbols=BDMS.BK,NVDA` | SSE สตรีมราคาและแจ้งเตือนสดแบบ Real-Time |
| `GET` / `POST` | `/api/config` | ดูสถานะและบันทึก API Keys เสริม |
