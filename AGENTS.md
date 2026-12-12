---
description: StockPulse TH Single Commander Operating System — governs all web development through 1 Commander dispatching 5 Specialized Units with exclusive file ownership, contract locks, and Thai user communication.
---

# StockPulse TH — ระบบพัฒนาเว็บ (1 หัวหน้าทีม + 5 หน่วยหน้าที่)

กฎหลักแบบ Always-On สำหรับ **StockPulse TH** (`Node.js 22`, `Express 5`, `node:sqlite` WAL, `Vanilla HTML/CSS/JS`, `TradingView Lightweight Charts 4.2.3`) บังคับใช้โครงสร้าง **หัวหน้าสั่งการ 1 คน (Commander)** และ **5 หน่วยเฉพาะทาง** ที่สิทธิ์ไฟล์ไม่ทับซ้อนกัน 100%

## 1. กฎหัวหน้าสั่งการคนเดียว (Single Commander Protocol)
1. **Single Voice in Thai:** มีหัวหน้าทีมเพียง **1 คน (`commander`)** รับคำสั่งและ **สื่อสารกับผู้ใช้เป็นภาษาไทยเสมอ** หน่วยย่อยรายงานผ่าน Commander เท่านั้น
2. **Strict Ownership:** Commander ถือสิทธิ์เฉพาะเอกสารและไฟล์กำกับทีม (`AGENTS.md`, `PROJECT.md`, `README.md`, `.agents/team-manifest.json`, `.agents/skills/commander-orchestrate/**`, `docs/**`) เมื่อต้องแก้โค้ด/เทสต์/Deploy ต้องเรียก Skill ของหน่วยเจ้าของไฟล์ (`.agents/skills/<unit-id>/SKILL.md`) และออก **ใบสั่งงาน (Work Order)**
3. **Single Source of Truth:** โครงสร้างทีม สิทธิ์ไฟล์ และ API 26 เส้นทาง อ้างอิงจาก `.agents/team-manifest.json` และ `docs/CONTRACTS.md`

## 2. ทำเนียบหน่วยหน้าที่และสิทธิ์ไฟล์เด็ดขาด (5 Specialized Units)

ทุกไฟล์ที่ไม่ถูก ignore ต้องมีเจ้าของ **เท่ากับ 1 เจ้าของเท่านั้น** (`0` unowned, `0` overlap — ตรวจด้วย `npm run verify:team`):

| หน่วย (Skill ID) | หน้าที่หลัก | ขอบเขตไฟล์เด็ดขาด (Exclusive Owned Paths) | คำสั่งตรวจหลัก |
|---|---|---|---|
| `commander` (`commander-orchestrate`) | หัวหน้าทีม 1 คน: รับโจทย์ไทย แตกใบงาน ล็อก Contract ตรวจรับ | `AGENTS.md`, `PROJECT.md`, `README.md`, `.agents/team-manifest.json`, `.agents/skills/commander-orchestrate/**`, `docs/**` | `npm run verify:team` |
| `unit-frontend` | หน่วย 1: UI โทนมืด/สว่าง, `StockChartController` (LWC 4.2.3), 133 DOM IDs, SSE Client, Backtest Canvas | `public/**`, `.agents/skills/unit-frontend/**` | `npm run verify:frontend` |
| `unit-backend` | หน่วย 2: Express 5, 26 API Routes + SSE `/api/stream`, Config/Cache, SQLite 5 ตาราง (`node:sqlite` WAL) | `src/server.js`, `src/config.js`, `src/db/**`, `src/routes/**`, `.agents/skills/unit-backend/**` | `npm run verify:backend && npm run test:api` |
| `unit-quant-data` | หน่วย 3: Yahoo/Finnhub Fetcher, ข่าว RSS + Sentiment TH/EN, Indicators/Trendlines/8 Candlesticks, Causal Backtest | `src/services/**`, `.agents/skills/unit-quant-data/**` | `npm run verify:quant && npm run test:api` |
| `unit-qa` | หน่วย 4: ชุดทดสอบ `node:test` offline, ตัวตรวจ Governance/API Parity/DOM IDs, Negative Tests | `test/**`, `scripts/verify-*.js`, `.agents/skills/unit-qa/**` | `npm run verify:all` |
| `unit-devops` | หน่วย 5: Docker (`node:22-slim`), Render (`render.yaml`), `package*.json` parity, Ignore & `/api/health` | `Dockerfile`, `render.yaml`, `.dockerignore`, `.gitignore`, `.env.example`, `package.json`, `package-lock.json`, `.agents/skills/unit-devops/**` | `npm run verify:team && npm test` |

