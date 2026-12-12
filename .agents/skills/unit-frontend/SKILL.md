---
name: unit-frontend
description: >-
  Frontend and TradingView Chart UI/UX unit for StockPulse TH. Use when editing
  public/index.html, public/css/styles.css, public/js/app.js, or
  public/js/chart.js to update the minimalist dark/light UI, chart overlays,
  markers, backtest canvas, SSE client, or responsive layouts.
---

# Unit 1: Frontend & Chart UI/UX (`unit-frontend`)

## Exclusive Owned Files
- `public/index.html` (578 lines — single-page Thai UI, 5 group pills, 5 detail tabs, 4 right-rail tabs, 3 modals)
- `public/css/styles.css` (1,544 lines — Deep Obsidian dark + `[data-theme="light"]` tokens, responsive breakpoints `1024px` & `680px`)
- `public/js/app.js` (1,353 lines — `state`, REST `apiRequest`, SSE `EventSource('/api/stream')`, DOM rendering, Backtest 2D canvas)
- `public/js/chart.js` (546 lines — `window.StockChartController` wrapping 3 synchronized TradingView Lightweight Charts v4.2.3 instances)
- `public/js/vendor/lightweight-charts.js` (**Read-only locked** unless Commander + DevOps explicitly approve a library upgrade)
- `.agents/skills/unit-frontend/**`

**Forbidden Writes:** `src/**`, `test/**`, `scripts/**`, `Dockerfile`, `render.yaml`, `package*.json`, `AGENTS.md`, `docs/**`.

## StockPulse TH Frontend Invariants
1. **Zero-Bundler ES2022 Vanilla Stack:** Scripts load in strict order inside `public/index.html`:
   1. `/js/vendor/lightweight-charts.js` (`window.LightweightCharts`)
   2. `/js/chart.js` (`window.StockChartController`)
   3. `/js/app.js`
   Do not introduce bundlers, JSX, or npm frontend build steps.
2. **Design System (Minimalist Deep Obsidian):**
   - Preserve Thai typography (`IBM Plex Sans Thai`, tabular numbers via `IBM Plex Mono` / `.num`), dark default (`data-theme="dark"`) + light toggle (`[data-theme="light"]`), and responsive mobile layout (`<= 1024px`, `<= 680px`).
3. **133 DOM ID Contract (`public/index.html` ↔ `public/js/app.js` + `public/js/chart.js`):**
   - Currently `app.js` binds **131** IDs and `chart.js` binds **2** IDs (`rsi-live-value`, `macd-live-value`).
   - **Legacy ID Caveat:** `#tech-ema20` displays `EMA 20 / 50`, `#tech-ema50` displays `EMA 200`, and `#tech-sr` displays `ATR Trailing`. Never rename an `id` in `index.html` without updating every matching `getElementById` call in `app.js`/`chart.js` in the same change.
4. **`StockChartController` Public Contract (11 methods called by `app.js`):**
   - Preserve signatures of: `applyTheme`, `setChartType`, `setShowTrendlines`, `setShowSignals`, `setShowEma`, `setShowTrailingStop`, `setShowBollinger`, `setShowLevels`, `applyTradePlanLines`, `render`, `updateLiveQuote`.
5. **Backend REST & SSE Contract (`docs/CONTRACTS.md`):**
   - Expect `{ ok: true, ... }` on 2xx and `{ ok: false, error }` on error via `apiRequest`.
   - SSE `/api/stream?symbols=...` emits `quotes` (`{ timestamp, quotes }`) and `alerts` (`{ timestamp, alerts }`).
   - If a UI change needs a new backend endpoint or JSON field, **stop and send a Contract Change Request to Commander** — never edit `src/routes/api.js`.

## Verification Commands (Mandatory Before Handoff)
```bash
npm run verify:frontend
```
Confirm:
- `node --check public/js/app.js` and `node --check public/js/chart.js` exit `0`.
- `0` missing `getElementById` bindings against `public/index.html`.
- `0` missing local `<script src>` / `<link href>` static assets under `public/`.

## Handoff to Commander
Deliver a 5-Component Handoff (`Observation`, `Logic Chain`, `Caveats`, `Conclusion`, `Verification Method`) listing modified `public/` files, DOM/Chart contract status, and verbatim `npm run verify:frontend` output.
