/* StockPulse Minimalist Frontend Controller (SQLite CRUD + SSE Real-Time Quotes & Alerts + TradingView Charts) */

const state = {
  market: 'MAG7',
  activeSymbol: null,
  activeRange: '3mo',
  recommendations: [],
  trackedSymbols: new Set(),
  marketNews: [],
  activeAnalysis: null,
  watchlist: [],
  portfolio: [],
  portfolioSummary: null,
  alerts: [],
  eventSource: null,
  lastPrices: {},
  endpoints: [],
  lastTestedEndpoint: '/api/recommendations?market=MAG7',
  backtestYears: 5,
};

let chartCtrl = null;

// ---------- Helpers ----------

function formatPrice(value, currency = 'USD') {
  if (!Number.isFinite(Number(value))) return '—';
  const sym = currency === 'THB' ? '฿' : '$';
  return `${sym}${Number(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatNumber(value) {
  if (!Number.isFinite(Number(value))) return '—';
  const n = Number(value);
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
  return n.toLocaleString('en-US');
}

function formatSignedPercent(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0.00%';
  return `${n >= 0 ? '+' : ''}${n.toFixed(2)}%`;
}

function formatTimeAgo(timestamp) {
  if (!timestamp) return '';
  const diffMin = Math.max(0, Math.floor((Date.now() - timestamp) / 60000));
  if (diffMin < 1) return 'เมื่อสักครู่';
  if (diffMin < 60) return `${diffMin} น.`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} ชม.`;
  return `${Math.floor(diffHr / 24)} วัน`;
}

function formatClock(timestamp) {
  return new Date(timestamp || Date.now()).toLocaleTimeString('th-TH', {
    hour: '2-digit',
    minute: '2-digit',
  });
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(message, type = 'info') {
  const stack = document.getElementById('toast-stack');
  const el = document.createElement('div');
  el.className = `toast ${type === 'alert' ? 'toast-alert' : type === 'error' ? 'toast-error' : ''}`;
  el.textContent = message;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 4200);
}

async function apiRequest(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const json = await res.json();
  if (!res.ok || !json.ok) {
    throw new Error(json.error || `HTTP ${res.status}`);
  }
  return json;
}

const apiGet = (url) => apiRequest(url);

// ---------- Market Indices Strip ----------

async function loadMarketOverview() {
  try {
    const res = await apiGet('/api/market-overview');
    const list = res.data || [];
    const container = document.getElementById('market-tape-list');
    if (!list.length) return;

    container.innerHTML = list
      .map((item) => {
        const cls = item.changePercent >= 0 ? 'positive' : 'negative';
        const inner = `
          <span class="tape-label">${escapeHtml(item.label)}</span>
          <span class="num">${Number(item.price).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
          <span class="num ${cls}">${formatSignedPercent(item.changePercent)}</span>
        `;
        if (item.clickable) {
          return `<button type="button" class="tape-item tape-clickable" data-idx-sym="${escapeHtml(item.chartSymbol || item.symbol)}" title="คลิกเพื่อดูกราฟและจุด Buy/Sell">${inner}</button>`;
        }
        return `<div class="tape-item">${inner}</div>`;
      })
      .join('');

    container.querySelectorAll('[data-idx-sym]').forEach((btn) => {
      btn.addEventListener('click', () => selectStock(btn.dataset.idxSym));
    });
  } catch {
    // Keep existing strip
  }
}

// ---------- Scanner & Recommendations ----------

async function loadTrackedSymbols() {
  try {
    const res = await apiGet('/api/stocks?market=ALL');
    state.trackedSymbols = new Set((res.data || []).map((s) => s.symbol));
    updateAddScannerButton();
  } catch {
    // Ignore
  }
}

function updateAddScannerButton() {
  const btn = document.getElementById('btn-add-scanner');
  btn.classList.toggle('hidden', !state.activeSymbol || state.trackedSymbols.has(state.activeSymbol));
}

async function addCurrentStockToScanner() {
  if (!state.activeSymbol) return;
  const btn = document.getElementById('btn-add-scanner');
  btn.disabled = true;
  try {
    const res = await apiRequest('/api/stocks', {
      method: 'POST',
      body: JSON.stringify({ symbol: state.activeSymbol }),
    });
    state.trackedSymbols.add(res.data.symbol);
    updateAddScannerButton();
    showToast(res.message);
    loadRecommendations();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

async function loadRecommendations() {
  const listEl = document.getElementById('picks-list');
  listEl.innerHTML = '<div class="empty-msg">กำลังสแกนหุ้น...</div>';

  try {
    const res = await apiGet(`/api/recommendations?market=${encodeURIComponent(state.market)}`);
    state.recommendations = res.data || [];
    document.getElementById('count-picks').textContent = state.recommendations.length;

    renderPicksList();
    renderWatchlist();

    if (
      state.recommendations.length &&
      (!state.activeSymbol ||
        (state.market !== 'ALL' && !state.recommendations.some((s) => s.symbol === state.activeSymbol)))
    ) {
      await selectStock(state.recommendations[0].symbol, state.recommendations[0]);
    }
  } catch (err) {
    listEl.innerHTML = `<div class="empty-msg">โหลดไม่สำเร็จ: ${escapeHtml(err.message)}</div>`;
  }
}

function renderPicksList() {
  const filter = document.getElementById('picks-signal-filter').value;
  const listEl = document.getElementById('picks-list');

  let filtered = state.recommendations;
  if (filter === 'BUY_ONLY') {
    filtered = filtered.filter((s) => s.signal === 'STRONG_BUY' || s.signal === 'BUY');
  } else if (filter === 'HOLD') {
    filtered = filtered.filter((s) => s.signal === 'HOLD');
  }

  if (!filtered.length) {
    listEl.innerHTML = '<div class="empty-msg">ไม่มีหุ้นในเงื่อนไขนี้</div>';
    return;
  }

  listEl.innerHTML = filtered.map(renderMinimalStockRow).join('');
  attachRowListeners(listEl);
}

// Clean 2-line minimal scannable row
function renderMinimalStockRow(item) {
  const chgCls = item.changePercent >= 0 ? 'positive' : 'negative';
  const activeCls = item.symbol === state.activeSymbol ? 'active' : '';
  return `
    <button type="button" class="stock-row ${activeCls}" data-select-symbol="${escapeHtml(item.symbol)}">
      <div class="sr-left">
        <div class="sr-top">
          <span class="sr-sym">${escapeHtml(item.displaySymbol)}</span>
          <span class="sr-score signal-${item.signal}">${item.score}</span>
        </div>
        <div class="sr-name">${escapeHtml(item.name)}</div>
      </div>
      <div class="sr-right">
        <span class="sr-price num" data-live-price="${escapeHtml(item.symbol)}">${formatPrice(item.price, item.currency)}</span>
        <div class="sr-meta num">
          <span class="${chgCls}" data-live-chg="${escapeHtml(item.symbol)}">${formatSignedPercent(item.changePercent)}</span>
          <span class="muted-xs">เป้า +${item.tradePlan.upsidePercent}%</span>
        </div>
      </div>
    </button>
  `;
}

function attachRowListeners(container) {
  container.querySelectorAll('[data-select-symbol]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sym = btn.dataset.selectSymbol;
      const preloaded = state.recommendations.find((r) => r.symbol === sym);
      selectStock(sym, preloaded);
    });
  });
}

