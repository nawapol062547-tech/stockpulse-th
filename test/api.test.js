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
