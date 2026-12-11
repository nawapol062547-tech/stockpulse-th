const express = require('express');
const {
  runtimeConfig,
  updateApiKeys,
  getPublicConfig,
  cache,
} = require('../config');
const db = require('../db/database');
const {
  fetchChartData,
  fetchQuote,
  fetchMarketOverview,
  searchSymbols,
} = require('../services/marketService');
const { fetchMarketNews, fetchSymbolNews } = require('../services/newsService');
const {
  calcEMA,
  computeIndicatorSeries,
  computeTrendlines,
  serializeTrendlines,
  generateChartBuySellSignals,
  analyzeStock,
  getDailyRecommendations,
} = require('../services/analysisService');
const { runSymbolBacktest } = require('../services/backtestService');

const router = express.Router();

const API_ENDPOINTS = [
  {
    method: 'GET',
    path: '/api/recommendations?market=ALL',
    title: 'หุ้นน่าซื้อประจำวัน (Daily Buy Picks)',
    description: 'จัดอันดับหุ้นในเครื่องสแกน (SET + US) ที่น่าซื้อวันนี้ พร้อมคะแนน โซนซื้อ เป้าหมาย ตัดขาดทุน และเหตุผล',
  },
  {
    method: 'GET',
    path: '/api/analyze/BDMS.BK?ai=1',
    title: 'วิเคราะห์หุ้นรายตัว (Technical + News + AI)',
    description: 'เจาะลึก RSI, MACD, EMA 20/50, Bollinger, ATR, ข่าวล่าสุด บทวิเคราะห์เชิงลึก และบันทึกประวัติลง SQLite',
  },
  {
    method: 'GET',
    path: '/api/chart/NVDA?range=3mo',
    title: 'กราฟแท่งเทียน + EMA 20/50/200 + ATR Trailing Stop + เทรนไลน์',
    description: 'ข้อมูล OHLCV พร้อมอินดิเคเตอร์ครบชุด เทรนไลน์ และสัญญาณ Buy/Sell รองรับ 1d, 5d, 1mo, 3mo, 6mo, 1y',
  },
  {
    method: 'GET',
    path: '/api/signals/NVDA?range=3mo',
    title: 'จุด Buy / Sell (ข่าวจริง + แท่งเทียน + เทรนไลน์ + ATR Stop)',
    description: 'คำนวณสัญญาณเข้าซื้อ/แบ่งขายที่ผ่านตัวกรอง EMA 200 และยืนยันด้วยวอลุ่มพร้อมเหตุผลและลิงก์ข่าวจริง',
  },
  {
    method: 'GET',
    path: '/api/backtest/NVDA?years=5',
    title: 'ทดสอบกลยุทธ์ย้อนหลัง 1–20 ปี (Causal Backtest)',
    description: 'เปรียบเทียบ Buy & Hold vs V2 (EMA200 + ATR Stop) vs V3 Hybrid (50/50) พร้อม CAGR, MaxDD, Sharpe และ Equity Curve',
  },
  {
    method: 'GET',
    path: '/api/news?market=ALL',
    title: 'ข่าวหุ้นสด + วิเคราะห์ Sentiment',
    description: 'รวมข่าวไทย-ต่างประเทศจาก Google News RSS & Yahoo Finance พร้อมแยกข่าวบวก/ลบ/กลาง',
  },
  {
    method: 'GET',
    path: '/api/portfolio',
    title: 'พอร์ตลงทุนและคำนวณกำไร/ขาดทุน Real-Time',
    description: 'อ่านพอร์ตที่บันทึกใน SQLite พร้อมคำนวณราคาปัจจุบัน มูลค่า และ P&L สด (รองรับ POST / DELETE)',
  },
  {
    method: 'GET',
    path: '/api/alerts',
    title: 'ระบบแจ้งเตือนราคาและโซนเข้าซื้อ (SQLite)',
    description: 'จัดการการแจ้งเตือนราคาเมื่อถึงโซนซื้อ/เป้า/ตัดขาดทุน และส่งเตือนสดผ่าน SSE (รองรับ POST / DELETE)',
  },
  {
    method: 'GET',
    path: '/api/watchlist',
    title: 'Watchlist ซิงก์ฐานข้อมูล (SQLite)',
    description: 'ดึง เพิ่ม หรือลบหุ้นที่ติดตามบนฐานข้อมูล (รองรับ POST / DELETE)',
  },
  {
    method: 'GET',
    path: '/api/history/BDMS.BK',
    title: 'ประวัติผลวิเคราะห์ย้อนหลัง',
    description: 'ดูพัฒนาการคะแนน สัญญาณซื้อ และราคาของหุ้นที่ระบบบันทึกไว้ใน SQLite',
  },
  {
    method: 'GET',
    path: '/api/stocks',
    title: 'จัดการรายชื่อหุ้นในเครื่องสแกนประจำวัน',
    description: 'ดู เพิ่ม (POST) หรือลบ (DELETE) หุ้นไทย (.BK) และหุ้นต่างประเทศเข้าสู่เครื่องสแกนอัตโนมัติ',
  },
  {
    method: 'GET',
    path: '/api/stream?symbols=BDMS.BK,NVDA',
    title: 'สตรีมราคาและแจ้งเตือน Real-Time (SSE)',
    description: 'Server-Sent Events ส่งราคาสดและแจ้งเตือนราคาที่เข้าเงื่อนไขแบบ Real-Time',
  },
];