// ---------- Select Stock, Chart & Visual Analysis ----------

async function selectStock(symbol, preloadedAnalysis = null) {
  state.activeSymbol = symbol;
  renderPicksList();
  renderWatchlist();
  updateWatchlistStar();
  updateAddScannerButton();

  const aiContent = document.getElementById('ai-thesis-content');
  aiContent.classList.add('hidden');
  aiContent.textContent = '';
  document.getElementById('ai-provider-label').textContent = '';

  if (preloadedAnalysis) {
    state.activeAnalysis = preloadedAnalysis;
    renderAnalysis(preloadedAnalysis);
  }

  const chartPromise = loadChart(symbol, state.activeRange);
  const analysisPromise = preloadedAnalysis
    ? Promise.resolve(preloadedAnalysis)
    : apiGet(`/api/analyze/${encodeURIComponent(symbol)}`).then((r) => {
        state.activeAnalysis = r.data;
        renderAnalysis(r.data);
        return r.data;
      });

  try {
    const [, analysis] = await Promise.all([chartPromise, analysisPromise]);
    if (analysis && chartCtrl) {
      chartCtrl.applyTradePlanLines(analysis.tradePlan);
    }
  } catch (err) {
    console.error('Error loading stock details:', err);
  }

  if (!document.getElementById('dpane-backtest').classList.contains('hidden')) {
    loadBacktest(symbol, state.backtestYears || 5);
  }

  connectLiveStream();
}

async function loadChart(symbol, range) {
  const loader = document.getElementById('chart-loading');
  loader.classList.remove('hidden');

  try {
    const res = await apiGet(`/api/chart/${encodeURIComponent(symbol)}?range=${encodeURIComponent(range)}`);
    const chartData = res.data;
    updateHeroQuote(chartData);
    chartCtrl.render(chartData, state.activeAnalysis?.tradePlan || null);
    renderChartSignals(chartData.signals || [], chartData.currency, chartData.trendlines);
  } catch (err) {
    loader.textContent = `โหลดกราฟไม่สำเร็จ: ${err.message}`;
    return;
  }

  loader.classList.add('hidden');
}

function renderChartSignals(signals = [], currency = 'USD', trendlines = null) {
  const listEl = document.getElementById('chart-signals-list');
  const countEl = document.getElementById('signals-count');
  if (!listEl) return;

  // Show newest signals first, prioritizing combined News / Candlestick signals
  const sorted = [...signals].sort((a, b) => {
    const rank = (src) =>
      src === 'NEWS+CANDLE' ? 4 : src.includes('NEWS') ? 3 : src.includes('CANDLE') ? 2 : 1;
    if (rank(b.source) !== rank(a.source)) return rank(b.source) - rank(a.source);
    return b.time - a.time;
  });

  if (countEl) countEl.textContent = sorted.length ? `(${sorted.length})` : '';

  const tlBannerHtml = trendlines && (trendlines.support || trendlines.resistance)
    ? `
      <div class="sig-row" style="flex-direction:row;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
        <div class="sig-left">
          <span class="sig-src" style="color:var(--text);">เทรนไลน์</span>
          <span style="font-size:12.5px;font-weight:500;">${escapeHtml(trendlines.statusLabelTh || '')}</span>
        </div>
        <div class="num muted-xs">
          ${trendlines.support ? `แนวรับ <span class="positive">${formatPrice(trendlines.support.currentValue, currency)}</span>` : ''}
          ${trendlines.support && trendlines.resistance ? ' · ' : ''}
          ${trendlines.resistance ? `แนวต้าน <span class="negative">${formatPrice(trendlines.resistance.currentValue, currency)}</span>` : ''}
        </div>
      </div>
    `
    : '';

  if (!sorted.length) {
    listEl.innerHTML = `${tlBannerHtml}<div class="empty-msg">ยังไม่พบสัญญาณ Buy / Sell เด่นในช่วงเวลานี้ ลองสลับ Timeframe (เช่น 3M หรือ 6M)</div>`;
    return;
  }

  const srcLabelMap = {
    'NEWS+CANDLE': 'ข่าวจริง + แท่งเทียน',
    'NEWS+TECH': 'ข่าวจริง + เทคนิค',
    NEWS: 'ข่าวจริง',
    'CANDLE+TREND': 'แท่งเทียน + เทรนไลน์',
    CANDLE: 'แท่งเทียน',
    TREND: 'เทรนไลน์',
    ATR_STOP: 'ATR Trailing Stop',
    TECH: 'เทคนิค',
  };

  const rowsHtml = sorted
    .slice(0, 8)
    .map((sig) => {
      const dateStr = new Date(sig.time * 1000).toLocaleDateString('th-TH', {
        day: '2-digit',
        month: 'short',
      });
      const srcLabel = srcLabelMap[sig.source] || 'เทคนิค';
      const headlineHtml = sig.headline
        ? `<a class="sig-headline" href="${escapeHtml(sig.newsUrl || '#')}" target="_blank" rel="noopener noreferrer">${escapeHtml(sig.headline)}</a>`
        : '';
      const patternTag = sig.pattern
        ? `<span class="sig-src" style="color:var(--sky);">${escapeHtml(sig.pattern)}</span>`
        : '';

      return `
        <div class="sig-row">
          <div class="sig-top">
            <div class="sig-left">
              <span class="sig-badge sig-badge-${sig.type}">${sig.type === 'BUY' ? '▲ BUY' : '▼ SELL'}</span>
              <span class="sig-src">${srcLabel}</span>
              ${patternTag}
              ${sig.headline ? `<span class="muted-xs">${escapeHtml(sig.newsSource || '')}</span>` : ''}
            </div>
            <div class="num muted-xs">${dateStr} · <strong style="color:var(--text)">${formatPrice(sig.price, currency)}</strong></div>
          </div>
          ${headlineHtml}
          <p class="sig-reason">${escapeHtml(sig.reason)}</p>
        </div>
      `;
    })
    .join('');

  listEl.innerHTML = tlBannerHtml + rowsHtml;
}

