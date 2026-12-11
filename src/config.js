const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const ENV_PATH = path.join(__dirname, '..', '.env');

const runtimeConfig = {
  port: Number(process.env.PORT) || 3000,
  finnhubApiKey: (process.env.FINNHUB_API_KEY || '').trim(),
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  openaiApiKey: (process.env.OPENAI_API_KEY || '').trim(),
  streamIntervalMs: 8000,
};

function updateApiKeys({ finnhubApiKey, geminiApiKey, openaiApiKey, streamIntervalMs } = {}) {
  if (typeof finnhubApiKey === 'string') runtimeConfig.finnhubApiKey = finnhubApiKey.trim();
  if (typeof geminiApiKey === 'string') runtimeConfig.geminiApiKey = geminiApiKey.trim();
  if (typeof openaiApiKey === 'string') runtimeConfig.openaiApiKey = openaiApiKey.trim();
  if (Number.isFinite(Number(streamIntervalMs))) {
    runtimeConfig.streamIntervalMs = Math.max(3000, Math.min(60000, Number(streamIntervalMs)));
  }

  // Persist locally to .env for convenience across restarts
  const lines = [
    `PORT=${runtimeConfig.port}`,
    `FINNHUB_API_KEY=${runtimeConfig.finnhubApiKey}`,
    `GEMINI_API_KEY=${runtimeConfig.geminiApiKey}`,
    `OPENAI_API_KEY=${runtimeConfig.openaiApiKey}`,
  ];
  try {
    fs.writeFileSync(ENV_PATH, `${lines.join('\n')}\n`, 'utf8');
  } catch {
    // Non-fatal if filesystem is read-only
  }
}

function getPublicConfig() {
  const mask = (key) => {
    if (!key) return '';
    if (key.length <= 8) return '••••••••';
    return `${key.slice(0, 4)}••••${key.slice(-4)}`;
  };
  return {
    streamIntervalMs: runtimeConfig.streamIntervalMs,
    providers: {
      yahooFinance: { enabled: true, free: true, label: 'Yahoo Finance (ราคา กราฟ ข่าว ฟรี)' },
      googleNewsRss: { enabled: true, free: true, label: 'Google News RSS (ข่าวไทย-ต่างประเทศ ฟรี)' },
      finnhub: {
        configured: Boolean(runtimeConfig.finnhubApiKey),
        masked: mask(runtimeConfig.finnhubApiKey),
        label: 'Finnhub Real-Time API (เสริมสำหรับหุ้นสหรัฐ)',
      },
      gemini: {
        configured: Boolean(runtimeConfig.geminiApiKey),
        masked: mask(runtimeConfig.geminiApiKey),
        label: 'Google Gemini API (วิเคราะห์เจาะลึกด้วย AI)',
      },
      openai: {
        configured: Boolean(runtimeConfig.openaiApiKey),
        masked: mask(runtimeConfig.openaiApiKey),
        label: 'OpenAI API (วิเคราะห์เจาะลึกด้วย AI)',
      },
    },
  };
}

