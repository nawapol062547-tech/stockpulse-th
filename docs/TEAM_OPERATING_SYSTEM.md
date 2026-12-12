# คู่มือระบบการทำงานพัฒนาเว็บ StockPulse TH (1 หัวหน้าทีม + 5 หน่วยหน้าที่)

ระบบปฏิบัติการพัฒนาเว็บชุดนี้ออกแบบให้โปรเจกต์ **StockPulse TH** ทำงานอย่างเป็นระบบ มี **หัวหน้าทีมสั่งการเพียง 1 คน (Commander)** เป็นผู้รับคำสั่งภาษาไทย แตกงาน แบ่งสิทธิ์ไฟล์แบบไม่ทับซ้อน 100% ล็อกสัญญาการเชื่อมต่อ (Contract) และควบคุมมาตรฐานการตรวจสอบอัตโนมัติก่อนส่งมอบทุกครั้ง

---

## 1. แผนผังโครงสร้างทีม (Organizational Chart)

```text
                       ┌───────────────────────────────────────────┐
                       │         ผู้ใช้งาน (User — ภาษาไทย)          │
                       └─────────────────────┬─────────────────────┘
                                             │ สั่งงาน / รับรายงานสรุป (จุดเดียว)
                                             ▼
         ┌───────────────────────────────────────────────────────────────────┐
         │       COMMANDER — หัวหน้าทีมสั่งการ 1 คน (commander-orchestrate)     │
         │  รับโจทย์ไทย • แตกใบสั่งงาน • แบ่งสิทธิ์ไฟล์ • ล็อก Contract • ตรวจรับงาน  │
         └───┬────────────┬────────────┬─────────────────┬──────────────┬────┘
             │            │            │                 │              │
             ▼            ▼            ▼                 ▼              ▼
      ┌────────────┐ ┌──────────┐ ┌──────────────┐ ┌───────────┐ ┌────────────┐
      │   UNIT 1   │ │  UNIT 2  │ │    UNIT 3    │ │  UNIT 4   │ │   UNIT 5   │
      │  Frontend  │ │ Backend  │ │ Quant & Data │ │ QA & Auto │ │  DevOps &  │
      │  & กราฟ UI │ │ API/SSE/ │ │ ตลาด/ข่าว/BT │ │  Testing  │ │  Release   │
      │            │ │  SQLite  │ │              │ │           │ │            │
      └────────────┘ └──────────┘ └──────────────┘ └───────────┘ └────────────┘
```

---

## 2. กฎการทำงานของหัวหน้าทีม 1 คน (Single Commander Rules)

1. **สั่งงานจุดเดียว รายงานจุดเดียว:** ผู้ใช้คุยกับ **Commander** เป็นภาษาไทยเพียงคนเดียว Commander จะเป็นผู้วางแผน แจกใบสั่งงานให้หน่วยที่เกี่ยวข้อง และสรุปผลภาษาไทยพร้อมหลักฐานการทดสอบกลับมาให้ผู้ใช้
2. **สิทธิ์ไฟล์เด็ดขาด 100% (Exclusive File Ownership):** ทุกไฟล์ในรีโปมีเจ้าของเพียง 1 เจ้าของเท่านั้น ห้ามหน่วยใดแก้ไฟล์นอกขอบเขตของตัวเอง (ตรวจสอบอัตโนมัติด้วย `npm run verify:team`)
3. **Contract-First (ล็อกสัญญาก่อนลงมือ):** หากมีการเพิ่ม/แก้ API Endpoint, ฟิลด์ JSON, SSE Event, Export ของ Service, หรือตาราง SQLite หัวหน้าทีมต้องอัปเดต `docs/CONTRACTS.md` และ `.agents/team-manifest.json` ก่อนจ่ายงาน
4. **ห้ามข้ามประตูคุณภาพ (Mandatory QA Gate):** ทุกการแก้ไขโค้ดต้องผ่าน `npm run verify:all` (ครอบคลุม `verify:team`, `verify:frontend`, `verify:backend`, `verify:quant`, และ `npm test`) ก่อนส่งมอบ

---

## 3. ทำเนียบ 5 หน่วยหน้าที่และขอบเขตไฟล์ (Units & Exclusive Ownership)