function updateHeroQuote(q, isLiveTick = false) {
  const priceEl = document.getElementById('active-price');
  const prevPrice = state.lastPrices[q.symbol];
  state.lastPrices[q.symbol] = q.price;

  document.getElementById('active-symbol').textContent = q.displaySymbol || q.symbol;
  document.getElementById('active-market-tag').textContent = q.market === 'TH' ? 'SET' : q.exchange || 'US';
  document.getElementById('active-name').textContent = `${q.name}${q.sector ? ` · ${q.sector}` : ''}`;

  priceEl.textContent = formatPrice(q.price, q.currency);
  if (isLiveTick && Number.isFinite(prevPrice) && prevPrice !== q.price) {
    priceEl.classList.remove('flash-up', 'flash-down');
    void priceEl.offsetWidth;
    priceEl.classList.add(q.price > prevPrice ? 'flash-up' : 'flash-down');
  }

  const chgEl = document.getElementById('active-change');
  const sign = q.change >= 0 ? '+' : '';
  chgEl.textContent = `${sign}${Number(q.change).toFixed(2)} (${formatSignedPercent(q.changePercent)})`;
  chgEl.className = `hero-change num ${q.change >= 0 ? 'positive' : 'negative'}`;

  document.getElementById('active-meta-line').textContent =
    `${formatPrice(q.dayLow, q.currency)} – ${formatPrice(q.dayHigh, q.currency)}  ·  Vol ${formatNumber(q.volume)}`;
}

function renderAnalysis(a) {
  updateHeroQuote(a);

  // Score Ring SVG animation
  const circumference = 2 * Math.PI * 27; // ~169.65
  const offset = circumference * (1 - Math.max(0, Math.min(100, a.score)) / 100);
  const arc = document.getElementById('score-ring-arc');
  arc.style.strokeDashoffset = offset.toFixed(1);
  arc.style.stroke =
    a.signal === 'STRONG_BUY' || a.signal === 'BUY'
      ? 'var(--bull)'
      : a.signal === 'SELL'
        ? 'var(--bear)'
        : 'var(--warn)';

  document.getElementById('active-score').textContent = a.score;

  const badge = document.getElementById('active-signal-badge');
  badge.textContent = a.signalLabelTh;
  badge.className = `signal-pill signal-${a.signal}`;

  const regimeBadge = document.getElementById('active-regime-badge');
  if (regimeBadge) {
    regimeBadge.textContent = a.regimeLabelTh || (a.regime === 'BULL' ? 'ขาขึ้นใหญ่ > EMA200' : 'ขาลงใหญ่ < EMA200');
    regimeBadge.className = `regime-pill regime-${a.regime || 'BULL'}`;
  }

  document.getElementById('plan-rr').textContent = `R:R 1:${a.tradePlan.riskReward}`;
  document.getElementById('analysis-headline').textContent = a.headlineReason;

  // Visual Price Map
  const tp = a.tradePlan;
  document.getElementById('plan-stop-loss').textContent = formatPrice(tp.stopLoss, a.currency);
  document.getElementById('plan-downside').textContent = tp.trailingStop
    ? `SL ${tp.downsidePercent}% · Trail ${formatPrice(tp.trailingStop, a.currency)}`
    : `${tp.downsidePercent}%`;
  document.getElementById('plan-entry-zone').textContent = `${formatPrice(tp.entryLow, a.currency)} – ${formatPrice(tp.entryHigh, a.currency)}`;
  document.getElementById('plan-target-price').textContent = formatPrice(tp.targetPrice, a.currency);
  document.getElementById('plan-upside').textContent = `+${tp.upsidePercent}%`;

  const toneText =
    a.newsSummary.positive > a.newsSummary.negative
      ? `ข่าวบวก (${a.newsSummary.positive}/${a.newsSummary.total})`
      : a.newsSummary.negative > a.newsSummary.positive
        ? `ข่าวลบ (${a.newsSummary.negative}/${a.newsSummary.total})`
        : `ข่าวทรงตัว (${a.newsSummary.total})`;
  document.getElementById('plan-news-tone').textContent = toneText;

  // Hybrid Core 50% + Swing 50% Plan
  if (a.hybridPlan) {
    document.getElementById('hybrid-core-text').textContent = a.hybridPlan.coreAction;
    document.getElementById('hybrid-swing-text').textContent = a.hybridPlan.swingAction;
  }

  // Compute positions along visual StopLoss → Target track
  const minVal = Math.min(tp.stopLoss, a.price) * 0.99;
  const maxVal = Math.max(tp.targetPrice, a.price) * 1.01;
  const span = Math.max(0.01, maxVal - minVal);
  const pct = (v) => Math.max(2, Math.min(98, ((v - minVal) / span) * 100));

  const buyLeft = pct(tp.entryLow);
  const buyWidth = Math.max(5, pct(tp.entryHigh) - buyLeft);
  document.getElementById('vt-zone-buy').style.left = `${buyLeft.toFixed(1)}%`;
  document.getElementById('vt-zone-buy').style.width = `${buyWidth.toFixed(1)}%`;
  document.getElementById('vt-marker-now').style.left = `${pct(a.price).toFixed(1)}%`;

  // Concise Signal Points (Bullish + Risk together with clean color dots)
  const pointsHtml = [
    ...(a.reasons || []).slice(0, 3).map((r) => `<div class="signal-point"><span class="pt-dot bull"></span><span>${escapeHtml(r)}</span></div>`),
    ...(a.risks || []).slice(0, 2).map((r) => `<div class="signal-point"><span class="pt-dot warn"></span><span>${escapeHtml(r)}</span></div>`),
  ].join('');
  document.getElementById('reasons-list').innerHTML = pointsHtml || '<div class="empty-msg">ไม่มีข้อมูลสัญญาณ</div>';

  // Technical tab
  const sb = a.scoreBreakdown;
  document.getElementById('score-trend').textContent = `${sb.trend}/30`;
  document.getElementById('bar-trend').style.width = `${(sb.trend / 30) * 100}%`;
  document.getElementById('score-momentum').textContent = `${sb.momentum}/25`;
  document.getElementById('bar-momentum').style.width = `${(sb.momentum / 25) * 100}%`;
  document.getElementById('score-structure').textContent = `${sb.structure}/20`;
  document.getElementById('bar-structure').style.width = `${(sb.structure / 20) * 100}%`;
  document.getElementById('score-news').textContent = `${sb.news}/25`;
  document.getElementById('bar-news').style.width = `${(sb.news / 25) * 100}%`;

  const t = a.technicals;
  document.getElementById('tech-ema20').textContent = `${formatPrice(t.ema20, a.currency)} / ${formatPrice(t.ema50, a.currency)}`;
  document.getElementById('tech-ema50').textContent = t.ema200 ? formatPrice(t.ema200, a.currency) : '—';
  document.getElementById('tech-rsi').textContent = t.rsi14.toFixed(1);
  document.getElementById('tech-macd').textContent = `${t.macd >= 0 ? '+' : ''}${t.macd.toFixed(2)}`;
  document.getElementById('tech-vol-ratio').textContent = `${t.volumeRatio.toFixed(2)}x`;
  document.getElementById('tech-sr').textContent = tp.trailingStop ? formatPrice(tp.trailingStop, a.currency) : '—';

  // Stock news tab
  const items = a.newsSummary.items || [];
  document.getElementById('stock-news-count').textContent = items.length ? `(${items.length})` : '';
  document.getElementById('stock-news-list').innerHTML = items.length
    ? items.map(renderMinimalNewsItem).join('')
    : '<div class="empty-msg">ยังไม่มีข่าวล่าสุดของหุ้นนี้</div>';
}