// Focused universe covering Magnificent 7, SET 50, S&P 500, and NASDAQ 100
const STOCK_UNIVERSE = [
  // Magnificent 7 (7 นางฟ้า) — also members of S&P 500 & NASDAQ 100
  { symbol: 'NVDA', displaySymbol: 'NVDA', name: 'NVIDIA', nameEn: 'NVIDIA Corporation', market: 'US', sector: '7 นางฟ้า · AI & ชิป', currency: 'USD', newsQuery: 'NVDA Nvidia stock', groups: ['MAG7', 'SP500', 'NDX100'] },
  { symbol: 'AAPL', displaySymbol: 'AAPL', name: 'Apple', nameEn: 'Apple Inc.', market: 'US', sector: '7 นางฟ้า · เทคโนโลยี', currency: 'USD', newsQuery: 'AAPL Apple stock', groups: ['MAG7', 'SP500', 'NDX100'] },
  { symbol: 'MSFT', displaySymbol: 'MSFT', name: 'Microsoft', nameEn: 'Microsoft Corporation', market: 'US', sector: '7 นางฟ้า · Cloud & AI', currency: 'USD', newsQuery: 'MSFT Microsoft stock', groups: ['MAG7', 'SP500', 'NDX100'] },
  { symbol: 'GOOGL', displaySymbol: 'GOOGL', name: 'Alphabet (Google)', nameEn: 'Alphabet Inc.', market: 'US', sector: '7 นางฟ้า · อินเทอร์เน็ต & AI', currency: 'USD', newsQuery: 'GOOGL Google Alphabet stock', groups: ['MAG7', 'SP500', 'NDX100'] },
  { symbol: 'AMZN', displaySymbol: 'AMZN', name: 'Amazon', nameEn: 'Amazon.com Inc.', market: 'US', sector: '7 นางฟ้า · Cloud & อีคอมเมิร์ซ', currency: 'USD', newsQuery: 'AMZN Amazon stock', groups: ['MAG7', 'SP500', 'NDX100'] },
  { symbol: 'META', displaySymbol: 'META', name: 'Meta Platforms', nameEn: 'Meta Platforms Inc.', market: 'US', sector: '7 นางฟ้า · โซเชียล & AI', currency: 'USD', newsQuery: 'META Facebook stock', groups: ['MAG7', 'SP500', 'NDX100'] },
  { symbol: 'TSLA', displaySymbol: 'TSLA', name: 'Tesla', nameEn: 'Tesla Inc.', market: 'US', sector: '7 นางฟ้า · EV & AI', currency: 'USD', newsQuery: 'TSLA Tesla stock', groups: ['MAG7', 'SP500', 'NDX100'] },

  // Benchmark Index ETFs & Leaders for S&P 500 & NASDAQ 100
  { symbol: 'SPY', displaySymbol: 'SPY', name: 'S&P 500 ETF', nameEn: 'SPDR S&P 500 ETF Trust', market: 'US', sector: 'ดัชนี S&P 500', currency: 'USD', newsQuery: 'S&P 500 SPY stock market', groups: ['SP500'] },
  { symbol: 'QQQ', displaySymbol: 'QQQ', name: 'NASDAQ 100 ETF', nameEn: 'Invesco QQQ Trust (NASDAQ 100)', market: 'US', sector: 'ดัชนี NASDAQ 100', currency: 'USD', newsQuery: 'Nasdaq 100 QQQ tech stocks', groups: ['NDX100'] },
  { symbol: 'AVGO', displaySymbol: 'AVGO', name: 'Broadcom', nameEn: 'Broadcom Inc.', market: 'US', sector: 'NASDAQ 100 · เซมิคอนดักเตอร์', currency: 'USD', newsQuery: 'AVGO Broadcom stock', groups: ['NDX100', 'SP500'] },
  { symbol: 'AMD', displaySymbol: 'AMD', name: 'AMD', nameEn: 'Advanced Micro Devices', market: 'US', sector: 'NASDAQ 100 · ชิป & AI', currency: 'USD', newsQuery: 'AMD stock', groups: ['NDX100'] },
  { symbol: 'LLY', displaySymbol: 'LLY', name: 'Eli Lilly', nameEn: 'Eli Lilly and Company', market: 'US', sector: 'S&P 500 · สุขภาพและยา', currency: 'USD', newsQuery: 'Eli Lilly LLY stock', groups: ['SP500'] },

  // SET 50 (ดัชนี SET 50 + หุ้นตัวนำ SET 50)
  { symbol: '^SET50.BK', displaySymbol: 'SET50', name: 'ดัชนี SET 50', nameEn: 'SET 50 Index Thailand', market: 'TH', sector: 'ดัชนีหุ้นไทย SET 50', currency: 'THB', newsQuery: 'SET50 หุ้นไทย ตลาดหุ้นไทย', groups: ['SET50'] },
  { symbol: 'BDMS.BK', displaySymbol: 'BDMS', name: 'กรุงเทพดุสิตเวชการ', nameEn: 'Bangkok Dusit Medical', market: 'TH', sector: 'SET 50 · การแพทย์', currency: 'THB', newsQuery: 'BDMS หุ้น SET50', groups: ['SET50'] },
  { symbol: 'KBANK.BK', displaySymbol: 'KBANK', name: 'ธนาคารกสิกรไทย', nameEn: 'Kasikornbank', market: 'TH', sector: 'SET 50 · ธนาคาร', currency: 'THB', newsQuery: 'KBANK กสิกรไทย หุ้น', groups: ['SET50'] },
  { symbol: 'PTT.BK', displaySymbol: 'PTT', name: 'ปตท.', nameEn: 'PTT Public Company', market: 'TH', sector: 'SET 50 · พลังงาน', currency: 'THB', newsQuery: 'PTT ปตท หุ้น', groups: ['SET50'] },
  { symbol: 'AOT.BK', displaySymbol: 'AOT', name: 'ท่าอากาศยานไทย', nameEn: 'Airports of Thailand', market: 'TH', sector: 'SET 50 · ท่องเที่ยว', currency: 'THB', newsQuery: 'AOT ท่าอากาศยานไทย หุ้น', groups: ['SET50'] },
  { symbol: 'DELTA.BK', displaySymbol: 'DELTA', name: 'เดลต้า อีเลคโทรนิคส์', nameEn: 'Delta Electronics (Thailand)', market: 'TH', sector: 'SET 50 · อิเล็กทรอนิกส์', currency: 'THB', newsQuery: 'DELTA เดลต้า หุ้น', groups: ['SET50'] },
  { symbol: 'ADVANC.BK', displaySymbol: 'ADVANC', name: 'แอดวานซ์ อินโฟร์ เซอร์วิส', nameEn: 'AIS (Advanced Info Service)', market: 'TH', sector: 'SET 50 · สื่อสาร', currency: 'THB', newsQuery: 'ADVANC AIS หุ้น', groups: ['SET50'] },
];

