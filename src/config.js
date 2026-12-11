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

// Curated flagship liquid universe covering both SET (Thailand) and US markets
// (Users can also search and analyze ANY SET .BK or global stock on demand)
const STOCK_UNIVERSE = [
  // Thai SET Leaders
  { symbol: 'PTT.BK', displaySymbol: 'PTT', name: 'ปตท.', nameEn: 'PTT Public Company', market: 'TH', sector: 'พลังงาน', currency: 'THB', newsQuery: 'PTT ปตท หุ้น' },
  { symbol: 'AOT.BK', displaySymbol: 'AOT', name: 'ท่าอากาศยานไทย', nameEn: 'Airports of Thailand', market: 'TH', sector: 'ขนส่งและท่องเที่ยว', currency: 'THB', newsQuery: 'AOT ท่าอากาศยานไทย หุ้น' },
  { symbol: 'DELTA.BK', displaySymbol: 'DELTA', name: 'เดลต้า อีเลคโทรนิคส์', nameEn: 'Delta Electronics (Thailand)', market: 'TH', sector: 'อิเล็กทรอนิกส์', currency: 'THB', newsQuery: 'DELTA เดลต้า หุ้น' },
  { symbol: 'ADVANC.BK', displaySymbol: 'ADVANC', name: 'แอดวานซ์ อินโฟร์ เซอร์วิส', nameEn: 'AIS (Advanced Info Service)', market: 'TH', sector: 'สื่อสาร', currency: 'THB', newsQuery: 'ADVANC AIS หุ้น' },
  { symbol: 'KBANK.BK', displaySymbol: 'KBANK', name: 'ธนาคารกสิกรไทย', nameEn: 'Kasikornbank', market: 'TH', sector: 'ธนาคาร', currency: 'THB', newsQuery: 'KBANK กสิกรไทย หุ้น' },
  { symbol: 'BDMS.BK', displaySymbol: 'BDMS', name: 'กรุงเทพดุสิตเวชการ', nameEn: 'Bangkok Dusit Medical', market: 'TH', sector: 'การแพทย์', currency: 'THB', newsQuery: 'BDMS หุ้น' },

  // US Market Leaders
  { symbol: 'NVDA', displaySymbol: 'NVDA', name: 'NVIDIA', nameEn: 'NVIDIA Corporation', market: 'US', sector: 'เซมิคอนดักเตอร์ & AI', currency: 'USD', newsQuery: 'NVDA Nvidia stock' },
  { symbol: 'AAPL', displaySymbol: 'AAPL', name: 'Apple', nameEn: 'Apple Inc.', market: 'US', sector: 'เทคโนโลยี', currency: 'USD', newsQuery: 'AAPL Apple stock' },
  { symbol: 'MSFT', displaySymbol: 'MSFT', name: 'Microsoft', nameEn: 'Microsoft Corporation', market: 'US', sector: 'ซอฟต์แวร์ & Cloud', currency: 'USD', newsQuery: 'MSFT Microsoft stock' },
  { symbol: 'GOOGL', displaySymbol: 'GOOGL', name: 'Alphabet (Google)', nameEn: 'Alphabet Inc.', market: 'US', sector: 'อินเทอร์เน็ต & AI', currency: 'USD', newsQuery: 'GOOGL Alphabet Google stock' },
  { symbol: 'AMZN', displaySymbol: 'AMZN', name: 'Amazon', nameEn: 'Amazon.com Inc.', market: 'US', sector: 'อีคอมเมิร์ซ & Cloud', currency: 'USD', newsQuery: 'AMZN Amazon stock' },
  { symbol: 'TSLA', displaySymbol: 'TSLA', name: 'Tesla', nameEn: 'Tesla Inc.', market: 'US', sector: 'ยานยนต์ไฟฟ้า & AI', currency: 'USD', newsQuery: 'TSLA Tesla stock' },
];

const MARKET_INDICES = [
  { symbol: '^SET.BK', label: 'SET Index', market: 'TH' },
  { symbol: '^GSPC', label: 'S&P 500', market: 'US' },
  { symbol: '^IXIC', label: 'NASDAQ', market: 'US' },
  { symbol: '^DJI', label: 'Dow Jones', market: 'US' },
  { symbol: 'THB=X', label: 'USD/THB', market: 'FX' },
  { symbol: 'GC=F', label: 'Gold', market: 'COMMODITY' },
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