| หน่วย (Slash Command / Skill) | ชื่อหน่วยภาษาไทย | หน้าที่รับผิดชอบหลัก | ไฟล์ที่ถือสิทธิ์เด็ดขาด (Exclusive Owned Paths) | คำสั่งตรวจสอบประจำหน่วย |
|---|---|---|---|---|
| **Commander** (`/commander-orchestrate`) | หัวหน้าทีมสั่งการ (1 คน) | รับโจทย์ไทย วางแผน ออกใบสั่งงาน ล็อก Contract คุมลำดับงาน ตรวจรับ และซิงก์เอกสาร | `AGENTS.md`, `PROJECT.md`, `README.md`, `.agents/team-manifest.json`, `.agents/skills/commander-orchestrate/**`, `docs/**` | `npm run verify:team` |
| **Unit 1** (`/unit-frontend`) | หน่วย Frontend & กราฟ UI/UX | หน้าเว็บโทนมืด/สว่าง Deep Obsidian, `StockChartController` (LWC 4.2.3), 133 DOM IDs, SSE Client, Backtest Canvas | `public/**`, `.agents/skills/unit-frontend/**` | `npm run verify:frontend` |
| **Unit 2** (`/unit-backend`) | หน่วย Backend API, SSE & SQLite | Express 5 (`src/server.js`), 26 REST/SSE Endpoints (`src/routes/api.js`), Config/Cache, SQLite 5 ตาราง (`node:sqlite` WAL) | `src/server.js`, `src/config.js`, `src/db/**`, `src/routes/**`, `.agents/skills/unit-backend/**` | `npm run verify:backend && npm run test:api` |
| **Unit 3** (`/unit-quant-data`) | หน่วยข้อมูลตลาด ข่าว & วิเคราะห์/Backtest | Yahoo/Finnhub Fetcher, ข่าว Google RSS + Sentiment TH/EN, Indicators, Trendlines, 8 Candlesticks, Causal Backtest 1Y–20Y | `src/services/**`, `.agents/skills/unit-quant-data/**` | `npm run verify:quant && npm run test:api` |
| **Unit 4** (`/unit-qa`) | หน่วย QA & ทดสอบระบบอัตโนมัติ | ชุดทดสอบ `node:test` แบบ offline, ตัวตรวจ Governance/API Parity/DOM IDs, Negative Tests และประตูอนุมัติส่งมอบ | `test/**`, `scripts/verify-*.js`, `.agents/skills/unit-qa/**` | `npm run verify:all` |
| **Unit 5** (`/unit-devops`) | หน่วย DevOps, Packaging & Release | `Dockerfile` (`node:22-slim`), `render.yaml`, `package.json`/`package-lock.json` parity, `.gitignore`/`.dockerignore`, ความปลอดภัยคีย์และ `/api/health` | `Dockerfile`, `render.yaml`, `.dockerignore`, `.gitignore`, `.env.example`, `package.json`, `package-lock.json`, `.agents/skills/unit-devops/**` | `npm run verify:team && npm test` |

---

## 4. ลำดับการดำเนินงานตาม Dependency DAG

```text
Phase 0 (Commander): รับโจทย์ภาษาไทย → ล็อก Contract ใน docs/CONTRACTS.md & .agents/team-manifest.json
   │
   ├── Phase 1 (Parallel ได้เมื่อ Contract นิ่ง):
   │     • Unit 2 (Backend): ปรับ SQLite Schema / Config (src/db/**, src/config.js)
   │     • Unit 3 (Quant/Data): ปรับตัวดึงข้อมูล ข่าว สูตรวิเคราะห์ หรือ Backtest (src/services/**)
   │
   ├── Phase 2 (Parallel ได้เมื่อ API Contract ล็อกแล้ว):
   │     • Unit 2 (Backend): เปิด/ปรับ Express Routes & SSE (src/routes/api.js)
   │     • Unit 1 (Frontend): ปรับ HTML/CSS/Chart/App (public/**)
   │
   ├── Phase 3 (เมื่อมีการเปลี่ยนแพ็กเกจ สคริปต์ หรือการ Deploy):
   │     • Unit 5 (DevOps): ปรับ package*.json, .env.example, Dockerfile, render.yaml, ignore files
   │
   ├── Phase 4 (Mandatory QA Gate — บังคับทุกงาน):
   │     • Unit 4 (QA): เพิ่ม/อัปเดตเทสต์ + รัน npm run verify:all ให้ผ่าน 100%
   │
   └── Phase 5 (Commander Sign-Off):
         • Commander ตรวจรายงานส่งมอบทุกหน่วย + ซิงก์ README.md → สรุปผลภาษาไทยให้ผู้ใช้
```

---

## 5. แม่แบบเอกสารประสานงานภายในทีม

### 5.1 ใบสั่งงาน (Work Order: Commander → Unit)
```markdown
## ใบสั่งงาน (Work Order)
- **Work Order ID:** WO-YYYYMMDD-01
- **หน่วยที่รับผิดชอบ:** `unit-frontend` | `unit-backend` | `unit-quant-data` | `unit-qa` | `unit-devops`
- **เป้าหมาย (Objective):** [อธิบายสิ่งที่ต้องทำอย่างชัดเจน]
- **ไฟล์ที่อนุญาตให้แก้ (Exclusive):** [อ้างอิงจาก .agents/team-manifest.json]
- **Contract อ้างอิง:** [ระบุหัวข้อใน docs/CONTRACTS.md]
- **คำสั่งตรวจสอบบังคับ:** [เช่น npm run verify:frontend]
- **นิยามงานเสร็จ (Definition of Done):** [เงื่อนไขผ่านเกณฑ์]
```

