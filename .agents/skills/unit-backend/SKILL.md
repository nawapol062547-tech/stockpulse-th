---
name: unit-backend
description: >-
  Backend API, SSE streaming, runtime config, and SQLite database unit for
  StockPulse TH. Use when modifying src/server.js, src/config.js,
  src/db/database.js, or src/routes/api.js for REST endpoints, SSE events,
  database schema/migrations, caching, or HTTP security headers.
---

# Unit 2: Backend API, SSE & SQLite DB (`unit-backend`)

## Exclusive Owned Files
- `src/server.js` (Express 5 app bootstrap, security headers, static serving, `/api` router mount, SPA fallback, graceful shutdown)
- `src/config.js` (`dotenv` loading, `runtimeConfig`, `updateApiKeys`, `getPublicConfig`, `STOCK_UNIVERSE`, `MARKET_INDICES`, `MemoryCache`, `findStockMeta`)
- `src/db/database.js` (Built-in `node:sqlite` `DatabaseSync` in WAL mode, 5 tables, 2 indexes, idempotent migrations, CRUD, alert evaluation, 30-min snapshot dedupe)
- `src/routes/api.js` (All 26 Express REST/SSE route handlers + `API_ENDPOINTS` catalog + `getMacroEma200Series`)
- `.agents/skills/unit-backend/**`

**Forbidden Writes:** `public/**`, `src/services/**`, `test/**`, `scripts/**`, `Dockerfile`, `render.yaml`, `package*.json`, `AGENTS.md`, `docs/**`.

## StockPulse TH Backend Invariants
1. **Runtime & Express 5.3.x Compatibility:**
   - Node.js `>=22.0.0` built-in `node:sqlite` (`DatabaseSync`) with `PRAGMA journal_mode = WAL;` and `PRAGMA foreign_keys = ON;`.
   - Always honor `process.env.DB_DIR` and `process.env.DB_PATH` so `test/api.test.js` isolated temp databases work deterministically.
   - Guard `app.listen` with `if (require.main === module)` and export `app` from `src/server.js`.
2. **Standard JSON & SSE Contracts (`docs/CONTRACTS.md`):**
   - Every `/api/*` JSON endpoint returns `{ ok: true, ... }` (2xx) or `{ ok: false, error: "<clear message>" }` (4xx/5xx).
   - SSE `GET /api/stream?symbols=...` sets `text/event-stream`, emits `event: quotes`, `event: alerts`, and `: ping` every 15s, caps symbols cleanly, and **must** clear all intervals on `req.on('close')`.
   - **Route Parity Rule:** Adding, renaming, or removing any route in `src/routes/api.js` requires a Commander-approved update to `.agents/team-manifest.json` (`apiContract`) and `docs/CONTRACTS.md`, otherwise `npm run verify:team` will fail.
3. **Database Schema & Migrations:**
   - 5 tables: `tracked_stocks`, `watchlist`, `price_alerts`, `portfolio_positions`, `analysis_history`.
   - Any schema change must be idempotent (e.g., `CREATE TABLE IF NOT EXISTS`, guarded `ALTER TABLE`) and never break existing rows or `seedDefaults(STOCK_UNIVERSE)`.
4. **Cross-Unit Service Contract (`unit-quant-data`):**
   - `src/routes/api.js` consumes exported functions from `marketService`, `newsService`, `analysisService`, and `backtestService` (including `getMacroEma200Series` calling `fetchChartData` + `calcEMA`).
   - `src/config.js` and `src/db/database.js` exports (`runtimeConfig`, `MARKET_INDICES`, `cache`, `findStockMeta`, `recordAnalysisSnapshot`, `listTrackedStocks`) are consumed by `src/services/*` — do not break their signatures without Commander contract approval.
5. **Security Guardrails:**
   - Keep `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, and `express.json({ limit: '1mb' })`.
   - Mask API keys in `getPublicConfig()` — never return raw `FINNHUB_API_KEY`, `GEMINI_API_KEY`, or `OPENAI_API_KEY`.
   - **Security Caveat (`POST /api/config`):** Currently unauthenticated and persists keys to `.env` on disk (`src/config.js`). Flag any public production exposure to Commander before expanding write capabilities.

## Verification Commands (Mandatory Before Handoff)
```bash
npm run verify:backend && npm run test:api
```
Confirm:
- All 4 backend JS files pass `node --check`.
- All tests in `test/api.test.js` pass offline with `0` failures.
- If routes changed, confirm `npm run verify:team` passes after Commander updates manifest & `docs/CONTRACTS.md`.

## Handoff to Commander
Deliver a 5-Component Handoff (`Observation`, `Logic Chain`, `Caveats`, `Conclusion`, `Verification Method`) detailing modified files, route/schema deltas, security notes, and verbatim command outputs.
