const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.DB_DIR || path.join(__dirname, '..', '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'stockpulse.db');
const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS tracked_stocks (
    symbol TEXT PRIMARY KEY,
    display_symbol TEXT NOT NULL,
    name TEXT NOT NULL,
    name_en TEXT NOT NULL,
    market TEXT NOT NULL,
    sector TEXT NOT NULL,
    currency TEXT NOT NULL,
    news_query TEXT NOT NULL,
    groups TEXT NOT NULL DEFAULT '',
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS watchlist (
    symbol TEXT PRIMARY KEY,
    added_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS price_alerts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol TEXT NOT NULL,
    condition TEXT NOT NULL CHECK(condition IN ('ABOVE', 'BELOW')),
    target_price REAL NOT NULL,
    note TEXT DEFAULT '',
    status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'TRIGGERED')),
    triggered_price REAL,
    triggered_at INTEGER,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS portfolio_positions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol TEXT NOT NULL,
    shares REAL NOT NULL,
    avg_cost REAL NOT NULL,
    target_price REAL,
    stop_loss REAL,
    currency TEXT NOT NULL DEFAULT 'USD',
    note TEXT DEFAULT '',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS analysis_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol TEXT NOT NULL,
    price REAL NOT NULL,
    score INTEGER NOT NULL,
    signal TEXT NOT NULL,
    entry_low REAL,
    entry_high REAL,
    target_price REAL,
    stop_loss REAL,
    rsi14 REAL,
    created_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_alerts_symbol_status ON price_alerts(symbol, status);
  CREATE INDEX IF NOT EXISTS idx_history_symbol_time ON analysis_history(symbol, created_at DESC);
`);

// Safe migration for existing SQLite databases created before v2.1
try {
  db.exec("ALTER TABLE tracked_stocks ADD COLUMN groups TEXT NOT NULL DEFAULT ''");
} catch {
  // Column already exists
}

function seedDefaults(defaultStocks, defaultWatchlist = ['NVDA', 'AAPL', 'MSFT', 'BDMS.BK']) {
  const stmt = db.prepare(`
    INSERT INTO tracked_stocks
      (symbol, display_symbol, name, name_en, market, sector, currency, news_query, groups, is_default, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    ON CONFLICT(symbol) DO UPDATE SET
      groups = excluded.groups,
      name = excluded.name,
      name_en = excluded.name_en,
      sector = excluded.sector,
      news_query = excluded.news_query
  `);
  const now = Date.now();
  for (const s of defaultStocks) {
    stmt.run(
      s.symbol,
      s.displaySymbol,
      s.name,
      s.nameEn,
      s.market,
      s.sector,
      s.currency,
      s.newsQuery,
      Array.isArray(s.groups) ? s.groups.join(',') : String(s.groups || ''),
      now
    );
  }

  const watchCount = db.prepare('SELECT COUNT(*) AS cnt FROM watchlist').get().cnt;
  if (watchCount === 0) {
    const wStmt = db.prepare('INSERT OR IGNORE INTO watchlist (symbol, added_at) VALUES (?, ?)');
    defaultWatchlist.forEach((sym, i) => wStmt.run(sym, now - i * 1000));
  }
}

// ---------- Tracked Scanner Stocks ----------

function listTrackedStocks(filter = 'ALL') {
  const f = String(filter || 'ALL').toUpperCase();
  const rows = db.prepare('SELECT * FROM tracked_stocks ORDER BY is_default DESC, created_at ASC').all();

  const mapped = rows.map((r) => ({
    symbol: r.symbol,
    displaySymbol: r.display_symbol,
    name: r.name,
    nameEn: r.name_en,
    market: r.market,
    sector: r.sector,
    currency: r.currency,
    newsQuery: r.news_query,
    groups: (r.groups || '').split(',').filter(Boolean),
    isDefault: Boolean(r.is_default),
    createdAt: r.created_at,
  }));

  if (f === 'ALL') return mapped;
  if (f === 'TH' || f === 'US') return mapped.filter((s) => s.market === f);
  return mapped.filter((s) => s.groups.includes(f));
}

function upsertTrackedStock(stock) {
  const sym = String(stock.symbol || '').trim().toUpperCase();
  if (!sym) throw new Error('กรุณาระบุสัญลักษณ์หุ้น');
  const isTh = sym.endsWith('.BK');
  const display = stock.displaySymbol || sym.replace(/\.BK$/i, '');
  const now = Date.now();
  const groupsStr = Array.isArray(stock.groups)
    ? stock.groups.join(',')
    : stock.groups || (isTh ? 'SET50' : 'SP500');

  db.prepare(`
    INSERT INTO tracked_stocks
      (symbol, display_symbol, name, name_en, market, sector, currency, news_query, groups, is_default, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    ON CONFLICT(symbol) DO UPDATE SET
      name = excluded.name,
      name_en = excluded.name_en,
      sector = excluded.sector,
      groups = excluded.groups
  `).run(
    sym,
    display,
    stock.name || display,
    stock.nameEn || stock.name || display,
    stock.market || (isTh ? 'TH' : 'US'),
    stock.sector || (isTh ? 'ตลาดหลักทรัพย์ไทย (SET)' : 'ตลาดหุ้นต่างประเทศ'),
    stock.currency || (isTh ? 'THB' : 'USD'),
    stock.newsQuery || (isTh ? `${display} หุ้น SET` : `${display} stock`),
    groupsStr,
    now
  );

  return listTrackedStocks('ALL').find((s) => s.symbol === sym);
}

function removeTrackedStock(symbol) {
  const sym = String(symbol || '').trim().toUpperCase();
  const info = db.prepare('DELETE FROM tracked_stocks WHERE symbol = ?').run(sym);
  return info.changes > 0;
}

// ---------- Watchlist ----------

function getWatchlist() {
  return db
    .prepare('SELECT symbol, added_at FROM watchlist ORDER BY added_at DESC')
    .all()
    .map((r) => ({ symbol: r.symbol, addedAt: r.added_at }));
}

function addWatchlist(symbol) {
  const sym = String(symbol || '').trim().toUpperCase();
  if (!sym) throw new Error('กรุณาระบุสัญลักษณ์หุ้น');
  db.prepare('INSERT OR REPLACE INTO watchlist (symbol, added_at) VALUES (?, ?)').run(sym, Date.now());
  return getWatchlist();
}

function removeWatchlist(symbol) {
  const sym = String(symbol || '').trim().toUpperCase();
  db.prepare('DELETE FROM watchlist WHERE symbol = ?').run(sym);
  return getWatchlist();
}

// ---------- Price Alerts ----------

function listAlerts({ symbol = '', status = '' } = {}) {
  const clauses = [];
  const params = [];
  if (symbol) {
    clauses.push('symbol = ?');
    params.push(String(symbol).trim().toUpperCase());
  }
  if (status) {
    clauses.push('status = ?');
    params.push(String(status).trim().toUpperCase());
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return db
    .prepare(`SELECT * FROM price_alerts ${where} ORDER BY status ASC, created_at DESC`)
    .all(...params)
    .map(normalizeAlertRow);
}

function normalizeAlertRow(r) {
  return {
    id: r.id,
    symbol: r.symbol,
    condition: r.condition,
    targetPrice: r.target_price,
    note: r.note || '',
    status: r.status,
    triggeredPrice: r.triggered_price,
    triggeredAt: r.triggered_at,
    createdAt: r.created_at,
  };
}

function createAlert({ symbol, condition, targetPrice, note = '' }) {
  const sym = String(symbol || '').trim().toUpperCase();
  const cond = String(condition || '').trim().toUpperCase();
  const price = Number(targetPrice);
  if (!sym) throw new Error('กรุณาระบุสัญลักษณ์หุ้น');
  if (!['ABOVE', 'BELOW'].includes(cond)) throw new Error('เงื่อนไขต้องเป็น ABOVE หรือ BELOW');
  if (!Number.isFinite(price) || price <= 0) throw new Error('ราคาเป้าหมายต้องมากกว่า 0');

  const res = db
    .prepare(
      'INSERT INTO price_alerts (symbol, condition, target_price, note, status, created_at) VALUES (?, ?, ?, ?, ?, ?)'
    )
    .run(sym, cond, price, String(note || '').slice(0, 140), 'ACTIVE', Date.now());

  const row = db.prepare('SELECT * FROM price_alerts WHERE id = ?').get(res.lastInsertRowid);
  return normalizeAlertRow(row);
}

function deleteAlert(id) {
  const info = db.prepare('DELETE FROM price_alerts WHERE id = ?').run(Number(id));
  return info.changes > 0;
}

function evaluateAlertsForQuote(symbol, currentPrice) {
  if (!Number.isFinite(currentPrice)) return [];
  const sym = String(symbol || '').trim().toUpperCase();
  const active = db
    .prepare("SELECT * FROM price_alerts WHERE symbol = ? AND status = 'ACTIVE'")
    .all(sym);

  const triggered = [];
  const now = Date.now();
  const updateStmt = db.prepare(
    "UPDATE price_alerts SET status = 'TRIGGERED', triggered_price = ?, triggered_at = ? WHERE id = ?"
  );

  for (const row of active) {
    const hit =
      (row.condition === 'ABOVE' && currentPrice >= row.target_price) ||
      (row.condition === 'BELOW' && currentPrice <= row.target_price);
    if (hit) {
      updateStmt.run(currentPrice, now, row.id);
      triggered.push(
        normalizeAlertRow({
          ...row,
          status: 'TRIGGERED',
          triggered_price: currentPrice,
          triggered_at: now,
        })
      );
    }
  }
  return triggered;
}

// ---------- Portfolio Positions ----------

function listPositions() {
  return db
    .prepare('SELECT * FROM portfolio_positions ORDER BY created_at DESC')
    .all()
    .map((r) => ({
      id: r.id,
      symbol: r.symbol,
      shares: r.shares,
      avgCost: r.avg_cost,
      targetPrice: r.target_price,
      stopLoss: r.stop_loss,
      currency: r.currency,
      note: r.note || '',
      createdAt: r.created_at,
    }));
}

function createPosition({ symbol, shares, avgCost, targetPrice = null, stopLoss = null, currency, note = '' }) {
  const sym = String(symbol || '').trim().toUpperCase();
  const qty = Number(shares);
  const cost = Number(avgCost);
  if (!sym) throw new Error('กรุณาระบุสัญลักษณ์หุ้น');
  if (!Number.isFinite(qty) || qty <= 0) throw new Error('จำนวนหุ้นต้องมากกว่า 0');
  if (!Number.isFinite(cost) || cost <= 0) throw new Error('ราคาต้นทุนต้องมากกว่า 0');

  const cur = currency || (sym.endsWith('.BK') ? 'THB' : 'USD');
  const tp = targetPrice != null && Number.isFinite(Number(targetPrice)) ? Number(targetPrice) : null;
  const sl = stopLoss != null && Number.isFinite(Number(stopLoss)) ? Number(stopLoss) : null;

  const res = db
    .prepare(`
      INSERT INTO portfolio_positions (symbol, shares, avg_cost, target_price, stop_loss, currency, note, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(sym, qty, cost, tp, sl, cur, String(note || '').slice(0, 140), Date.now());

  return listPositions().find((p) => p.id === Number(res.lastInsertRowid));
}

function deletePosition(id) {
  const info = db.prepare('DELETE FROM portfolio_positions WHERE id = ?').run(Number(id));
  return info.changes > 0;
}

// ---------- Analysis History Snapshots ----------

function recordAnalysisSnapshot(analysis) {
  if (!analysis || !analysis.symbol) return;
  const sym = analysis.symbol.toUpperCase();
  const latest = db
    .prepare('SELECT created_at FROM analysis_history WHERE symbol = ? ORDER BY created_at DESC LIMIT 1')
    .get(sym);

  // Deduplicate: save at most 1 snapshot per 30 minutes per symbol
  if (latest && Date.now() - latest.created_at < 30 * 60 * 1000) return;

  db.prepare(`
    INSERT INTO analysis_history
      (symbol, price, score, signal, entry_low, entry_high, target_price, stop_loss, rsi14, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    sym,
    analysis.price,
    analysis.score,
    analysis.signal,
    analysis.tradePlan?.entryLow ?? null,
    analysis.tradePlan?.entryHigh ?? null,
    analysis.tradePlan?.targetPrice ?? null,
    analysis.tradePlan?.stopLoss ?? null,
    analysis.technicals?.rsi14 ?? null,
    Date.now()
  );
}

function getAnalysisHistory(symbol, limit = 20) {
  const sym = String(symbol || '').trim().toUpperCase();
  return db
    .prepare('SELECT * FROM analysis_history WHERE symbol = ? ORDER BY created_at DESC LIMIT ?')
    .all(sym, Math.min(50, Math.max(1, Number(limit) || 20)))
    .map((r) => ({
      id: r.id,
      symbol: r.symbol,
      price: r.price,
      score: r.score,
      signal: r.signal,
      entryLow: r.entry_low,
      entryHigh: r.entry_high,
      targetPrice: r.target_price,
      stopLoss: r.stop_loss,
      rsi14: r.rsi14,
      createdAt: r.created_at,
    }));
}

function getDbStats() {
  return {
    dbPath: DB_PATH,
    trackedStocks: db.prepare('SELECT COUNT(*) AS c FROM tracked_stocks').get().c,
    watchlist: db.prepare('SELECT COUNT(*) AS c FROM watchlist').get().c,
    activeAlerts: db.prepare("SELECT COUNT(*) AS c FROM price_alerts WHERE status = 'ACTIVE'").get().c,
    triggeredAlerts: db.prepare("SELECT COUNT(*) AS c FROM price_alerts WHERE status = 'TRIGGERED'").get().c,
    portfolioPositions: db.prepare('SELECT COUNT(*) AS c FROM portfolio_positions').get().c,
    historySnapshots: db.prepare('SELECT COUNT(*) AS c FROM analysis_history').get().c,
  };
}

module.exports = {
  db,
  seedDefaults,
  listTrackedStocks,
  upsertTrackedStock,
  removeTrackedStock,
  getWatchlist,
  addWatchlist,
  removeWatchlist,
  listAlerts,
  createAlert,
  deleteAlert,
  evaluateAlertsForQuote,
  listPositions,
  createPosition,
  deletePosition,
  recordAnalysisSnapshot,
  getAnalysisHistory,
  getDbStats,
};