// ---------- Health & Overview ----------

router.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'StockPulse TH Full-Stack API',
    version: '2.0.0',
    uptimeSec: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    database: db.getDbStats(),
    config: getPublicConfig(),
    endpoints: API_ENDPOINTS,
  });
});

router.get('/market-overview', async (_req, res) => {
  try {
    const data = await fetchMarketOverview();
    res.json({ ok: true, updatedAt: Date.now(), data });
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message });
  }
});

router.get('/search', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json({ ok: true, data: [] });
    const data = await searchSymbols(q);
    res.json({ ok: true, query: q, data });
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message });
  }
});

// ---------- Scanner Stock Universe CRUD ----------

router.get('/stocks', (req, res) => {
  const market = String(req.query.market || 'ALL').toUpperCase();
  const list = db.listTrackedStocks(market);
  res.json({ ok: true, count: list.length, data: list });
});

router.post('/stocks', async (req, res) => {
  try {
    const { symbol, name, sector } = req.body || {};
    const cleanSym = String(symbol || '').trim().toUpperCase();
    if (!cleanSym) return res.status(400).json({ ok: false, error: 'กรุณาระบุสัญลักษณ์หุ้น เช่น SCB.BK หรือ META' });

    // Validate live existence on Yahoo Finance and auto-enrich metadata
    const quote = await fetchQuote(cleanSym);
    const saved = db.upsertTrackedStock({
      symbol: quote.symbol,
      displaySymbol: quote.displaySymbol,
      name: name || quote.name,
      nameEn: quote.nameEn || quote.name,
      market: quote.symbol.endsWith('.BK') ? 'TH' : 'US',
      sector: sector || quote.sector,
      currency: quote.currency,
    });
    cache.clear();
    res.status(201).json({ ok: true, message: `เพิ่ม ${saved.symbol} เข้าเครื่องสแกนประจำวันแล้ว`, data: saved });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

router.delete('/stocks/:symbol', (req, res) => {
  const removed = db.removeTrackedStock(req.params.symbol);
  if (!removed) return res.status(404).json({ ok: false, error: 'ไม่พบหุ้นนี้ในเครื่องสแกน' });
  cache.clear();
  res.json({ ok: true, message: `ลบ ${req.params.symbol.toUpperCase()} ออกจากเครื่องสแกนแล้ว` });
});

// ---------- Quotes, Charts, News & Analysis ----------

router.get('/quote/:symbol', async (req, res) => {
  try {
    const data = await fetchQuote(req.params.symbol);
    const triggeredAlerts = db.evaluateAlertsForQuote(data.symbol, data.price);
    res.json({ ok: true, data, triggeredAlerts });
  } catch (err) {
    res.status(404).json({ ok: false, error: err.message });
  }
});

async function getMacroEma200Series(symbol) {
  try {
    const refChart = await fetchChartData(symbol, '2y', '1d');
    const closes = refChart.candles.map((c) => c.close);
    const period = Math.min(200, Math.max(50, closes.length - 5));
    const arr = calcEMA(closes, period);
    const map = new Map();
    let latest = null;
    for (let i = 0; i < refChart.candles.length; i += 1) {
      if (arr[i] != null) {
        const val = Number(arr[i].toFixed(4));
        map.set(refChart.candles[i].time, val);
        latest = val;
      }
    }
    return { map, latest };
  } catch {
    return { map: new Map(), latest: null };
  }
}

router.get('/chart/:symbol', async (req, res) => {
  try {
    const range = String(req.query.range || '3mo');
    const interval = req.query.interval ? String(req.query.interval) : undefined;
    const isDaily = !['1d', '5d'].includes(range);
    const [chart, news, macro200] = await Promise.all([
      fetchChartData(req.params.symbol, range, interval),
      fetchSymbolNews(req.params.symbol, 14).catch(() => []),
      isDaily ? getMacroEma200Series(req.params.symbol) : Promise.resolve({ map: new Map(), latest: null }),
    ]);
    const indicators = computeIndicatorSeries(chart.candles);

    // Populate complete edge-to-edge EMA 200 on 1mo/3mo/6mo/1y charts from 2y reference series
    if (isDaily && macro200.map.size > 0) {
      const projected = chart.candles
        .filter((c) => macro200.map.has(c.time))
        .map((c) => ({ time: c.time, value: macro200.map.get(c.time) }));
      if (projected.length > indicators.ema200.length) {
        indicators.ema200 = projected;
      }
    }

    const trendlines = computeTrendlines(chart.candles);
    const signals = generateChartBuySellSignals(chart.candles, news, chart.currency, trendlines, macro200.latest);
    res.json({
      ok: true,
      data: {
        ...chart,
        indicators,
        trendlines: serializeTrendlines(trendlines),
        signals,
      },
    });
  } catch (err) {
    res.status(404).json({ ok: false, error: err.message });
  }
});

router.get('/signals/:symbol', async (req, res) => {
  try {
    const range = String(req.query.range || '3mo');
    const [chart, news, macro200] = await Promise.all([
      fetchChartData(req.params.symbol, range),
      fetchSymbolNews(req.params.symbol, 14).catch(() => []),
      getMacroEma200Series(req.params.symbol),
    ]);
    const trendlines = computeTrendlines(chart.candles);
    const signals = generateChartBuySellSignals(chart.candles, news, chart.currency, trendlines, macro200.latest);
    res.json({
      ok: true,
      symbol: chart.symbol,
      range,
      macroEma200: macro200.latest,
      count: signals.length,
      newsSignalsCount: signals.filter((s) => s.source.includes('NEWS')).length,
      candleSignalsCount: signals.filter((s) => s.source.includes('CANDLE')).length,
      trendlines: serializeTrendlines(trendlines),
      data: signals,
    });
  } catch (err) {
    res.status(404).json({ ok: false, error: err.message });
  }
});

router.get('/backtest/:symbol', async (req, res) => {
  try {
    const years = Number(req.query.years) || 5;
    const data = await runSymbolBacktest(req.params.symbol, years);
    res.json({ ok: true, data });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

router.get('/news', async (req, res) => {
  try {
    const market = String(req.query.market || 'ALL').toUpperCase();
    const symbol = String(req.query.symbol || '').trim().toUpperCase();
    const limit = Math.min(40, Math.max(5, Number(req.query.limit) || 24));
    const data = await fetchMarketNews({ market, symbol, limit });
    res.json({
      ok: true,
      market,
      symbol: symbol || null,
      count: data.length,
      updatedAt: Date.now(),
      data,
    });
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message });
  }
});

router.get('/analyze/:symbol', async (req, res) => {
  try {
    const includeAi = req.query.ai === '1' || req.query.ai === 'true';
    const data = await analyzeStock(req.params.symbol, { includeAi });
    res.json({ ok: true, data });
  } catch (err) {
    res.status(404).json({ ok: false, error: err.message });
  }
});

router.get('/recommendations', async (req, res) => {
  try {
    const market = String(req.query.market || 'ALL').toUpperCase();
    const limit = Math.min(30, Math.max(1, Number(req.query.limit) || 20));
    const data = await getDailyRecommendations({ market, limit });
    res.json({
      ok: true,
      market,
      count: data.length,
      updatedAt: Date.now(),
      data,
    });
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message });
  }
});

router.get('/history/:symbol', (req, res) => {
  const limit = Number(req.query.limit) || 20;
  const data = db.getAnalysisHistory(req.params.symbol, limit);
  res.json({ ok: true, symbol: req.params.symbol.toUpperCase(), count: data.length, data });
});

// ---------- Watchlist CRUD (SQLite) ----------

router.get('/watchlist', (_req, res) => {
  const items = db.getWatchlist();
  res.json({ ok: true, count: items.length, data: items });
});

router.post('/watchlist', (req, res) => {
  try {
    const { symbol } = req.body || {};
    const items = db.addWatchlist(symbol);
    res.status(201).json({ ok: true, count: items.length, data: items });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

router.delete('/watchlist/:symbol', (req, res) => {
  const items = db.removeWatchlist(req.params.symbol);
  res.json({ ok: true, count: items.length, data: items });
});

// ---------- Price Alerts CRUD (SQLite) ----------

router.get('/alerts', (req, res) => {
  const symbol = req.query.symbol ? String(req.query.symbol) : '';
  const status = req.query.status ? String(req.query.status) : '';
  const data = db.listAlerts({ symbol, status });
  res.json({ ok: true, count: data.length, data });
});

router.post('/alerts', (req, res) => {
  try {
    const created = db.createAlert(req.body || {});
    res.status(201).json({ ok: true, message: 'สร้างการแจ้งเตือนราคาแล้ว', data: created });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

router.delete('/alerts/:id', (req, res) => {
  const ok = db.deleteAlert(req.params.id);
  if (!ok) return res.status(404).json({ ok: false, error: 'ไม่พบการแจ้งเตือนนี้' });
  res.json({ ok: true, message: 'ลบการแจ้งเตือนแล้ว' });
});

// ---------- Portfolio Positions CRUD + Real-Time P&L (SQLite) ----------

router.get('/portfolio', async (_req, res) => {
  try {
    const positions = db.listPositions();
    const uniqueSymbols = [...new Set(positions.map((p) => p.symbol))];

    const quoteMap = {};
    const settled = await Promise.allSettled(uniqueSymbols.map((sym) => fetchQuote(sym)));
    settled.forEach((r) => {
      if (r.status === 'fulfilled') {
        quoteMap[r.value.symbol] = r.value;
      }
    });

    const summary = {
      THB: { cost: 0, value: 0, pnl: 0, pnlPercent: 0 },
      USD: { cost: 0, value: 0, pnl: 0, pnlPercent: 0 },
    };

    const enriched = positions.map((pos) => {
      const q = quoteMap[pos.symbol];
      const currentPrice = q?.price ?? pos.avgCost;
      const costBasis = pos.shares * pos.avgCost;
      const marketValue = pos.shares * currentPrice;
      const pnl = marketValue - costBasis;
      const pnlPercent = costBasis > 0 ? (pnl / costBasis) * 100 : 0;
      const cur = pos.currency === 'THB' ? 'THB' : 'USD';

      summary[cur].cost += costBasis;
      summary[cur].value += marketValue;
      summary[cur].pnl += pnl;

      return {
        ...pos,
        displaySymbol: pos.symbol.replace(/\.BK$/i, ''),
        currentPrice: Number(currentPrice.toFixed(2)),
        dayChangePercent: q?.changePercent ?? 0,
        costBasis: Number(costBasis.toFixed(2)),
        marketValue: Number(marketValue.toFixed(2)),
        pnl: Number(pnl.toFixed(2)),
        pnlPercent: Number(pnlPercent.toFixed(2)),
      };
    });

    ['THB', 'USD'].forEach((cur) => {
      summary[cur].cost = Number(summary[cur].cost.toFixed(2));
      summary[cur].value = Number(summary[cur].value.toFixed(2));
      summary[cur].pnl = Number(summary[cur].pnl.toFixed(2));
      summary[cur].pnlPercent =
        summary[cur].cost > 0 ? Number(((summary[cur].pnl / summary[cur].cost) * 100).toFixed(2)) : 0;
    });

    res.json({ ok: true, count: enriched.length, summary, data: enriched });
  } catch (err) {
    res.status(502).json({ ok: false, error: err.message });
  }
});

router.post('/portfolio', (req, res) => {
  try {
    const created = db.createPosition(req.body || {});
    res.status(201).json({ ok: true, message: 'บันทึกรายการเข้าพอร์ตเรียบร้อย', data: created });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

router.delete('/portfolio/:id', (req, res) => {
  const ok = db.deletePosition(req.params.id);
  if (!ok) return res.status(404).json({ ok: false, error: 'ไม่พบรายการในพอร์ตนี้' });
  res.json({ ok: true, message: 'ลบรายการออกจากพอร์ตแล้ว' });
});

// ---------- Server-Sent Events (SSE) Real-Time Quotes + Alert Push ----------

router.get('/stream', (req, res) => {
  const symbolsParam = String(req.query.symbols || 'BDMS.BK,NVDA');
  const requestedSymbols = symbolsParam
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean)
    .slice(0, 8);

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let closed = false;

  const pushTick = async () => {
    if (closed) return;
    // Also monitor any symbols that currently have ACTIVE price alerts
    const alertSymbols = db.listAlerts({ status: 'ACTIVE' }).map((a) => a.symbol);
    const symbols = [...new Set([...requestedSymbols, ...alertSymbols])].slice(0, 10);

    const settled = await Promise.allSettled(symbols.map((sym) => fetchQuote(sym)));
    const quotes = [];
    const triggeredAlerts = [];

    for (const r of settled) {
      if (r.status === 'fulfilled') {
        const q = r.value;
        quotes.push(q);
        const hits = db.evaluateAlertsForQuote(q.symbol, q.price);
        if (hits.length) triggeredAlerts.push(...hits);
      }
    }

    if (!closed && quotes.length) {
      res.write(`event: quotes\ndata: ${JSON.stringify({ timestamp: Date.now(), quotes })}\n\n`);
    }
    if (!closed && triggeredAlerts.length) {
      res.write(`event: alerts\ndata: ${JSON.stringify({ timestamp: Date.now(), alerts: triggeredAlerts })}\n\n`);
    }
  };

  pushTick();
  const timer = setInterval(pushTick, runtimeConfig.streamIntervalMs);
  const heartbeat = setInterval(() => {
    if (!closed) res.write(': ping\n\n');
  }, 15000);

  req.on('close', () => {
    closed = true;
    clearInterval(timer);
    clearInterval(heartbeat);
  });
});

// ---------- Runtime API Configuration ----------

router.get('/config', (_req, res) => {
  res.json({
    ok: true,
    data: getPublicConfig(),
    database: db.getDbStats(),
    endpoints: API_ENDPOINTS,
  });
});

router.post('/config', (req, res) => {
  const { finnhubApiKey, geminiApiKey, openaiApiKey, streamIntervalMs } = req.body || {};
  updateApiKeys({ finnhubApiKey, geminiApiKey, openaiApiKey, streamIntervalMs });
  cache.clear();
  res.json({
    ok: true,
    message: 'บันทึกการตั้งค่า API เรียบร้อยแล้ว',
    data: getPublicConfig(),
  });
});

module.exports = router;