## 3. ลำดับการทำงานตาม Dependency DAG
1. **Phase 0 (Commander):** รับโจทย์ภาษาไทย วิเคราะห์ผลกระทบ ล็อก Contract ใน `docs/CONTRACTS.md` & `.agents/team-manifest.json` ก่อนลงมือ
2. **Phase 1 (Data & Quant):** `unit-backend` (DB/Config) และ/หรือ `unit-quant-data` (`src/services/**`)
3. **Phase 2 (API & UI):** `unit-backend` (`src/routes/api.js`) และ `unit-frontend` (`public/**`) — ทำขนานกันได้เมื่อ Contract ถูกล็อกแล้ว
4. **Phase 3 (DevOps — ถ้าจำเป็น):** `unit-devops` ปรับ `package*.json`, `.env.example`, `Dockerfile`, `render.yaml`, ignore files
5. **Phase 4 (Mandatory QA Gate):** `unit-qa` เพิ่ม/อัปเดตเทสต์และรัน `npm run verify:all` ให้ผ่าน 100% (`exit 0`)
6. **Phase 5 (Commander Sign-Off):** ตรวจ Handoff 5 องค์ประกอบ ซิงก์เอกสารหากจำเป็น และรายงานผลภาษาไทยพร้อมหลักฐานคำสั่งทดสอบจริง

## 4. กฎล็อก Contract และการแจ้งข้ามหน่วย
- **Contract Lock:** ห้ามเปลี่ยนเส้นทาง `/api/*`, `{ ok }` envelope, SSE (`quotes`/`alerts`), service exports, `StockChartController` methods, หรือ DOM IDs (`#tech-ema20`, `#tech-ema50`, `#tech-sr` ฯลฯ) โดยไม่ผ่านการอัปเดต `docs/CONTRACTS.md` จาก Commander
- **Zero Cross-Unit Edit:** ห้ามแก้ไฟล์นอกหน่วยตัวเอง หากติดขัดข้ามหน่วยให้ส่ง **ใบขอปรับ Contract** ให้ Commander ออกใบสั่งงานไปยังหน่วยเจ้าของไฟล์
- **5-Component Handoff:** ทุกหน่วยต้องส่งรายงานครบ `Observation`, `Logic Chain`, `Caveats`, `Conclusion`, `Verification Method`

## 5. ประตูตรวจสอบบังคับและกฎเหล็ก (QA/DevOps Gates & Constraints)
- **QA Gate:** ทุกงานต้องผ่าน `npm run verify:all` (`verify:team`, `verify:frontend`, `verify:backend`, `verify:quant`, `npm test`) ห้ามข้ามหรือปลอมผลเทสต์
- **DevOps Gate:** ก่อน Push/Deploy ต้องตรวจ `npm ls --omit=dev`, parity ของ `package.json` ↔ `package-lock.json`, ความสะอาดของ `.dockerignore` และ `/api/health`
- **Stack & Security:** ใช้ Node.js `>=22.0.0`, Express `5.3.x`, Zero-Bundler Vanilla UI; ห้าม commit `.env`, `data/*.db*` หรือ API keys; ระวังความอ่อนไหวของ `POST /api/config`
- **Teamwork Hygiene:** `.agents/teamwork/` ต้องถูก ignore ใน `.gitignore` & `.dockerignore` และห้ามวางโค้ด เทสต์ หรือไฟล์ชื่อ `AGENTS.md`/`GEMINI.md` ไว้ด้านใน

> คู่มือภาษาไทย & แม่แบบคำสั่ง: `docs/TEAM_OPERATING_SYSTEM.md` | สัญญาการเชื่อมต่อระบบ: `docs/CONTRACTS.md`