async function generateAiThesis() {
  if (!state.activeSymbol) return;
  const btn = document.getElementById('btn-generate-ai');
  const contentEl = document.getElementById('ai-thesis-content');
  const providerEl = document.getElementById('ai-provider-label');

  btn.disabled = true;
  btn.textContent = 'กำลังสรุป...';

  try {
    const res = await apiGet(`/api/analyze/${encodeURIComponent(state.activeSymbol)}?ai=1`);
    const thesis = res.data.aiThesis;
    if (thesis) {
      providerEl.textContent = thesis.provider;
      contentEl.textContent = thesis.text;
      contentEl.classList.remove('hidden');
    }
  } catch (err) {
    providerEl.textContent = err.message;
  } finally {
    btn.disabled = false;
    btn.textContent = '✦ ให้ AI สรุปบทวิเคราะห์สั้นๆ';
  }
}

// ---------- News ----------

async function loadMarketNews() {
  const feedEl = document.getElementById('market-news-list');
  feedEl.innerHTML = '<div class="empty-msg">กำลังโหลดข่าว...</div>';

  try {
    const res = await apiGet(`/api/news?market=${encodeURIComponent(state.market)}&limit=30`);
    state.marketNews = res.data || [];
    document.getElementById('count-news').textContent = state.marketNews.length;
    renderMarketNews();
  } catch (err) {
    feedEl.innerHTML = `<div class="empty-msg">${escapeHtml(err.message)}</div>`;
  }
}

function renderMarketNews() {
  const filter = document.getElementById('news-sentiment-filter').value;
  const feedEl = document.getElementById('market-news-list');
  const filtered = filter === 'ALL' ? state.marketNews : state.marketNews.filter((n) => n.sentiment === filter);

  feedEl.innerHTML = filtered.length
    ? filtered.map(renderMinimalNewsItem).join('')
    : '<div class="empty-msg">ไม่มีข่าวในหมวดนี้</div>';
}

function renderMinimalNewsItem(item) {
  return `
    <a class="news-item" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">
      <div class="news-head">
        <span class="sent-dot ${escapeHtml(item.sentiment)}" title="${escapeHtml(item.sentimentLabelTh)}"></span>
        <span>${escapeHtml(item.source)}</span>
        <span>·</span>
        <span>${formatTimeAgo(item.publishedAt)}</span>
      </div>
      <p class="news-headline">${escapeHtml(item.title)}</p>
    </a>
  `;
}

// ---------- Watchlist (SQLite) ----------

async function loadWatchlist() {
  try {
    const res = await apiGet('/api/watchlist');
    state.watchlist = (res.data || []).map((w) => w.symbol);
    updateWatchlistStar();
    renderWatchlist();
  } catch {
    // Ignore
  }
}

function updateWatchlistStar() {
  const btn = document.getElementById('btn-toggle-watchlist');
  const saved = state.watchlist.includes(state.activeSymbol);
  btn.textContent = saved ? '★' : '☆';
  btn.classList.toggle('saved', saved);
  document.getElementById('count-watchlist').textContent = state.watchlist.length;
}