const MARKET_INDICES = [
  { symbol: '^SET50.BK', label: 'SET 50', market: 'TH', clickable: true },
  { symbol: '^GSPC', label: 'S&P 500', market: 'US', clickable: true, chartSymbol: 'SPY' },
  { symbol: '^NDX', label: 'NASDAQ 100', market: 'US', clickable: true, chartSymbol: 'QQQ' },
  { symbol: '^SET.BK', label: 'SET Index', market: 'TH', clickable: false },
  { symbol: 'THB=X', label: 'USD/THB', market: 'FX', clickable: false },
  { symbol: 'GC=F', label: 'Gold', market: 'COMMODITY', clickable: false },
];

// Simple in-memory TTL cache
class MemoryCache {
  constructor() {
    this.store = new Map();
  }

  get(key) {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    return entry.value;
  }

  set(key, value, ttlMs) {
    this.store.set(key, { value, expiresAt: Date.now() + ttlMs });
    return value;
  }

  clear() {
    this.store.clear();
  }
}

const cache = new MemoryCache();

const db = require('./db/database');
db.seedDefaults(STOCK_UNIVERSE);

function findStockMeta(symbol) {
  const upper = String(symbol || '').trim().toUpperCase();
  const dbList = db.listTrackedStocks('ALL');
  return (
    dbList.find((s) => s.symbol === upper || s.displaySymbol === upper) ||
    STOCK_UNIVERSE.find((s) => s.symbol === upper || s.displaySymbol === upper) || {
      symbol: upper,
      displaySymbol: upper.replace(/\.BK$/i, ''),
      name: upper.replace(/\.BK$/i, ''),
      nameEn: upper,
      market: upper.endsWith('.BK') ? 'TH' : 'US',
      sector: upper.endsWith('.BK') ? 'ตลาดหลักทรัพย์ไทย (SET)' : 'ตลาดหุ้นต่างประเทศ',
      currency: upper.endsWith('.BK') ? 'THB' : 'USD',
      newsQuery: `${upper.replace(/\.BK$/i, '')} stock`,
    }
  );
}

module.exports = {
  runtimeConfig,
  updateApiKeys,
  getPublicConfig,
  STOCK_UNIVERSE,
  MARKET_INDICES,
  cache,
  findStockMeta,
};
