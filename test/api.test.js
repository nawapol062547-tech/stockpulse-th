const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

// Use an isolated temporary SQLite database for tests
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stockpulse-test-'));
process.env.DB_DIR = tmpDir;
process.env.DB_PATH = path.join(tmpDir, 'test.db');

const app = require('../src/server');
const db = require('../src/db/database');
const { computeIndicatorSeries } = require('../src/services/analysisService');

let server;
let baseUrl;

test.before(async () => {
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      baseUrl = `http://127.0.0.1:${port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('GET /api/health returns database stats and endpoint catalog', async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.ok, true);
  assert.equal(json.version, '2.0.0');
  assert.ok(json.database.trackedStocks >= 12);
  assert.ok(Array.isArray(json.endpoints) && json.endpoints.length >= 8);
});

test('SQLite Watchlist CRUD works end-to-end', async () => {
  const addRes = await fetch(`${baseUrl}/api/watchlist`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ symbol: 'SCB.BK' }),
  });
  assert.equal(addRes.status, 201);
  const added = await addRes.json();
  assert.ok(added.data.some((w) => w.symbol === 'SCB.BK'));

  const delRes = await fetch(`${baseUrl}/api/watchlist/SCB.BK`, { method: 'DELETE' });
  assert.equal(delRes.status, 200);
  const afterDel = await delRes.json();
  assert.ok(!afterDel.data.some((w) => w.symbol === 'SCB.BK'));
});

test('SQLite Price Alerts CRUD and trigger evaluation work accurately', async () => {
  const createRes = await fetch(`${baseUrl}/api/alerts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ symbol: 'PTT.BK', condition: 'BELOW', targetPrice: 40, note: 'Test buy zone' }),
  });
  assert.equal(createRes.status, 201);
  const { data: created } = await createRes.json();
  assert.equal(created.status, 'ACTIVE');

  // Price above target should not trigger
  assert.equal(db.evaluateAlertsForQuote('PTT.BK', 42.5).length, 0);

  // Price at/below target should trigger and mark TRIGGERED
  const hits = db.evaluateAlertsForQuote('PTT.BK', 38.0);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].status, 'TRIGGERED');
  assert.equal(hits[0].triggeredPrice, 38.0);

  const delRes = await fetch(`${baseUrl}/api/alerts/${created.id}`, { method: 'DELETE' });
  assert.equal(delRes.status, 200);
});

test('SQLite Portfolio CRUD persists positions cleanly', async () => {
  const createRes = await fetch(`${baseUrl}/api/portfolio`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      symbol: 'BDMS.BK',
      shares: 500,
      avgCost: 20.5,
      targetPrice: 24,
      stopLoss: 19.5,
      note: 'Core position',
    }),
  });
  assert.equal(createRes.status, 201);
  const { data: pos } = await createRes.json();
  assert.equal(pos.symbol, 'BDMS.BK');
  assert.equal(pos.currency, 'THB');

  const delRes = await fetch(`${baseUrl}/api/portfolio/${pos.id}`, { method: 'DELETE' });
  assert.equal(delRes.status, 200);
});

test('computeIndicatorSeries calculates EMA20, EMA50, RSI14, Bollinger Bands, and MACD', () => {
  const candles = Array.from({ length: 70 }, (_, i) => {
    const close = 100 + Math.sin(i / 5) * 8 + i * 0.25;
    return {
      time: 1700000000 + i * 86400,
      open: close - 0.5,
      high: close + 1.2,
      low: close - 1.1,
      close,
      volume: 1000000 + i * 10000,
    };
  });

  const series = computeIndicatorSeries(candles);
  assert.ok(series.ema20.length > 40);
  assert.ok(series.ema50.length > 15);
  assert.ok(series.rsi14.length > 50);
  assert.ok(series.bbUpper.length > 45);
  assert.ok(series.bbLower.length > 45);
  assert.ok(series.macdLine.length > 35);
  assert.ok(series.macdSignal.length > 25);
  assert.ok(series.macdHistogram.length > 25);
  assert.ok(series.bbUpper[0].value > series.bbLower[0].value);
});

