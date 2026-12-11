const { runtimeConfig, cache, findStockMeta } = require('../config');

const FETCH_HEADERS = {
  'User-Agent': 'Mozilla/5.0',
  Accept: 'application/xml, application/rss+xml, application/json, text/xml, */*',
};

// Curated bilingual (Thai + English) financial sentiment lexicons
const POSITIVE_TERMS = [
  // Thai bullish keywords
  'กำไรพุ่ง', 'กำไรโต', 'กำไรนิวไฮ', 'เติบโต', 'แข็งแกร่ง', 'ฟื้นตัว', 'พุ่งขึ้น', 'พุ่งแรง',
  'ปรับเป้าขึ้น', 'แนะนำซื้อ', 'น่าซื้อ', 'หุ้นเด่น', 'ปันผลสูง', 'ปันผลเด่น', 'นิวไฮ', 'บวกแรง',
  'ทะลุแนวต้าน', 'โดดเด่น', 'สดใส', 'หนุน', 'ขยายตัว', 'ดีเกินคาด', 'รายได้โต', 'ออเดอร์พุ่ง',
  'เซ็นสัญญา', 'ร่วมทุน', 'รับอานิสงส์', 'แกร่งกว่าตลาด', 'เก็งกำไร', 'ทะยาน',
  // English bullish keywords
  'surge', 'surges', 'soar', 'soars', 'rally', 'rallies', 'rebound', 'rebounds', 'jump', 'jumps',
  'beat', 'beats', 'outperform', 'upgrade', 'upgraded', 'buy rating', 'strong buy', 'record high',
  'breakout', 'bullish', 'growth', 'profit jumps', 'revenue rises', 'raises guidance', 'boom',
  'ai demand', 'deal', 'partnership', 'expands', 'gain', 'gains', 'tops estimates', 'optimism',
  'momentum', 'buyback', 'dividend hike', 'accelerates',
];

const NEGATIVE_TERMS = [
  // Thai bearish keywords
  'ขาดทุน', 'ร่วง', 'ร่วงหนัก', 'ดิ่ง', 'เทขาย', 'ลดเป้า', 'ปรับลด', 'ชะลอตัว', 'กังวล',
  'ความเสี่ยง', 'อ่อนตัว', 'หลุดแนวรับ', 'ต่ำกว่าคาด', 'กดดัน', 'ติดลบ', 'ถดถอย', 'ฟ้องร้อง',
  'หนี้เสีย', 'ผิดนัด', 'หดตัว', 'ซบเซา', 'เตือน', 'ขายทำกำไร', 'ร่วงแรง',
  // English bearish keywords
  'drop', 'drops', 'fall', 'falls', 'plunge', 'plunges', 'slide', 'slides', 'slump', 'tumble',
  'miss', 'misses', 'downgrade', 'downgraded', 'sell rating', 'bearish', 'weak outlook', 'cuts guidance',
  'warning', 'lawsuit', 'probe', 'investigation', 'decline', 'loss', 'losses', 'layoff', 'layoffs',
  'recall', 'tariff', 'headwind', 'sell-off', 'selloff', 'risk', 'sluggish', 'underperform', 'crash',
];

