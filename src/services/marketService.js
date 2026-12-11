const { runtimeConfig, MARKET_INDICES, cache, findStockMeta } = require('../config');

const YAHOO_HOSTS = ['https://query1.finance.yahoo.com', 'https://query2.finance.yahoo.com'];
const FETCH_HEADERS = {
  'User-Agent': 'Mozilla/5.0',
  Accept: 'application/json',
};

const RANGE_DEFAULTS = {
  '1d': '5m',
  '5d': '15m',
  '1mo': '1d',
  '3mo': '1d',
  '6mo': '1d',
  '1y': '1d',
  '2y': '1d',
  '3y': '1d',
  '5y': '1d',
  '10y': '1d',
  '20y': '1d',
};

const inFlight = new Map();
let activeRequests = 0;
const MAX_CONCURRENT = 3;
const waitQueue = [];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function acquireSlot() {
  if (activeRequests < MAX_CONCURRENT) {
    activeRequests += 1;
    return;
  }
  await new Promise((resolve) => waitQueue.push(resolve));
  activeRequests += 1;
}

function releaseSlot() {
  activeRequests = Math.max(0, activeRequests - 1);
  if (waitQueue.length > 0) {
    const next = waitQueue.shift();
    setTimeout(next, 60);
  }
}

async function fetchJsonWithFallback(pathAndQuery, timeoutMs = 8000) {
  if (inFlight.has(pathAndQuery)) {
    return inFlight.get(pathAndQuery);
  }

  const job = (async () => {
    await acquireSlot();
    try {
      let lastErr;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        const host = YAHOO_HOSTS[attempt % YAHOO_HOSTS.length];
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          const res = await fetch(`${host}${pathAndQuery}`, {
            headers: FETCH_HEADERS,
            signal: controller.signal,
          });
          if (res.status === 429) {
            lastErr = new Error('Yahoo HTTP 429');
            await sleep(450 * (attempt + 1));
            continue;
          }
          if (!res.ok) {
            throw new Error(`Yahoo HTTP ${res.status}`);
          }
          return await res.json();
        } catch (err) {
          lastErr = err;
          await sleep(250 * (attempt + 1));
        } finally {
          clearTimeout(timer);
        }
      }
      throw lastErr || new Error('Failed to fetch from Yahoo Finance');
    } finally {
      releaseSlot();
      inFlight.delete(pathAndQuery);
    }
  })();

  inFlight.set(pathAndQuery, job);
  return job;
}

