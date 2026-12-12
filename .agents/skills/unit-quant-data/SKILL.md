---
name: unit-quant-data
description: >-
  Market data fetchers, bilingual news sentiment NLP, technical indicators,
  chart Buy/Sell signal engine, and causal backtesting unit for StockPulse TH.
  Use when modifying src/services/marketService.js, newsService.js,
  analysisService.js, or backtestService.js.
---

# Unit 3: Market Data, News NLP & Quant/Backtest (`unit-quant-data`)

## Exclusive Owned Files
- `src/services/marketService.js` (Yahoo Finance v8 chart / v1 search + optional Finnhub US quote, concurrency semaphore `MAX_CONCURRENT=3`, in-flight deduplication, 429 retry/backoff, OHLCV normalization)
- `src/services/newsService.js` (Google News RSS TH/EN XML parser, Yahoo Search news, optional Finnhub company news, bilingual Thai+English sentiment lexicon, title dedupe)
- `src/services/analysisService.js` (EMA 20/50/200, Wilder RSI 14, MACD 12/26/9, Bollinger 20/2, Wilder ATR 14, Chandelier ATR Trailing Stop, SET tick rounding, 4-factor 0–100 score, Trade & Hybrid 50/50 plans, Gemini/OpenAI/Built-in Thai thesis, auto Support/Resistance trendlines, 8 candlestick patterns, chart BUY/SELL signal fusion, daily recommendations)
- `src/services/backtestService.js` (Strictly causal 1Y–20Y daily backtest engine comparing `Buy & Hold`, `V2`, and `V3 Hybrid` with next-bar-open fills and `0.10%` fee/slippage per side)
- `.agents/skills/unit-quant-data/**`

**Forbidden Writes:** `public/**`, `src/server.js`, `src/config.js`, `src/db/**`, `src/routes/**`, `test/**`, `scripts/**`, `Dockerfile`, `render.yaml`, `package*.json`, `AGENTS.md`, `docs/**`.

## StockPulse TH Quant & Data Invariants
1. **Strict Causality (Zero Look-Ahead Bias):**
   - `backtestService.js` and `generateChartBuySellSignals` MUST decide using data available at bar `i` close and execute entries/exits strictly at bar `i + 1` open (or documented causal rules). Never peek at future candles or future news timestamps.
2. **External Provider Resilience & Rate Limits:**
   - Preserve Yahoo Finance `MAX_CONCURRENT = 3` semaphore pacing, `query1`/`query2` rotation, `AbortController` timeouts, in-flight deduplication, and `MemoryCache` TTLs (`config.js`).
   - Keep zero-API-key fallback fully functional (Yahoo + Google News RSS + Built-in Thai Quant NLP thesis) whenever `FINNHUB_API_KEY`, `GEMINI_API_KEY`, or `OPENAI_API_KEY` are absent.
3. **Thai & US Market Accuracy:**
   - Preserve SET tick-size rounding (`roundPrice`) for `.BK` / `THB` symbols vs 2-decimal rounding for US / `USD` symbols.
   - Maintain bilingual Thai + English lexicon quality in `newsService.js` (`>= 0.25` positive, `<= -0.25` negative).
4. **Exported Module Contract (`docs/CONTRACTS.md`):**
   - Preserve all exports consumed by `src/routes/api.js` and `test/api.test.js`:
     - `marketService`: `fetchChartData`, `fetchQuote`, `fetchMarketOverview`, `searchSymbols`
     - `newsService`: `analyzeHeadlineSentiment`, `fetchSymbolNews`, `fetchMarketNews`
     - `analysisService`: `calcEMA`, `calcRSI`, `calcATRSeries`, `calcMACD`, `computeIndicatorSeries`, `computeTrendlines`, `serializeTrendlines`, `detectCandlestickPattern`, `generateChartBuySellSignals`, `analyzeStock`, `generateAiDeepDive`, `getDailyRecommendations`
     - `backtestService`: `runBacktestOnCandles`, `runSymbolBacktest`
   - If a formula/schema change alters response keys consumed by routes or UI (e.g., `tradePlan`, `hybridPlan`, `signals`, `strategies`, `curves`), submit a **Contract Change Request** to Commander before editing.

## Verification Commands (Mandatory Before Handoff)
```bash
npm run verify:quant && npm run test:api
```
Confirm:
- All 4 service files pass `node --check`.
- All deterministic quant, signal, trendline, candlestick, and backtest tests in `test/api.test.js` pass offline with `0` failures.

## Handoff to Commander
Deliver a 5-Component Handoff (`Observation`, `Logic Chain`, `Caveats`, `Conclusion`, `Verification Method`) detailing formula/data changes, causality checks, export compatibility, and verbatim command outputs.