### 5.2 รายงานส่งมอบงาน 5 องค์ประกอบ (5-Component Handoff: Unit → Commander)
```markdown
## รายงานส่งมอบงาน (5-Component Handoff)
1. **Observation:** ไฟล์/บรรทัดที่ตรวจพบและแก้ไขจริง พร้อมผลคำสั่งแบบ verbatim
2. **Logic Chain:** เหตุผลเป็นขั้นตอนจากปัญหาไปสู่การแก้ไข
3. **Caveats:** ข้อจำกัด สมมติฐาน หรือส่วนที่ยังไม่ได้ทดสอบ (หากไม่มีให้ระบุ "ไม่มี")
4. **Conclusion:** สรุปผลที่ทำเสร็จพร้อมไฟล์ที่เปลี่ยนแปลงทั้งหมด
5. **Verification Method:** คำสั่งสำหรับตรวจสอบซ้ำและเงื่อนไขที่ทำให้ผลเปลี่ยน
```

### 5.3 ใบขอปรับ Contract / แจ้งติดขัดข้ามหน่วย (Cross-Unit Escalation: Unit → Commander)
```markdown
## ใบขอปรับ Contract / แจ้งติดขัดข้ามหน่วย
- **หน่วยผู้แจ้ง:** `unit-...`
- **ติดขัดที่ (Blocked On):** [อธิบายสิ่งที่ต้องการนอกขอบเขตไฟล์ของตัวเอง]
- **หน่วยเจ้าของไฟล์เป้าหมาย:** `unit-...`
- **ข้อเสนอการปรับ Contract (Proposed Diff):** [เช่น เพิ่มฟิลด์ใหม่ใน GET /api/analyze/:symbol]
- **ผลกระทบ (Impact):** [ระบุผลต่อไฟล์/เทสต์/UI อื่น]
```

---

## 6. คำสั่งภาษาไทยพร้อมคัดลอกใช้งานทันที (Copy-Paste Command Templates)

ผู้ใช้สามารถคัดลอกคำสั่งด้านล่างไปสั่ง **หัวหน้าทีม (Commander)** ได้ทันที:

1. **เพิ่มฟีเจอร์ใหม่ (New Feature):**
   > `สั่งหัวหน้าทีม: เพิ่มฟีเจอร์ [อธิบายฟีเจอร์ที่ต้องการ] โดยรองรับกลุ่มหุ้น [MAG7/SET50/SP500/NDX100] ล็อก Contract ก่อนแจกงานแต่ละหน่วย และรัน npm run verify:all ให้ผ่านทั้งหมดก่อนส่งมอบ`

2. **แก้บั๊ก (Bug Fix):**
   > `สั่งหัวหน้าทีม: แก้บั๊ก [อธิบายอาการที่พบ/หน้าจอหรือ API ที่พัง] ให้วิเคราะห์สาเหตุ แจกงานหน่วยเจ้าของไฟล์ และให้หน่วย QA เพิ่มเทสต์ป้องกันบั๊กเกิดซ้ำ`

3. **ปรับ UI / กราฟ TradingView (Frontend & Chart):**
   > `สั่งหัวหน้าทีม: ปรับหน้าเว็บและกราฟ [ระบุส่วนที่ต้องการ เช่น ปุ่ม, แท็บ, อินดิเคเตอร์, สี] โดยคงสไตล์มินิมอลโทนมืด Deep Obsidian รองรับมือถือ และตรวจ DOM IDs ผ่าน verify:frontend`

4. **ปรับสูตรวิเคราะห์ / ข่าว / Backtest (Quant & Data):**
   > `สั่งหัวหน้าทีม: ปรับกลยุทธ์/สูตรวิเคราะห์ [ระบุเงื่อนไข เช่น EMA200, RSI, ATR Trailing Stop, Sentiment ข่าว หรือ Backtest] โดยคงความ causal ไม่มองอนาคต และเทียบผลทดสอบให้ดู`

5. **ตรวจความพร้อมทั้งระบบ & เตรียม Deploy Render (QA + DevOps):**
   > `สั่งหัวหน้าทีม: ให้หน่วย QA และ DevOps ตรวจระบบทั้งหมดด้วย npm run verify:all, ตรวจความตรงกันของ package.json/package-lock.json และเตรียมความพร้อมก่อน Deploy ขึ้น Render`

---

## 7. คำสั่งตรวจสอบระบบอัตโนมัติ (Verification Commands)

```bash
# ตรวจสอบครบทั้งระบบ (แนะนำก่อนส่งมอบทุกครั้ง)
npm run verify:all

# ตรวจสอบแยกรายหน่วย
npm run verify:team       # ตรวจ manifest, สิทธิ์ไฟล์ 100%, AGENTS.md/SKILL.md, 26 API routes, Git/Docker/Lockfile hygiene
npm run verify:frontend   # ตรวจ syntax ของ app.js/chart.js, 133 DOM IDs ใน index.html และไฟล์ static assets
npm run verify:backend    # ตรวจ syntax ไฟล์ฝั่ง Backend (server, config, database, api)
npm run verify:quant      # ตรวจ syntax ไฟล์ฝั่ง Quant & Data (market, news, analysis, backtest)
npm run test:api          # รันชุดทดสอบ API & Quant (9+ เคส แบบ offline)
npm run test:governance   # รันชุดทดสอบระบบทีมและ Negative Tests
npm ls --omit=dev         # ตรวจความสอดคล้องของ Production Dependencies
```