async function toggleWatchlist() {
  if (!state.activeSymbol) return;
  const saved = state.watchlist.includes(state.activeSymbol);
  try {
    const res = saved
      ? await apiRequest(`/api/watchlist/${encodeURIComponent(state.activeSymbol)}`, { method: 'DELETE' })
      : await apiRequest('/api/watchlist', { method: 'POST', body: JSON.stringify({ symbol: state.activeSymbol }) });
    state.watchlist = (res.data || []).map((w) => w.symbol);
    updateWatchlistStar();
    renderWatchlist();
    showToast(saved ? `ลบ ${state.activeSymbol} ออกจากรายการติดตาม` : `เพิ่ม ${state.activeSymbol} ในรายการติดตามแล้ว`);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderWatchlist() {
  const el = document.getElementById('watchlist-list');
  document.getElementById('count-watchlist').textContent = state.watchlist.length;

  if (!state.watchlist.length) {
    el.innerHTML = '<div class="empty-msg">กดดาว ☆ เพื่อบันทึกหุ้นที่สนใจ</div>';
    return;
  }

  el.innerHTML = state.watchlist
    .map((sym) => {
      const found = state.recommendations.find((r) => r.symbol === sym);
      if (found) return renderMinimalStockRow(found);
      return `
        <button type="button" class="stock-row ${sym === state.activeSymbol ? 'active' : ''}" data-select-symbol="${escapeHtml(sym)}">
          <div class="sr-left">
            <div class="sr-top"><span class="sr-sym">${escapeHtml(sym.replace(/\.BK$/i, ''))}</span></div>
            <div class="sr-name">${sym.endsWith('.BK') ? 'SET' : 'US'}</div>
          </div>
          <div class="sr-right"><span class="muted-xs">ดูกราฟ</span></div>
        </button>
      `;
    })
    .join('');

  attachRowListeners(el);
}

// ---------- Portfolio & Alerts (SQLite) ----------

async function loadPortfolioAndAlerts() {
  try {
    const [pfRes, alRes] = await Promise.all([apiGet('/api/portfolio'), apiGet('/api/alerts')]);
    state.portfolio = pfRes.data || [];
    state.portfolioSummary = pfRes.summary || null;
    state.alerts = alRes.data || [];
    document.getElementById('count-portfolio').textContent = state.portfolio.length + state.alerts.length;
    renderPortfolio();
    renderAlerts();
  } catch {
    // Ignore
  }
}

function renderPortfolio() {
  const sum = state.portfolioSummary;
  if (sum) {
    const thbEl = document.getElementById('pf-sum-thb');
    thbEl.textContent = `${formatPrice(sum.THB.value, 'THB')} (${sum.THB.pnl >= 0 ? '+' : ''}${sum.THB.pnlPercent}%)`;
    thbEl.className = `num ${sum.THB.pnl >= 0 ? 'positive' : 'negative'}`;

    const usdEl = document.getElementById('pf-sum-usd');
    usdEl.textContent = `${formatPrice(sum.USD.value, 'USD')} (${sum.USD.pnl >= 0 ? '+' : ''}${sum.USD.pnlPercent}%)`;
    usdEl.className = `num ${sum.USD.pnl >= 0 ? 'positive' : 'negative'}`;
  }

  const el = document.getElementById('portfolio-list');
  if (!state.portfolio.length) {
    el.innerHTML = '<div class="empty-msg">ยังไม่มีหุ้นในพอร์ต</div>';
    return;
  }

  el.innerHTML = state.portfolio
    .map((p) => {
      const cls = p.pnl >= 0 ? 'positive' : 'negative';
      const sign = p.pnl >= 0 ? '+' : '';
      return `
        <div class="pf-row">
          <div class="pf-top">
            <button type="button" class="text-btn num" style="color:var(--text);font-weight:700;" data-jump-sym="${escapeHtml(p.symbol)}">${escapeHtml(p.displaySymbol)} × ${p.shares}</button>
            <strong class="num ${cls}" style="font-size:13px;">${sign}${formatPrice(p.pnl, p.currency)} (${sign}${p.pnlPercent}%)</strong>
          </div>
          <div class="pf-meta num">
            <span>${formatPrice(p.avgCost, p.currency)} → ${formatPrice(p.currentPrice, p.currency)}</span>
            <button type="button" class="del-btn" data-del-pos="${p.id}">ลบ</button>
          </div>
        </div>
      `;
    })
    .join('');

  el.querySelectorAll('[data-jump-sym]').forEach((b) => b.addEventListener('click', () => selectStock(b.dataset.jumpSym)));
  el.querySelectorAll('[data-del-pos]').forEach((b) =>
    b.addEventListener('click', async () => {
      await apiRequest(`/api/portfolio/${b.dataset.delPos}`, { method: 'DELETE' });
      showToast('ลบรายการออกจากพอร์ตแล้ว');
      loadPortfolioAndAlerts();
    })
  );
}

function renderAlerts() {
  const el = document.getElementById('alerts-list');
  if (!state.alerts.length) {
    el.innerHTML = '<div class="empty-msg">ยังไม่มีการตั้งเตือน</div>';
    return;
  }

  el.innerHTML = state.alerts
    .map((a) => {
      const cur = a.symbol.endsWith('.BK') ? 'THB' : 'USD';
      const cond = a.condition === 'BELOW' ? '≤' : '≥';
      return `
        <div class="alert-row">
          <div class="pf-top">
            <strong class="num" style="font-size:13px;">${escapeHtml(a.symbol.replace(/\.BK$/i, ''))} ${cond} ${formatPrice(a.targetPrice, cur)}</strong>
            <span class="${a.status === 'TRIGGERED' ? 'positive' : 'muted-xs'}" style="font-size:11.5px;">${a.status === 'TRIGGERED' ? 'ถึงเป้าแล้ว' : 'เฝ้าราคา'}</span>
          </div>
          <div class="pf-meta">
            <span>${escapeHtml(a.note || 'แจ้งเตือนราคา')}</span>
            <button type="button" class="del-btn" data-del-alert="${a.id}">ลบ</button>
          </div>
        </div>
      `;
    })
    .join('');

  el.querySelectorAll('[data-del-alert]').forEach((b) =>
    b.addEventListener('click', async () => {
      await apiRequest(`/api/alerts/${b.dataset.delAlert}`, { method: 'DELETE' });
      showToast('ลบการแจ้งเตือนแล้ว');
      loadPortfolioAndAlerts();
    })
  );
}

function openAlertModal() {
  const a = state.activeAnalysis;
  document.getElementById('alert-symbol').value = state.activeSymbol || '';
  document.getElementById('alert-price').value = a?.tradePlan?.entryHigh || a?.price || '';
  document.getElementById('alert-note').value = a ? `เข้าโซนซื้อ ${a.displaySymbol}` : '';
  document.getElementById('alert-form-msg').textContent = '';
  document.getElementById('alert-modal').classList.remove('hidden');
}

function openPortfolioModal() {
  const a = state.activeAnalysis;
  document.getElementById('pf-symbol').value = state.activeSymbol || '';
  document.getElementById('pf-cost').value = a?.price || '';
  document.getElementById('pf-target').value = a?.tradePlan?.targetPrice || '';
  document.getElementById('pf-stop').value = a?.tradePlan?.stopLoss || '';
  document.getElementById('pf-note').value = '';
  document.getElementById('pf-form-msg').textContent = '';
  document.getElementById('portfolio-modal').classList.remove('hidden');
}

// ---------- SSE Real-Time Stream ----------

function connectLiveStream() {
  if (state.eventSource) {
    state.eventSource.close();
    state.eventSource = null;
  }

  const streamSymbols = Array.from(
    new Set([state.activeSymbol, ...state.recommendations.slice(0, 5).map((s) => s.symbol)].filter(Boolean))
  ).slice(0, 6);

  if (!streamSymbols.length) return;

  const dot = document.getElementById('stream-dot');
  const txt = document.getElementById('stream-text');
  const es = new EventSource(`/api/stream?symbols=${encodeURIComponent(streamSymbols.join(','))}`);
  state.eventSource = es;

  es.onopen = () => {
    dot.classList.remove('offline');
    txt.textContent = 'สด';
  };

  es.addEventListener('quotes', (event) => {
    try {
      const payload = JSON.parse(event.data);
      for (const q of payload.quotes || []) {
        document.querySelectorAll(`[data-live-price="${CSS.escape(q.symbol)}"]`).forEach((el) => {
          el.textContent = formatPrice(q.price, q.currency);
        });
        document.querySelectorAll(`[data-live-chg="${CSS.escape(q.symbol)}"]`).forEach((el) => {
          el.textContent = formatSignedPercent(q.changePercent);
          el.className = q.changePercent >= 0 ? 'positive' : 'negative';
        });

        if (q.symbol === state.activeSymbol) {
          updateHeroQuote(q, true);
          chartCtrl?.updateLiveQuote(q);
        }
      }
      txt.textContent = formatClock(payload.timestamp);
    } catch {
      // Ignore
    }
  });

  es.addEventListener('alerts', (event) => {
    try {
      const payload = JSON.parse(event.data);
      for (const hit of payload.alerts || []) {
        const cur = hit.symbol.endsWith('.BK') ? 'THB' : 'USD';
        showToast(`แจ้งเตือน! ${hit.symbol} แตะ ${formatPrice(hit.triggeredPrice, cur)}`, 'alert');
      }
      loadPortfolioAndAlerts();
    } catch {
      // Ignore
    }
  });

  es.onerror = () => {
    dot.classList.add('offline');
    txt.textContent = '...';
  };
}

// ---------- Search ----------

let searchTimer = null;

function initSearch() {
  const input = document.getElementById('stock-search-input');
  const dropdown = document.getElementById('search-dropdown');

  input.addEventListener('input', () => {
    const q = input.value.trim();
    clearTimeout(searchTimer);
    if (!q) {
      dropdown.classList.add('hidden');
      return;
    }

    searchTimer = setTimeout(async () => {
      try {
        const res = await apiGet(`/api/search?q=${encodeURIComponent(q)}`);
        const items = res.data || [];
        dropdown.innerHTML = items.length
          ? items
              .map(
                (item) => `
              <div class="search-item" data-search-sym="${escapeHtml(item.symbol)}" role="option">
                <div style="min-width:0">
                  <div class="search-item-sym">${escapeHtml(item.symbol)}</div>
                  <div class="search-item-name">${escapeHtml(item.name)}</div>
                </div>
                <span class="subtle-tag">${escapeHtml(item.market)}</span>
              </div>
            `
              )
              .join('')
          : '<div class="empty-msg">ไม่พบหุ้น (หุ้นไทยเติม .BK)</div>';

        dropdown.querySelectorAll('[data-search-sym]').forEach((el) => {
          el.addEventListener('click', () => {
            input.value = '';
            dropdown.classList.add('hidden');
            selectStock(el.dataset.searchSym);
          });
        });
        dropdown.classList.remove('hidden');
      } catch {
        dropdown.classList.add('hidden');
      }
    }, 260);
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-wrapper')) dropdown.classList.add('hidden');
    if (!e.target.closest('.popover-wrap')) document.getElementById('indicators-popover').classList.add('hidden');
  });
}

// ---------- API Modal ----------

async function openApiModal() {
  document.getElementById('api-modal').classList.remove('hidden');
  try {
    const res = await apiGet('/api/config');
    state.endpoints = res.endpoints || [];
    renderApiEndpoints();
    renderDbStats(res.database);
    renderProviderStatus(res.data);
    document.getElementById('input-stream-interval').value = Math.round((res.data.streamIntervalMs || 8000) / 1000);
  } catch (err) {
    document.getElementById('api-json-output').textContent = `Error: ${err.message}`;
  }
}

function renderDbStats(dbStats) {
  if (!dbStats) return;
  document.getElementById('db-stats-strip').innerHTML = `
    <div class="db-stat-box"><span>หุ้นในสแกนเนอร์</span><strong class="num">${dbStats.trackedStocks} ตัว</strong></div>
    <div class="db-stat-box"><span>พอร์ต / แจ้งเตือน</span><strong class="num">${dbStats.portfolioPositions} / ${dbStats.activeAlerts}</strong></div>
    <div class="db-stat-box"><span>ประวัติวิเคราะห์</span><strong class="num">${dbStats.historySnapshots}</strong></div>
  `;
}

function renderApiEndpoints() {
  const listEl = document.getElementById('api-endpoint-list');
  listEl.innerHTML = state.endpoints
    .map(
      (ep) => `
      <div class="endpoint-item">
        <div>
          <div class="ep-path-row">
            <span class="http-badge">${escapeHtml(ep.method)}</span>
            <code class="ep-path">${escapeHtml(ep.path)}</code>
          </div>
          <p class="ep-desc">${escapeHtml(ep.description)}</p>
        </div>
        <button type="button" class="ghost-pill" data-test-endpoint="${escapeHtml(ep.path)}">ทดสอบ</button>
      </div>
    `
    )
    .join('');

  listEl.querySelectorAll('[data-test-endpoint]').forEach((btn) => {
    btn.addEventListener('click', () => testEndpoint(btn.dataset.testEndpoint));
  });
}

async function testEndpoint(epPath) {
  state.lastTestedEndpoint = epPath;
  document.getElementById('api-preview-url').textContent = `GET ${window.location.origin}${epPath}`;
  const outEl = document.getElementById('api-json-output');

  if (epPath.startsWith('/api/stream')) {
    outEl.textContent = `const es = new EventSource('${window.location.origin}${epPath}');\nes.addEventListener('quotes', (e) => console.log(JSON.parse(e.data)));`;
    return;
  }

  outEl.textContent = 'กำลังเรียก API...';
  try {
    const res = await fetch(epPath);
    const formatted = JSON.stringify(await res.json(), null, 2);
    outEl.textContent = formatted.length > 4500 ? `${formatted.slice(0, 4500)}\n...` : formatted;
  } catch (err) {
    outEl.textContent = `Error: ${err.message}`;
  }
}

function renderProviderStatus(cfg) {
  const p = cfg?.providers || {};
  const entries = [
    { label: 'Yahoo Finance (ฟรี)', active: true, badge: 'พร้อมใช้' },
    { label: 'Google News RSS (ฟรี)', active: true, badge: 'พร้อมใช้' },
    { label: 'Finnhub API', active: Boolean(p.finnhub?.configured), badge: p.finnhub?.configured ? 'เชื่อมแล้ว' : 'เสริม' },
    { label: 'Gemini API', active: Boolean(p.gemini?.configured), badge: p.gemini?.configured ? 'เชื่อมแล้ว' : 'เสริม' },
    { label: 'OpenAI API', active: Boolean(p.openai?.configured), badge: p.openai?.configured ? 'เชื่อมแล้ว' : 'เสริม' },
  ];
  document.getElementById('provider-status-grid').innerHTML = entries
    .map((e) => `<div class="provider-card"><span>${e.label}</span><span class="${e.active ? 'status-active' : 'status-optional'}">${e.badge}</span></div>`)
    .join('');
}

// ---------- Theme & Events ----------

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('stockpulse_theme', theme);
  document.getElementById('theme-icon-sun').classList.toggle('hidden', theme !== 'dark');
  document.getElementById('theme-icon-moon').classList.toggle('hidden', theme === 'dark');
  chartCtrl?.applyTheme(theme);
}

function initEvents() {
  document.querySelectorAll('#market-switcher .pill-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#market-switcher .pill-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.market = btn.dataset.market;
      loadRecommendations();
      loadMarketNews();
    });
  });

  document.querySelectorAll('#timeframe-group .tf-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#timeframe-group .tf-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.activeRange = btn.dataset.range;
      if (state.activeSymbol) loadChart(state.activeSymbol, state.activeRange);
    });
  });

  document.querySelectorAll('#chart-type-group .mini-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#chart-type-group .mini-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      chartCtrl.setChartType(btn.dataset.type);
    });
  });

  document.getElementById('btn-indicators-menu').addEventListener('click', (e) => {
    e.stopPropagation();
    document.getElementById('indicators-popover').classList.toggle('hidden');
  });

  document.getElementById('toggle-trendlines').addEventListener('change', (e) => chartCtrl.setShowTrendlines(e.target.checked));
  document.getElementById('toggle-signals').addEventListener('change', (e) => chartCtrl.setShowSignals(e.target.checked));
  document.getElementById('toggle-ema').addEventListener('change', (e) => chartCtrl.setShowEma(e.target.checked));
  document.getElementById('toggle-trailing').addEventListener('change', (e) => chartCtrl.setShowTrailingStop(e.target.checked));
  document.getElementById('toggle-bb').addEventListener('change', (e) => chartCtrl.setShowBollinger(e.target.checked));
  document.getElementById('toggle-levels').addEventListener('change', (e) => chartCtrl.setShowLevels(e.target.checked));
  document.getElementById('toggle-rsi').addEventListener('change', (e) => {
    document.getElementById('rsi-wrapper').classList.toggle('hidden', !e.target.checked);
    if (e.target.checked && chartCtrl?.lastChartData) {
      setTimeout(() => chartCtrl.render(chartCtrl.lastChartData, chartCtrl.lastTradePlan), 30);
    }
  });
  document.getElementById('toggle-macd').addEventListener('change', (e) => {
    document.getElementById('macd-wrapper').classList.toggle('hidden', !e.target.checked);
    if (e.target.checked && chartCtrl?.lastChartData) {
      setTimeout(() => chartCtrl.render(chartCtrl.lastChartData, chartCtrl.lastTradePlan), 30);
    }
  });

  // Backtest year switcher
  document.querySelectorAll('#bt-years-group .tf-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#bt-years-group .tf-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.backtestYears = Number(btn.dataset.years) || 5;
      if (state.activeSymbol) loadBacktest(state.activeSymbol, state.backtestYears);
    });
  });

  // Detail tabs
  document.querySelectorAll('.dtab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.dtab;
      document.querySelectorAll('.dtab').forEach((t) => t.classList.toggle('active', t === tab));
      ['signals', 'backtest', 'reasons', 'tech', 'stocknews'].forEach((id) => {
        document.getElementById(`dpane-${id}`).classList.toggle('hidden', target !== id);
      });
      if (target === 'backtest' && state.activeSymbol) {
        loadBacktest(state.activeSymbol, state.backtestYears || 5);
      }
    });
  });

  // Rail tabs
  document.querySelectorAll('.rail-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.tab;
      document.querySelectorAll('.rail-tab').forEach((t) => {
        t.classList.toggle('active', t === tab);
        t.setAttribute('aria-selected', t === tab ? 'true' : 'false');
      });
      ['picks', 'news', 'portfolio', 'watchlist'].forEach((id) => {
        document.getElementById(`pane-${id}`).classList.toggle('hidden', target !== id);
      });
      if (target === 'portfolio') loadPortfolioAndAlerts();
    });
  });

  document.getElementById('btn-toggle-watchlist').addEventListener('click', toggleWatchlist);
  document.getElementById('btn-add-scanner').addEventListener('click', addCurrentStockToScanner);
  document.getElementById('btn-generate-ai').addEventListener('click', generateAiThesis);
  document.getElementById('picks-signal-filter').addEventListener('change', renderPicksList);
  document.getElementById('news-sentiment-filter').addEventListener('change', renderMarketNews);
  document.getElementById('btn-refresh-picks').addEventListener('click', loadRecommendations);
  document.getElementById('btn-refresh-news').addEventListener('click', loadMarketNews);

  // Modals
  document.getElementById('btn-open-alert-modal').addEventListener('click', openAlertModal);
  document.getElementById('btn-rail-add-alert').addEventListener('click', openAlertModal);
  document.getElementById('btn-close-alert').addEventListener('click', () => document.getElementById('alert-modal').classList.add('hidden'));
  document.getElementById('alert-modal').addEventListener('click', (e) => { if (e.target.id === 'alert-modal') e.target.classList.add('hidden'); });

  document.getElementById('alert-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/api/alerts', {
        method: 'POST',
        body: JSON.stringify({
          symbol: document.getElementById('alert-symbol').value,
          condition: document.getElementById('alert-condition').value,
          targetPrice: Number(document.getElementById('alert-price').value),
          note: document.getElementById('alert-note').value,
        }),
      });
      document.getElementById('alert-modal').classList.add('hidden');
      showToast('บันทึกการแจ้งเตือนแล้ว');
      loadPortfolioAndAlerts();
      connectLiveStream();
    } catch (err) {
      document.getElementById('alert-form-msg').textContent = err.message;
    }
  });

  document.getElementById('btn-open-portfolio-modal').addEventListener('click', openPortfolioModal);
  document.getElementById('btn-rail-add-pos').addEventListener('click', openPortfolioModal);
  document.getElementById('btn-close-portfolio').addEventListener('click', () => document.getElementById('portfolio-modal').classList.add('hidden'));
  document.getElementById('portfolio-modal').addEventListener('click', (e) => { if (e.target.id === 'portfolio-modal') e.target.classList.add('hidden'); });

  document.getElementById('portfolio-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/api/portfolio', {
        method: 'POST',
        body: JSON.stringify({
          symbol: document.getElementById('pf-symbol').value,
          shares: Number(document.getElementById('pf-shares').value),
          avgCost: Number(document.getElementById('pf-cost').value),
          targetPrice: document.getElementById('pf-target').value ? Number(document.getElementById('pf-target').value) : null,
          stopLoss: document.getElementById('pf-stop').value ? Number(document.getElementById('pf-stop').value) : null,
          note: document.getElementById('pf-note').value,
        }),
      });
      document.getElementById('portfolio-modal').classList.add('hidden');
      showToast('บันทึกเข้าพอร์ตแล้ว');
      loadPortfolioAndAlerts();
    } catch (err) {
      document.getElementById('pf-form-msg').textContent = err.message;
    }
  });

  document.getElementById('btn-theme-toggle').addEventListener('click', () => {
    applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
  });

  document.getElementById('btn-open-api').addEventListener('click', openApiModal);
  document.getElementById('btn-close-api').addEventListener('click', () => document.getElementById('api-modal').classList.add('hidden'));
  document.getElementById('api-modal').addEventListener('click', (e) => { if (e.target.id === 'api-modal') e.target.classList.add('hidden'); });

  document.querySelectorAll('.modal-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.modalTab;
      document.querySelectorAll('.modal-tab').forEach((t) => t.classList.toggle('active', t === tab));
      document.getElementById('mpane-endpoints').classList.toggle('hidden', target !== 'endpoints');
      document.getElementById('mpane-keys').classList.toggle('hidden', target !== 'keys');
    });
  });

  document.getElementById('btn-copy-curl').addEventListener('click', () => {
    navigator.clipboard?.writeText(`curl -s "${window.location.origin}${state.lastTestedEndpoint}" | jq`);
    const btn = document.getElementById('btn-copy-curl');
    btn.textContent = 'คัดลอกแล้ว ✓';
    setTimeout(() => (btn.textContent = 'คัดลอก curl'), 1500);
  });

  document.getElementById('api-keys-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const payload = {
      streamIntervalMs: Number(document.getElementById('input-stream-interval').value || 8) * 1000,
    };
    const fh = document.getElementById('input-finnhub-key').value.trim();
    const gm = document.getElementById('input-gemini-key').value.trim();
    const oa = document.getElementById('input-openai-key').value.trim();
    if (fh) payload.finnhubApiKey = fh;
    if (gm) payload.geminiApiKey = gm;
    if (oa) payload.openaiApiKey = oa;

    try {
      const json = await apiRequest('/api/config', { method: 'POST', body: JSON.stringify(payload) });
      document.getElementById('keys-save-msg').textContent = json.message;
      renderProviderStatus(json.data);
      connectLiveStream();
    } catch (err) {
      document.getElementById('keys-save-msg').textContent = err.message;
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  chartCtrl = new window.StockChartController(
    document.getElementById('main-chart-container'),
    document.getElementById('rsi-chart-container'),
    document.getElementById('macd-chart-container')
  );

  applyTheme(localStorage.getItem('stockpulse_theme') || 'dark');
  initEvents();
  initSearch();

  loadTrackedSymbols();
  loadWatchlist();
  loadPortfolioAndAlerts();
  loadMarketOverview();
  loadRecommendations();
  loadMarketNews();

  setInterval(loadMarketOverview, 60000);
});