test('Group filtering returns MAG7, SET50, SP500, and NDX100 stocks accurately', async () => {
  const mag7 = await (await fetch(`${baseUrl}/api/stocks?market=MAG7`)).json();
  const set50 = await (await fetch(`${baseUrl}/api/stocks?market=SET50`)).json();
  const sp500 = await (await fetch(`${baseUrl}/api/stocks?market=SP500`)).json();
  const ndx100 = await (await fetch(`${baseUrl}/api/stocks?market=NDX100`)).json();

  assert.equal(mag7.count, 7);
  assert.ok(set50.data.some((s) => s.symbol === '^SET50.BK'));
  assert.ok(sp500.data.some((s) => s.symbol === 'SPY'));
  assert.ok(ndx100.data.some((s) => s.symbol === 'QQQ'));
});

test('generateChartBuySellSignals maps real bullish & bearish news to BUY/SELL markers', () => {
  const { generateChartBuySellSignals } = require('../src/services/analysisService');
  const baseTs = 1730000000;
  const candles = Array.from({ length: 40 }, (_, i) => ({
    time: baseTs + i * 86400,
    open: 100 + i * 0.2,
    high: 102 + i * 0.2,
    low: 99 + i * 0.2,
    close: 101 + i * 0.2,
    volume: 1000000,
  }));

  const news = [
    {
      title: 'NVDA profit surges on strong AI demand, analysts upgrade to buy',
      url: 'https://example.com/1',
      source: 'Reuters',
      publishedAt: (baseTs + 35 * 86400) * 1000,
      sentiment: 'positive',
      sentimentScore: 0.85,
    },
    {
      title: 'Warning: stock drops sharply after weak outlook and downgrade',
      url: 'https://example.com/2',
      source: 'Bloomberg',
      publishedAt: (baseTs + 28 * 86400) * 1000,
      sentiment: 'negative',
      sentimentScore: -0.8,
    },
  ];

  const signals = generateChartBuySellSignals(candles, news, 'USD');
  assert.ok(signals.some((s) => s.type === 'BUY' && s.source.includes('NEWS')));
  assert.ok(signals.some((s) => s.type === 'SELL' && s.source.includes('NEWS')));
});

test('computeTrendlines and detectCandlestickPattern identify support/resistance rays and Engulfing patterns', () => {
  const { computeTrendlines, detectCandlestickPattern } = require('../src/services/analysisService');
  const baseTs = 1730000000;
  const candles = Array.from({ length: 45 }, (_, i) => {
    const wave = Math.sin(i / 3) * 3;
    const base = 100 + i * 0.4 + wave;
    return {
      time: baseTs + i * 86400,
      open: base - 0.5,
      high: base + 1.8,
      low: base - 1.8,
      close: base + 0.5,
      volume: 1000000,
    };
  });

  const tl = computeTrendlines(candles);
  assert.ok(tl.support && tl.support.points.length === 2);
  assert.ok(tl.resistance && tl.resistance.points.length === 2);

  // Inject a clean Bullish Engulfing candle at the end
  const testCandles = [
    { time: 1, open: 105, high: 106, low: 102, close: 103, volume: 100 },
    { time: 2, open: 103, high: 104, low: 99, close: 100, volume: 100 },
    { time: 3, open: 99.8, high: 105, low: 99.5, close: 104.5, volume: 200 },
  ];
  const pat = detectCandlestickPattern(testCandles, 2);
  assert.equal(pat?.nameEn, 'Bullish Engulfing');
  assert.equal(pat?.type, 'BUY');
});

test('runBacktestOnCandles computes causal Buy&Hold, V2, and V3 Hybrid metrics cleanly', () => {
  const { runBacktestOnCandles } = require('../src/services/backtestService');
  const baseTs = 1600000000;
  const candles = Array.from({ length: 420 }, (_, i) => {
    const trend = 100 + i * 0.25 + Math.sin(i / 8) * 6;
    return {
      time: baseTs + i * 86400,
      open: trend - 0.5,
      high: trend + 1.8,
      low: trend - 1.6,
      close: trend + 0.4,
      volume: 1500000 + (i % 5) * 200000,
    };
  });

  const bt = runBacktestOnCandles(candles, 1);
  assert.equal(bt.strategies.length, 3);
  assert.ok(bt.curves.dates.length > 20);
  assert.ok(Number.isFinite(bt.strategies[2].cagrPct));
  assert.ok(Number.isFinite(bt.strategies[2].maxDrawdownPct));
});