function decodeHtml(str = '') {
  return String(str)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function analyzeHeadlineSentiment(title, summary = '') {
  const text = `${title} ${summary}`.toLowerCase();
  const matchedPositive = [];
  const matchedNegative = [];

  for (const term of POSITIVE_TERMS) {
    if (text.includes(term.toLowerCase())) matchedPositive.push(term);
  }
  for (const term of NEGATIVE_TERMS) {
    if (text.includes(term.toLowerCase())) matchedNegative.push(term);
  }

  const raw = matchedPositive.length - matchedNegative.length;
  const total = matchedPositive.length + matchedNegative.length;
  const score = total === 0 ? 0 : Math.max(-1, Math.min(1, raw / Math.max(2, total)));

  let sentiment = 'neutral';
  let sentimentLabelTh = 'ข่าวกลาง';
  if (score >= 0.25) {
    sentiment = 'positive';
    sentimentLabelTh = 'ข่าวบวก';
  } else if (score <= -0.25) {
    sentiment = 'negative';
    sentimentLabelTh = 'ข่าวลบ';
  }

  return {
    sentiment,
    sentimentLabelTh,
    sentimentScore: Number(score.toFixed(2)),
    keywords: [...matchedPositive.slice(0, 3), ...matchedNegative.slice(0, 3)],
  };
}

function parseRssXml(xmlText, market = 'TH', relatedSymbol = null) {
  const items = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let match;

  while ((match = itemRegex.exec(xmlText)) !== null) {
    const block = match[1];
    const extractTag = (tag) => {
      const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i'));
      return m ? decodeHtml(m[1]) : '';
    };

    const rawTitle = extractTag('title');
    const link = extractTag('link');
    const pubDateStr = extractTag('pubDate');
    const source = extractTag('source') || 'Google News';
    const description = extractTag('description');

    if (!rawTitle || !link) continue;

    // Google News appends " - Publisher" to titles; strip duplicate suffix cleanly
    const cleanTitle = source && rawTitle.endsWith(` - ${source}`)
      ? rawTitle.slice(0, -(` - ${source}`).length).trim()
      : rawTitle;

    const publishedAt = pubDateStr ? new Date(pubDateStr).getTime() : Date.now();
    const sentimentInfo = analyzeHeadlineSentiment(cleanTitle, description);

    items.push({
      id: `rss-${Buffer.from(link).toString('base64').slice(0, 16)}`,
      title: cleanTitle,
      url: link,
      source,
      publishedAt: Number.isFinite(publishedAt) ? publishedAt : Date.now(),
      market,
      relatedSymbols: relatedSymbol ? [relatedSymbol] : [],
      provider: 'google-news',
      ...sentimentInfo,
    });
  }
  return items;
}

async function fetchGoogleNewsRss(query, { lang = 'th', market = 'TH', symbol = null, limit = 10 } = {}) {
  const locale = lang === 'th' ? 'hl=th&gl=TH&ceid=TH:th' : 'hl=en-US&gl=US&ceid=US:en';
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&${locale}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(url, { headers: FETCH_HEADERS, signal: controller.signal });
    if (!res.ok) return [];
    const xml = await res.text();
    return parseRssXml(xml, market, symbol).slice(0, limit);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchYahooNews(query, { market = 'US', symbol = null, limit = 8 } = {}) {
  const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=0&newsCount=${limit}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const res = await fetch(url, { headers: FETCH_HEADERS, signal: controller.signal });
    if (!res.ok) return [];
    const data = await res.json();
    return (data?.news || []).map((item) => {
      const title = decodeHtml(item.title || '');
      const sentimentInfo = analyzeHeadlineSentiment(title);
      const related = Array.isArray(item.relatedTickers) && item.relatedTickers.length
        ? item.relatedTickers.slice(0, 4)
        : symbol
          ? [symbol]
          : [];
      return {
        id: item.uuid || `yh-${Math.random().toString(36).slice(2, 10)}`,
        title,
        url: item.link,
        source: item.publisher || 'Yahoo Finance',
        publishedAt: item.providerPublishTime ? item.providerPublishTime * 1000 : Date.now(),
        market,
        relatedSymbols: related,
        provider: 'yahoo-news',
        ...sentimentInfo,
      };
    });
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

async function fetchFinnhubNews(symbol) {
  if (!runtimeConfig.finnhubApiKey || !symbol || symbol.endsWith('.BK')) return [];
  const to = new Date().toISOString().slice(0, 10);
  const from = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10);
  const url = `https://finnhub.io/api/v1/company-news?symbol=${encodeURIComponent(symbol)}&from=${from}&to=${to}&token=${encodeURIComponent(runtimeConfig.finnhubApiKey)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) return [];
    const list = await res.json();
    if (!Array.isArray(list)) return [];
    return list.slice(0, 8).map((item) => {
      const title = decodeHtml(item.headline || '');
      const sentimentInfo = analyzeHeadlineSentiment(title, item.summary || '');
      return {
        id: `fh-${item.id}`,
        title,
        url: item.url,
        source: item.source || 'Finnhub',
        publishedAt: item.datetime ? item.datetime * 1000 : Date.now(),
        market: 'US',
        relatedSymbols: [symbol],
        provider: 'finnhub',
        ...sentimentInfo,
      };
    });
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function dedupeAndSort(articles, limit = 25) {
  const seen = new Set();
  const unique = [];
  for (const article of articles) {
    if (!article || !article.title) continue;
    const key = article.title.toLowerCase().replace(/[^a-z0-9ก-๙]/g, '').slice(0, 48);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(article);
  }
  unique.sort((a, b) => b.publishedAt - a.publishedAt);
  return unique.slice(0, limit);
}

async function fetchSymbolNews(symbol, limit = 14) {
  const meta = findStockMeta(symbol);
  const cacheKey = `news:sym:${meta.symbol}:${limit}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const tasks = [];
  if (meta.market === 'TH') {
    tasks.push(fetchGoogleNewsRss(meta.newsQuery || `${meta.displaySymbol} หุ้น SET`, { lang: 'th', market: 'TH', symbol: meta.symbol, limit }));
    tasks.push(fetchYahooNews(meta.symbol, { market: 'TH', symbol: meta.symbol, limit: 6 }));
  } else {
    tasks.push(fetchYahooNews(meta.symbol, { market: 'US', symbol: meta.symbol, limit: 10 }));
    tasks.push(fetchGoogleNewsRss(`${meta.displaySymbol} stock`, { lang: 'en', market: 'US', symbol: meta.symbol, limit: 8 }));
    tasks.push(fetchGoogleNewsRss(`${meta.displaySymbol} หุ้น`, { lang: 'th', market: 'US', symbol: meta.symbol, limit: 5 }));
    if (runtimeConfig.finnhubApiKey) {
      tasks.push(fetchFinnhubNews(meta.symbol));
    }
  }

  const results = await Promise.allSettled(tasks);
  const combined = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  const finalNews = dedupeAndSort(combined, limit);
  return cache.set(cacheKey, finalNews, 180000);
}

async function fetchMarketNews({ market = 'ALL', symbol = '', limit = 24 } = {}) {
  if (symbol) {
    return fetchSymbolNews(symbol, limit);
  }

  const normalized = String(market || 'ALL').toUpperCase();
  const cacheKey = `news:market:${normalized}:${limit}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  const tasks = [];
  if (normalized === 'MAG7') {
    tasks.push(fetchYahooNews('NVDA AAPL MSFT GOOGL AMZN META TSLA Magnificent 7', { market: 'US', limit: 12 }));
    tasks.push(fetchGoogleNewsRss('หุ้น 7 นางฟ้า OR NVDA OR AAPL OR TSLA OR MSFT', { lang: 'th', market: 'US', limit: 10 }));
    tasks.push(fetchGoogleNewsRss('Nvidia OR Apple OR Microsoft OR Meta OR Tesla stock', { lang: 'en', market: 'US', limit: 10 }));
  } else if (normalized === 'SET50' || normalized === 'TH') {
    tasks.push(fetchGoogleNewsRss('SET50 หุ้นไทย ตลาดหุ้นไทย หุ้นเด่น', { lang: 'th', market: 'TH', limit: 14 }));
    tasks.push(fetchGoogleNewsRss('หุ้น BDMS OR KBANK OR PTT OR AOT OR DELTA OR ADVANC', { lang: 'th', market: 'TH', limit: 12 }));
  } else if (normalized === 'SP500') {
    tasks.push(fetchYahooNews('S&P 500 SPY Wall Street stock market', { market: 'US', limit: 12 }));
    tasks.push(fetchGoogleNewsRss('S&P 500 หุ้นสหรัฐ Wall Street', { lang: 'th', market: 'US', limit: 10 }));
  } else if (normalized === 'NDX100') {
    tasks.push(fetchYahooNews('Nasdaq 100 QQQ AI semiconductor AVGO AMD NVDA', { market: 'US', limit: 12 }));
    tasks.push(fetchGoogleNewsRss('Nasdaq 100 หุ้นเทคสหรัฐ AI', { lang: 'th', market: 'US', limit: 10 }));
  } else {
    // ALL or US
    if (normalized === 'ALL') {
      tasks.push(fetchGoogleNewsRss('SET50 ตลาดหุ้นไทย หุ้นเด่น', { lang: 'th', market: 'TH', limit: 10 }));
    }
    tasks.push(fetchYahooNews('Magnificent 7 S&P 500 Nasdaq 100 NVDA AAPL', { market: 'US', limit: 12 }));
    tasks.push(fetchGoogleNewsRss('หุ้น 7 นางฟ้า OR S&P 500 OR Nasdaq', { lang: 'th', market: 'US', limit: 10 }));
  }

  const results = await Promise.allSettled(tasks);
  const combined = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
  const finalNews = dedupeAndSort(combined, limit);
  return cache.set(cacheKey, finalNews, 180000);
}

module.exports = {
  analyzeHeadlineSentiment,
  fetchSymbolNews,
  fetchMarketNews,
};