// ---------- On-Demand Backtest Tab ----------

let lastBacktestData = null;

async function loadBacktest(symbol, years = 5) {
  const grid = document.getElementById('bt-kpi-grid');
  const meta = document.getElementById('bt-meta');
  const canvasWrap = document.getElementById('bt-canvas-wrap');
  const tradesEl = document.getElementById('bt-trades-list');

  grid.innerHTML = '<div class="empty-msg" style="grid-column:1/-1">กำลังรัน Backtest ย้อนหลัง...</div>';
  canvasWrap.classList.add('hidden');
  tradesEl.innerHTML = '';

  try {
    const res = await apiGet(`/api/backtest/${encodeURIComponent(symbol)}?years=${encodeURIComponent(years)}`);
    const bt = res.data;
    lastBacktestData = bt;

    meta.textContent = `${bt.startDate} → ${bt.endDate} (${bt.barsTested} วัน) · ทุน $10,000 · ค่าธรรมเนียม 0.1%/ขา`;

    grid.innerHTML = (bt.strategies || [])
      .map((s) => {
        const isRec = s.id === 'v3';
        const retCls = s.totalReturnPct >= 0 ? 'positive' : 'negative';
        const sign = s.totalReturnPct >= 0 ? '+' : '';
        return `
          <div class="bt-card ${isRec ? 'recommended' : ''}">
            <span class="bt-card-title">${escapeHtml(s.label)}</span>
            <strong class="bt-card-val num ${retCls}">${sign}${s.totalReturnPct}%</strong>
            <div class="bt-card-row num">
              <span>CAGR ${s.cagrPct}%/ปี</span>
              <span class="negative">DD ${s.maxDrawdownPct}%</span>
            </div>
            <div class="bt-card-row num">
              <span>Sharpe ${s.sharpe}</span>
              <span>${s.tradesCount} เทรด (${s.winRatePct}%)</span>
            </div>
          </div>
        `;
      })
      .join('');

    canvasWrap.classList.remove('hidden');
    requestAnimationFrame(() => drawBacktestEquity(bt));

    const trades = bt.recentTrades || [];
    tradesEl.innerHTML = trades.length
      ? `<div class="muted-xs" style="margin-bottom:4px;">ประวัติไม้เทรดล่าสุด (V2)</div>` +
        trades
          .map((tr) => {
            const cls = tr.pnlPct >= 0 ? 'positive' : 'negative';
            const sign = tr.pnlPct >= 0 ? '+' : '';
            return `
              <div class="bt-trade-row">
                <div style="min-width:0">
                  <span class="num muted-xs">${tr.entryDate} → ${tr.exitDate}</span>
                  <div style="font-size:12px;color:var(--text-secondary)">${escapeHtml(tr.entryReason)} → ${escapeHtml(tr.exitReason)}</div>
                </div>
                <strong class="num ${cls}">${sign}${tr.pnlPct}%</strong>
              </div>
            `;
          })
          .join('')
      : '';
  } catch (err) {
    grid.innerHTML = `<div class="empty-msg" style="grid-column:1/-1">ทดสอบไม่สำเร็จ: ${escapeHtml(err.message)}</div>`;
  }
}