async function fetchFinnhubQuote(symbol) {
  if (!runtimeConfig.finnhubApiKey || symbol.endsWith('.BK') || symbol.startsWith('^')) {
    return null;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const url = `https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(symbol)}&token=${encodeURIComponent(runtimeConfig.finnhubApiKey)}`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || !data.c || data.c <= 0) return null;
    return {
      price: data.c,
      change: data.d,
      changePercent: data.dp,
      dayHigh: data.h,
      dayLow: data.l,
      prevClose: data.pc,
      timestamp: data.t ? data.t * 1000 : Date.now(),
      provider: 'finnhub',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function normalizeCandles(result) {
  const timestamps = result.timestamp || [];
  const quote = result.indicators?.quote?.[0] || {};
  const opens = quote.open || [];
  const highs = quote.high || [];
  const lows = quote.low || [];
  const closes = quote.close || [];
  const volumes = quote.volume || [];

  const candles = [];
  let prevTime = -1;

  for (let i = 0; i < timestamps.length; i += 1) {
    const time = timestamps[i];
    const open = opens[i];
    const high = highs[i];
    const low = lows[i];
    const close = closes[i];
    const volume = volumes[i] || 0;

    if (
      time == null ||
      time <= prevTime ||
      open == null ||
      high == null ||
      low == null ||
      close == null ||
      !Number.isFinite(close)
    ) {
      continue;
    }

    prevTime = time;
    candles.push({
      time,
      open: Number(open.toFixed(4)),
      high: Number(high.toFixed(4)),
      low: Number(low.toFixed(4)),
      close: Number(close.toFixed(4)),
      volume: Math.round(volume),
    });
  }
  return candles;
}

async function fetchChartData(symbol, range = '3mo', interval) {
  const cleanSymbol = String(symbol || '').trim().toUpperCase();
  const safeRange = RANGE_DEFAULTS[range] ? range : '3mo';
  const safeInterval = interval || RANGE_DEFAULTS[safeRange];

  const cacheTtl = safeRange === '1d' ? 10000 : 45000;
  const cacheKey = `chart:${cleanSymbol}:${safeRange}:${safeInterval}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const data = await fetchJsonWithFallback(
    `/v8/finance/chart/${encodeURIComponent(cleanSymbol)}?range=${safeRange}&interval=${safeInterval}&includePrePost=false`
  );

  const result = data?.chart?.result?.[0];
  if (!result) {
    throw new Error(`ไม่พบข้อมูลหุ้น ${cleanSymbol}`);
  }

  const meta = result.meta || {};
  const candles = normalizeCandles(result);
  const lastCandle = candles[candles.length - 1];
  const stockInfo = findStockMeta(cleanSymbol);

  let price = Number.isFinite(meta.regularMarketPrice)
    ? meta.regularMarketPrice
    : lastCandle?.close ?? 0;

  // Yahoo's chartPreviousClose is the close before the requested chart range (e.g. 6mo ago).
  // For daily change %, always prefer yesterday's close (regularMarketPreviousClose or prior daily bar).
  let prevClose;
  if (safeRange === '1d') {
    prevClose = Number.isFinite(meta.chartPreviousClose)
      ? meta.chartPreviousClose
      : Number.isFinite(meta.previousClose)
        ? meta.previousClose
        : price;
  } else {
    const priorDailyClose =
      safeInterval === '1d' && candles.length >= 2 ? candles[candles.length - 2].close : null;
    prevClose = Number.isFinite(meta.regularMarketPreviousClose)
      ? meta.regularMarketPreviousClose
      : Number.isFinite(meta.previousClose)
        ? meta.previousClose
        : priorDailyClose ?? meta.chartPreviousClose ?? price;
  }

  let dayHigh = Number.isFinite(meta.regularMarketDayHigh) ? meta.regularMarketDayHigh : lastCandle?.high ?? price;
  let dayLow = Number.isFinite(meta.regularMarketDayLow) ? meta.regularMarketDayLow : lastCandle?.low ?? price;
  let provider = 'yahoo';

  // Enhance with Finnhub real-time tick when configured
  if (safeRange === '1d' && runtimeConfig.finnhubApiKey) {
    const fh = await fetchFinnhubQuote(cleanSymbol);
    if (fh) {
      price = fh.price;
      prevClose = fh.prevClose || prevClose;
      dayHigh = fh.dayHigh || dayHigh;
      dayLow = fh.dayLow || dayLow;
      provider = 'finnhub+yahoo';
    }
  }

  const change = price - prevClose;
  const changePercent = prevClose > 0 ? (change / prevClose) * 100 : 0;

  const payload = {
    symbol: meta.symbol || cleanSymbol,
    displaySymbol: stockInfo.displaySymbol,
    name: stockInfo.name !== cleanSymbol ? stockInfo.name : meta.shortName || meta.longName || cleanSymbol,
    nameEn: meta.longName || meta.shortName || stockInfo.nameEn,
    market: stockInfo.market,
    sector: stockInfo.sector,
    currency: meta.currency || stockInfo.currency,
    exchange: meta.fullExchangeName || meta.exchangeName || (cleanSymbol.endsWith('.BK') ? 'SET' : 'NASDAQ'),
    timezone: meta.exchangeTimezoneName || 'UTC',
    price: Number(price.toFixed(2)),
    prevClose: Number(prevClose.toFixed(2)),
    change: Number(change.toFixed(2)),
    changePercent: Number(changePercent.toFixed(2)),
    dayHigh: Number(dayHigh.toFixed(2)),
    dayLow: Number(dayLow.toFixed(2)),
    fiftyTwoWeekHigh: Number((meta.fiftyTwoWeekHigh || dayHigh || price).toFixed(2)),
    fiftyTwoWeekLow: Number((meta.fiftyTwoWeekLow || dayLow || price).toFixed(2)),
    volume: meta.regularMarketVolume || lastCandle?.volume || 0,
    marketTime: meta.regularMarketTime ? meta.regularMarketTime * 1000 : Date.now(),
    range: safeRange,
    interval: safeInterval,
    provider,
    candles,
  };

  return cache.set(cacheKey, payload, cacheTtl);
}

async function fetchQuote(symbol) {
  const cleanSymbol = String(symbol || '').trim().toUpperCase();
  const cacheKey = `quote:${cleanSymbol}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const chart = await fetchChartData(cleanSymbol, '1d', '5m');
  const { candles, ...quote } = chart;
  quote.lastCandle = candles[candles.length - 1] || null;
  quote.updatedAt = Date.now();
  return cache.set(cacheKey, quote, 8000);
}

async function fetchMarketOverview() {
  const cacheKey = 'market:overview';
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const settled = await Promise.allSettled(
    MARKET_INDICES.map(async (item) => {
      const data = await fetchChartData(item.symbol, '1d', '15m');
      return {
        symbol: item.symbol,
        chartSymbol: item.chartSymbol || item.symbol,
        clickable: Boolean(item.clickable),
        label: item.label,
        market: item.market,
        price: data.price,
        change: data.change,
        changePercent: data.changePercent,
        currency: data.currency,
        updatedAt: data.marketTime,
      };
    })
  );

  const items = settled
    .filter((r) => r.status === 'fulfilled')
    .map((r) => r.value);

  if (items.length > 0) {
    cache.set(cacheKey, items, 30000);
  }
  return items;
}

async function searchSymbols(query) {
  const q = String(query || '').trim();
  if (!q) return [];

  const cacheKey = `search:${q.toLowerCase()}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const data = await fetchJsonWithFallback(
    `/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=10&newsCount=0`
  );

  const quotes = (data?.quotes || [])
    .filter((item) => item.symbol && ['EQUITY', 'ETF', 'INDEX'].includes(item.quoteType))
    .slice(0, 10)
    .map((item) => {
      const known = findStockMeta(item.symbol);
      return {
        symbol: item.symbol,
        displaySymbol: item.symbol.replace(/\.BK$/i, ''),
        name: known.name !== item.symbol ? known.name : item.shortname || item.longname || item.symbol,
        nameEn: item.longname || item.shortname || item.symbol,
        exchange: item.exchDisp || item.exchange || '',
        market: item.symbol.endsWith('.BK') ? 'TH' : 'US',
        type: item.quoteType,
      };
    });

  return cache.set(cacheKey, quotes, 60000);
}

module.exports = {
  fetchChartData,
  fetchQuote,
  fetchMarketOverview,
  searchSymbols,
};