function drawBacktestEquity(bt) {
  const canvas = document.getElementById('bt-equity-canvas');
  if (!canvas || !bt?.curves?.dates?.length) return;
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(260, Math.floor(rect.width));
  const h = Math.max(150, Math.floor(rect.height));
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  const gridCol = isLight ? 'rgba(15,23,42,0.07)' : 'rgba(255,255,255,0.05)';
  const textCol = isLight ? '#64748b' : '#7d8999';

  const curves = bt.curves;
  const n = curves.dates.length;
  const pad = { top: 12, right: 56, bottom: 22, left: 8 };
  const plotW = w - pad.left - pad.right;
  const plotH = h - pad.top - pad.bottom;

  const allVals = [...curves.buyHold, ...curves.v2, ...curves.v3];
  const minV = Math.max(500, Math.min(...allVals) * 0.92);
  const maxV = Math.max(...allVals) * 1.06;
  const useLog = maxV / minV > 6;
  const mapY = (v) => (useLog ? Math.log10(Math.max(100, v)) : v);
  const yMin = mapY(minV);
  const yMax = mapY(maxV);

  const xFor = (i) => pad.left + (i / Math.max(1, n - 1)) * plotW;
  const yFor = (v) => pad.top + ((yMax - mapY(v)) / Math.max(0.0001, yMax - yMin)) * plotH;

  ctx.strokeStyle = gridCol;
  ctx.lineWidth = 1;
  ctx.font = '10px ui-monospace, monospace';
  ctx.fillStyle = textCol;
  ctx.textAlign = 'left';

  for (let g = 0; g <= 3; g += 1) {
    const y = pad.top + (g / 3) * plotH;
    const raw = useLog ? Math.pow(10, yMax - (g / 3) * (yMax - yMin)) : maxV - (g / 3) * (maxV - minV);
    ctx.beginPath();
    ctx.moveTo(pad.left, y);
    ctx.lineTo(w - pad.right, y);
    ctx.stroke();
    const lbl = raw >= 1e6 ? `$${(raw / 1e6).toFixed(1)}M` : `$${Math.round(raw / 1000)}K`;
    ctx.fillText(lbl, w - pad.right + 5, y + 3);
  }

  const step = Math.max(1, Math.floor(n / 4));
  for (let i = 0; i < n; i += step) {
    ctx.textAlign = i === 0 ? 'left' : 'center';
    ctx.fillText(curves.dates[i].slice(0, 7), xFor(i), h - 6);
  }

  const series = [
    { data: curves.buyHold, color: '#94a3b8', width: 1.5 },
    { data: curves.v2, color: '#f59e0b', width: 1.8 },
    { data: curves.v3, color: '#10b981', width: 2.2 },
  ];

  for (const s of series) {
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.width;
    ctx.beginPath();
    s.data.forEach((v, i) => {
      const x = xFor(i);
      const y = yFor(v);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }
}

window.addEventListener('resize', () => {
  if (lastBacktestData && !document.getElementById('dpane-backtest').classList.contains('hidden')) {
    drawBacktestEquity(lastBacktestData);
  }
});
