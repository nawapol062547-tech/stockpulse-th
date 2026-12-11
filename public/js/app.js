/* StockPulse TH Full-Stack Frontend Application (SQLite CRUD + SSE Real-Time Quotes & Alerts + TradingView Charts) */

const state = {
  market: 'ALL',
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
  lastTestedEndpoint: '/api/recommendations?market=ALL',
};

let chartCtrl = null;

// ---------- Formatting Helpers ----------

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
  if (diffMin < 60) return `${diffMin} นาทีที่แล้ว`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} ชั่วโมงที่แล้ว`;
  return `${Math.floor(diffHr / 24)} วันที่แล้ว`;
}

function formatClock(timestamp) {
  return new Date(timestamp || Date.now()).toLocaleTimeString('th-TH', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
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
  setTimeout(() => el.remove(), 4800);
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

// ---------- Market Overview Tape ----------

async function loadMarketOverview() {
  try {
    const res = await apiGet('/api/market-overview');
    const list = res.data || [];
    const container = document.getElementById('market-tape-list');
    if (!list.length) return;

    container.innerHTML = list
      .map((item) => {
        const cls = item.changePercent >= 0 ? 'positive' : 'negative';
        return `
          <div class="tape-item">
            <span class="tape-label">${escapeHtml(item.label)}</span>
            <span class="num">${Number(item.price).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
            <span class="num ${cls}">${formatSignedPercent(item.changePercent)}</span>
          </div>
        `;
      })
      .join('');
  } catch {
    // Keep existing tape
  }
}

// ---------- Daily Buy Recommendations & Scanner ----------

async function loadTrackedSymbols() {
  try {
    const res = await apiGet('/api/stocks?market=ALL');
    state.trackedSymbols = new Set((res.data || []).map((s) => s.symbol));
    updateAddScannerButton();
  } catch {
    // Non-fatal
  }
}

function updateAddScannerButton() {
  const btn = document.getElementById('btn-add-scanner');
  if (!state.activeSymbol || state.trackedSymbols.has(state.activeSymbol)) {
    btn.classList.add('hidden');
  } else {
    btn.classList.remove('hidden');
  }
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
  listEl.innerHTML = '<div class="loading-state">กำลังวิเคราะห์หุ้นไทยและสหรัฐจากราคาและข่าวจริง...</div>';

  try {
    const res = await apiGet(`/api/recommendations?market=${encodeURIComponent(state.market)}`);
    state.recommendations = res.data || [];

    document.getElementById('count-picks').textContent = state.recommendations.length;
    document.getElementById('picks-updated-at').textContent = `อัปเดตล่าสุด ${formatClock(res.updatedAt)} • ข้อมูลตลาดจริง + SQLite`;

    renderTopHighlights();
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
    listEl.innerHTML = `<div class="empty-state">โหลดข้อมูลไม่สำเร็จ: ${escapeHtml(err.message)}</div>`;
  }
}

function renderTopHighlights() {
  const strip = document.getElementById('top-highlights-strip');
  const top4 = state.recommendations.slice(0, 4);

  if (!top4.length) {
    strip.innerHTML = '<div class="empty-state">ไม่พบข้อมูลหุ้นในตลาดที่เลือก</div>';
    return;
  }

  strip.innerHTML = top4
    .map((item) => {
      const chgCls = item.changePercent >= 0 ? 'positive' : 'negative';
      const activeCls = item.symbol === state.activeSymbol ? 'active' : '';
      return `
        <button type="button" class="highlight-card ${activeCls}" data-select-symbol="${escapeHtml(item.symbol)}">
          <div class="hl-top">
            <span class="hl-symbol">${escapeHtml(item.displaySymbol)} <small class="muted-xs">${item.market === 'TH' ? 'SET' : 'US'}</small></span>
            <span class="hl-score num">${item.signalLabelTh} • ${item.score}</span>
          </div>
          <div class="hl-price-row">
            <strong class="num" data-live-price="${escapeHtml(item.symbol)}">${formatPrice(item.price, item.currency)}</strong>
            <span class="num ${chgCls}" data-live-chg="${escapeHtml(item.symbol)}">${formatSignedPercent(item.changePercent)}</span>
            <span class="num positive">เป้า ${formatPrice(item.tradePlan.targetPrice, item.currency)} (+${item.tradePlan.upsidePercent}%)</span>
          </div>
          <p class="hl-reason">${escapeHtml(item.headlineReason)}</p>
        </button>
      `;
    })
    .join('');

  strip.querySelectorAll('[data-select-symbol]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sym = btn.dataset.selectSymbol;
      const preloaded = state.recommendations.find((r) => r.symbol === sym);
      selectStock(sym, preloaded);
    });
  });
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
    listEl.innerHTML = '<div class="empty-state">ไม่มีหุ้นที่ตรงกับเงื่อนไขที่เลือก</div>';
    return;
  }

  listEl.innerHTML = filtered.map((item) => renderPickRowHtml(item)).join('');
  attachPickRowListeners(listEl);
}

function renderPickRowHtml(item) {
  const chgCls = item.changePercent >= 0 ? 'positive' : 'negative';
  const activeCls = item.symbol === state.activeSymbol ? 'active' : '';
  return `
    <button type="button" class="pick-row ${activeCls}" data-select-symbol="${escapeHtml(item.symbol)}">
      <div class="pick-row-top">
        <div class="pick-left">
          <span class="pick-sym">${escapeHtml(item.displaySymbol)}</span>
          <span class="pick-mkt">${item.market === 'TH' ? 'SET' : 'US'}</span>
        </div>
        <div class="pick-right">
          <span class="pick-price num" data-live-price="${escapeHtml(item.symbol)}">${formatPrice(item.price, item.currency)}</span>
          <span class="pick-chg num ${chgCls}" data-live-chg="${escapeHtml(item.symbol)}">${formatSignedPercent(item.changePercent)}</span>
        </div>
      </div>
      <div class="pick-row-mid">
        <span class="pick-name">${escapeHtml(item.name)}</span>
        <span class="pick-badges">
          <span class="mini-signal signal-${item.signal}">${escapeHtml(item.signalLabelTh)}</span>
          <span class="num muted-xs">${item.score}/100</span>
        </span>
      </div>
      <div class="pick-plan-line num">
        <span>โซนซื้อ ${formatPrice(item.tradePlan.entryLow, item.currency)}–${formatPrice(item.tradePlan.entryHigh, item.currency)}</span>
        <span class="positive">เป้า ${formatPrice(item.tradePlan.targetPrice, item.currency)} (+${item.tradePlan.upsidePercent}%)</span>
      </div>
      <p class="pick-reason">${escapeHtml(item.headlineReason)}</p>
    </button>
  `;
}

function attachPickRowListeners(container) {
  container.querySelectorAll('[data-select-symbol]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sym = btn.dataset.selectSymbol;
      const preloaded = state.recommendations.find((r) => r.symbol === sym);
      selectStock(sym, preloaded);
    });
  });
}

// ---------- Select Stock, Load Chart & Analysis ----------

async function selectStock(symbol, preloadedAnalysis = null) {
  state.activeSymbol = symbol;
  renderTopHighlights();
  renderPicksList();
  renderWatchlist();
  updateWatchlistStar();
  updateAddScannerButton();

  const aiContent = document.getElementById('ai-thesis-content');
  aiContent.classList.add('hidden');
  aiContent.textContent = '';
  document.getElementById('ai-provider-label').textContent = 'คลิกเพื่อสร้างบทวิเคราะห์สรุปจากข้อมูลและข่าวจริงล่าสุด';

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

  connectLiveStream();
}

async function loadChart(symbol, range) {
  const loader = document.getElementById('chart-loading');
  loader.classList.remove('hidden');

  try {
    const res = await apiGet(`/api/chart/${encodeURIComponent(symbol)}?range=${encodeURIComponent(range)}`);
    const chartData = res.data;
    updateStockHeroFromQuote(chartData);
    chartCtrl.render(chartData, state.activeAnalysis?.tradePlan || null);
  } catch (err) {
    loader.textContent = `โหลดกราฟไม่สำเร็จ: ${err.message}`;
    return;
  }

  loader.classList.add('hidden');
}

function updateStockHeroFromQuote(q, isLiveTick = false) {
  const priceEl = document.getElementById('active-price');
  const prevPrice = state.lastPrices[q.symbol];
  state.lastPrices[q.symbol] = q.price;

  document.getElementById('active-symbol').textContent = q.displaySymbol || q.symbol;
  document.getElementById('active-market-tag').textContent = q.exchange || (q.market === 'TH' ? 'SET' : 'US');
  document.getElementById('active-sector-tag').textContent = q.sector || 'หุ้นสามัญ';
  document.getElementById('active-name').textContent =
    q.nameEn && q.nameEn !== q.name ? `${q.name} (${q.nameEn})` : q.name;

  priceEl.textContent = formatPrice(q.price, q.currency);
  if (isLiveTick && Number.isFinite(prevPrice) && prevPrice !== q.price) {
    priceEl.classList.remove('flash-up', 'flash-down');
    void priceEl.offsetWidth;
    priceEl.classList.add(q.price > prevPrice ? 'flash-up' : 'flash-down');
  }

  const chgEl = document.getElementById('active-change');
  const sign = q.change >= 0 ? '+' : '';
  chgEl.textContent = `${sign}${Number(q.change).toFixed(2)} (${formatSignedPercent(q.changePercent)})`;
  chgEl.className = `price-change num ${q.change >= 0 ? 'positive' : 'negative'}`;

  document.getElementById('active-day-range').textContent = `ช่วงวันนี้: ${formatPrice(q.dayLow, q.currency)} – ${formatPrice(q.dayHigh, q.currency)}`;
  document.getElementById('active-volume').textContent = `วอลุ่ม: ${formatNumber(q.volume)}`;
  document.getElementById('active-updated-time').textContent = `อัปเดตสด: ${formatClock(q.updatedAt || Date.now())}`;
}

function renderAnalysis(a) {
  updateStockHeroFromQuote(a);

  const badge = document.getElementById('active-signal-badge');
  badge.textContent = a.signalLabelTh;
  badge.className = `signal-badge signal-${a.signal}`;

  document.getElementById('active-score').textContent = `${a.score}/100`;
  document.getElementById('analysis-subtitle').textContent = `${a.displaySymbol} • ${a.sector} • วิเคราะห์จากราคาจริงและข่าว ${a.newsSummary.total} รายการ`;

  const tp = a.tradePlan;
  document.getElementById('plan-entry-zone').textContent = `${formatPrice(tp.entryLow, a.currency)} – ${formatPrice(tp.entryHigh, a.currency)}`;
  document.getElementById('plan-target-price').textContent = formatPrice(tp.targetPrice, a.currency);
  document.getElementById('plan-upside').textContent = `Upside +${tp.upsidePercent}% จากราคาปัจจุบัน`;
  document.getElementById('plan-stop-loss').textContent = formatPrice(tp.stopLoss, a.currency);
  document.getElementById('plan-downside').textContent = `ความเสี่ยง ${tp.downsidePercent}%`;
  document.getElementById('plan-rr').textContent = `1 : ${tp.riskReward}`;

  const toneText =
    a.newsSummary.positive > a.newsSummary.negative
      ? `ข่าวบวกนำ (${a.newsSummary.positive} บวก / ${a.newsSummary.negative} ลบ)`
      : a.newsSummary.negative > a.newsSummary.positive
        ? `ข่าวลบกดดัน (${a.newsSummary.negative} ลบ / ${a.newsSummary.positive} บวก)`
        : `ข่าวทรงตัว (${a.newsSummary.total} ข่าวล่าสุด)`;
  document.getElementById('plan-news-tone').textContent = toneText;

  const sb = a.scoreBreakdown;
  document.getElementById('score-trend').textContent = `${sb.trend}/30`;
  document.getElementById('bar-trend').style.width = `${(sb.trend / 30) * 100}%`;
  document.getElementById('score-momentum').textContent = `${sb.momentum}/25`;
  document.getElementById('bar-momentum').style.width = `${(sb.momentum / 25) * 100}%`;
  document.getElementById('score-structure').textContent = `${sb.structure}/20`;
  document.getElementById('bar-structure').style.width = `${(sb.structure / 20) * 100}%`;
  document.getElementById('score-news').textContent = `${sb.news}/25`;
  document.getElementById('bar-news').style.width = `${(sb.news / 25) * 100}%`;

  document.getElementById('reasons-list').innerHTML =
    (a.reasons || []).map((r) => `<li>${escapeHtml(r)}</li>`).join('') || '<li class="muted">ยังไม่มีสัญญาณบวกที่ชัดเจน</li>';

  document.getElementById('risks-list').innerHTML = (a.risks || []).map((r) => `<li>${escapeHtml(r)}</li>`).join('');

  const t = a.technicals;
  document.getElementById('tech-ema20').textContent = formatPrice(t.ema20, a.currency);
  document.getElementById('tech-ema50').textContent = formatPrice(t.ema50, a.currency);
  const rsiEl = document.getElementById('tech-rsi');
  rsiEl.textContent = t.rsi14.toFixed(1);
  rsiEl.className = `num ${t.rsi14 >= 70 ? 'negative' : t.rsi14 <= 35 ? 'positive' : ''}`;
  document.getElementById('tech-macd').textContent = `${t.macd >= 0 ? '+' : ''}${t.macd.toFixed(2)}`;
  document.getElementById('tech-vol-ratio').textContent = `${t.volumeRatio.toFixed(2)}x`;
  document.getElementById('tech-sr').textContent = `${formatPrice(t.support20, a.currency)} / ${formatPrice(t.resistance20, a.currency)}`;

  document.getElementById('stock-news-symbol').textContent = a.displaySymbol;
  const stockNewsEl = document.getElementById('stock-news-list');
  const items = a.newsSummary.items || [];
  stockNewsEl.innerHTML = items.length
    ? items.map(renderNewsCardHtml).join('')
    : '<p class="muted">ยังไม่พบข่าวล่าสุดเฉพาะหุ้นตัวนี้</p>';
}

async function generateAiThesis() {
  if (!state.activeSymbol) return;
  const btn = document.getElementById('btn-generate-ai');
  const contentEl = document.getElementById('ai-thesis-content');
  const providerEl = document.getElementById('ai-provider-label');

  btn.disabled = true;
  btn.textContent = 'กำลังวิเคราะห์...';

  try {
    const res = await apiGet(`/api/analyze/${encodeURIComponent(state.activeSymbol)}?ai=1`);
    const thesis = res.data.aiThesis;
    if (thesis) {
      providerEl.textContent = `แหล่งวิเคราะห์: ${thesis.provider}`;
      contentEl.textContent = thesis.text;
      contentEl.classList.remove('hidden');
    }
  } catch (err) {
    providerEl.textContent = `เกิดข้อผิดพลาด: ${err.message}`;
  } finally {
    btn.disabled = false;
    btn.textContent = 'วิเคราะห์เจาะลึก';
  }
}

// ---------- Market News Feed ----------

async function loadMarketNews() {
  const feedEl = document.getElementById('market-news-list');
  feedEl.innerHTML = '<div class="loading-state">กำลังโหลดข่าวหุ้นล่าสุด...</div>';

  try {
    const res = await apiGet(`/api/news?market=${encodeURIComponent(state.market)}&limit=30`);
    state.marketNews = res.data || [];
    document.getElementById('count-news').textContent = state.marketNews.length;
    renderMarketNews();
  } catch (err) {
    feedEl.innerHTML = `<div class="empty-state">โหลดข่าวไม่สำเร็จ: ${escapeHtml(err.message)}</div>`;
  }
}

function renderMarketNews() {
  const filter = document.getElementById('news-sentiment-filter').value;
  const feedEl = document.getElementById('market-news-list');
  const filtered = filter === 'ALL' ? state.marketNews : state.marketNews.filter((n) => n.sentiment === filter);

  feedEl.innerHTML = filtered.length
    ? filtered.map(renderNewsCardHtml).join('')
    : '<div class="empty-state">ไม่มีข่าวที่ตรงกับตัวกรอง</div>';
}

function renderNewsCardHtml(item) {
  const tickersHtml = (item.relatedSymbols || [])
    .slice(0, 4)
    .map((t) => `<span class="ticker-chip">${escapeHtml(t.replace(/\.BK$/i, ''))}</span>`)
    .join('');

  return `
    <a class="news-card" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">
      <div class="news-meta">
        <span>${escapeHtml(item.source)} • ${formatTimeAgo(item.publishedAt)}</span>
        <span class="sentiment-tag sentiment-${escapeHtml(item.sentiment)}">${escapeHtml(item.sentimentLabelTh)}</span>
      </div>
      <p class="news-title">${escapeHtml(item.title)}</p>
      ${tickersHtml ? `<div class="news-tickers">${tickersHtml}</div>` : ''}
    </a>
  `;
}

// ---------- SQLite Synced Watchlist ----------

async function loadWatchlist() {
  try {
    const res = await apiGet('/api/watchlist');
    state.watchlist = (res.data || []).map((w) => w.symbol);
    updateWatchlistStar();
    renderWatchlist();
  } catch {
    // Non-fatal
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
    showToast(saved ? `ลบ ${state.activeSymbol} ออกจาก Watchlist แล้ว` : `บันทึก ${state.activeSymbol} ลง Watchlist (SQLite) แล้ว`);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderWatchlist() {
  const el = document.getElementById('watchlist-list');
  document.getElementById('count-watchlist').textContent = state.watchlist.length;

  if (!state.watchlist.length) {
    el.innerHTML = '<div class="empty-state">ยังไม่มีหุ้นใน Watchlist</div>';
    return;
  }

  el.innerHTML = state.watchlist
    .map((sym) => {
      const found = state.recommendations.find((r) => r.symbol === sym);
      if (found) return renderPickRowHtml(found);
      return `
        <button type="button" class="pick-row ${sym === state.activeSymbol ? 'active' : ''}" data-select-symbol="${escapeHtml(sym)}">
          <div class="pick-row-top">
            <div class="pick-left">
              <span class="pick-sym">${escapeHtml(sym.replace(/\.BK$/i, ''))}</span>
              <span class="pick-mkt">${sym.endsWith('.BK') ? 'SET' : 'US'}</span>
            </div>
            <span class="muted-xs">คลิกเพื่อวิเคราะห์</span>
          </div>
        </button>
      `;
    })
    .join('');

  attachPickRowListeners(el);
}

// ---------- SQLite Portfolio & Real-Time Alerts ----------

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
    // Non-fatal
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
    el.innerHTML = '<div class="empty-state">ยังไม่มีรายการในพอร์ต กด “+ บันทึกเข้าพอร์ต” เพื่อติดตามกำไร/ขาดทุน Real-Time</div>';
    return;
  }

  el.innerHTML = state.portfolio
    .map((p) => {
      const cls = p.pnl >= 0 ? 'positive' : 'negative';
      const sign = p.pnl >= 0 ? '+' : '';
      return `
        <div class="pf-row">
          <div class="pf-row-top">
            <button type="button" class="btn-ghost-sm num" data-jump-sym="${escapeHtml(p.symbol)}">${escapeHtml(p.displaySymbol)} × ${p.shares}</button>
            <div class="num ${cls}" style="font-weight:600;font-size:13px;">${sign}${formatPrice(p.pnl, p.currency)} (${sign}${p.pnlPercent}%)</div>
          </div>
          <div class="pf-row-meta num">
            <span>ทุน ${formatPrice(p.avgCost, p.currency)} → สด ${formatPrice(p.currentPrice, p.currency)}</span>
            <button type="button" class="btn-del-xs" data-del-pos="${p.id}">ลบ</button>
          </div>
          ${p.note ? `<div class="muted-xs">${escapeHtml(p.note)}</div>` : ''}
        </div>
      `;
    })
    .join('');

  el.querySelectorAll('[data-jump-sym]').forEach((b) =>
    b.addEventListener('click', () => selectStock(b.dataset.jumpSym))
  );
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
    el.innerHTML = '<div class="empty-state">ยังไม่มีการตั้งเตือนราคา</div>';
    return;
  }

  el.innerHTML = state.alerts
    .map((a) => {
      const cur = a.symbol.endsWith('.BK') ? 'THB' : 'USD';
      const condText = a.condition === 'BELOW' ? '≤ โซนซื้อ' : '≥ เป้าหมาย';
      const statusCls = a.status === 'TRIGGERED' ? 'sentiment-positive' : 'sentiment-neutral';
      const statusText = a.status === 'TRIGGERED' ? `ถึงเป้าแล้ว (${formatPrice(a.triggeredPrice, cur)})` : 'กำลังเฝ้าราคา';
      return `
        <div class="alert-row">
          <div class="alert-row-top">
            <strong class="num">${escapeHtml(a.symbol.replace(/\.BK$/i, ''))} ${condText} ${formatPrice(a.targetPrice, cur)}</strong>
            <span class="sentiment-tag ${statusCls}">${statusText}</span>
          </div>
          <div class="alert-row-meta">
            <span>${escapeHtml(a.note || 'แจ้งเตือนราคาอัตโนมัติ')}</span>
            <button type="button" class="btn-del-xs" data-del-alert="${a.id}">ลบ</button>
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
  document.getElementById('pf-note').value = a ? `สัญญาณ ${a.signalLabelTh} (${a.score}/100)` : '';
  document.getElementById('pf-form-msg').textContent = '';
  document.getElementById('portfolio-modal').classList.remove('hidden');
}

// ---------- Real-Time SSE Price & Alert Streaming ----------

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
    txt.textContent = 'สตรีมราคาสด';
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
          el.className = `pick-chg num ${q.changePercent >= 0 ? 'positive' : 'negative'}`;
        });

        if (q.symbol === state.activeSymbol) {
          updateStockHeroFromQuote(q, true);
          chartCtrl?.updateLiveQuote(q);
        }
      }
      txt.textContent = `สด ${formatClock(payload.timestamp)}`;
    } catch {
      // Ignore malformed chunk
    }
  });

  es.addEventListener('alerts', (event) => {
    try {
      const payload = JSON.parse(event.data);
      for (const hit of payload.alerts || []) {
        const cur = hit.symbol.endsWith('.BK') ? 'THB' : 'USD';
        showToast(
          `แจ้งเตือนราคา! ${hit.symbol} แตะ ${formatPrice(hit.triggeredPrice, cur)} (${hit.note || hit.condition})`,
          'alert'
        );
      }
      loadPortfolioAndAlerts();
    } catch {
      // Ignore
    }
  });

  es.onerror = () => {
    dot.classList.add('offline');
    txt.textContent = 'กำลังเชื่อมต่อใหม่...';
  };
}

// ---------- Search Autocomplete ----------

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
        if (!items.length) {
          dropdown.innerHTML = '<div class="empty-state">ไม่พบหุ้นที่ค้นหา (สำหรับหุ้นไทยลองเติม .BK เช่น SCB.BK)</div>';
        } else {
          dropdown.innerHTML = items
            .map(
              (item) => `
              <div class="search-item" data-search-sym="${escapeHtml(item.symbol)}" role="option">
                <div>
                  <div class="search-item-sym">${escapeHtml(item.symbol)}</div>
                  <div class="search-item-name">${escapeHtml(item.name)}</div>
                </div>
                <span class="pick-mkt">${escapeHtml(item.exchange || item.market)}</span>
              </div>
            `
            )
            .join('');

          dropdown.querySelectorAll('[data-search-sym]').forEach((el) => {
            el.addEventListener('click', () => {
              const sym = el.dataset.searchSym;
              input.value = '';
              dropdown.classList.add('hidden');
              selectStock(sym);
            });
          });
        }
        dropdown.classList.remove('hidden');
      } catch {
        dropdown.classList.add('hidden');
      }
    }, 280);
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search-wrapper')) dropdown.classList.add('hidden');
  });
}

// ---------- API Explorer & Settings Modal ----------

async function openApiModal() {
  const modal = document.getElementById('api-modal');
  modal.classList.remove('hidden');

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
  const el = document.getElementById('db-stats-strip');
  if (!dbStats) return;
  el.innerHTML = `
    <div class="db-stat-box"><span>หุ้นในเครื่องสแกน (SQLite)</span><strong class="num">${dbStats.trackedStocks} ตัว</strong></div>
    <div class="db-stat-box"><span>พอร์ต / แจ้งเตือน</span><strong class="num">${dbStats.portfolioPositions} / ${dbStats.activeAlerts} รายการ</strong></div>
    <div class="db-stat-box"><span>ประวัติวิเคราะห์ที่บันทึก</span><strong class="num">${dbStats.historySnapshots} รายการ</strong></div>
  `;
}

function renderApiEndpoints() {
  const listEl = document.getElementById('api-endpoint-list');
  listEl.innerHTML = state.endpoints
    .map(
      (ep) => `
      <div class="endpoint-item">
        <div class="ep-info">
          <div class="ep-path-row">
            <span class="http-badge">${escapeHtml(ep.method)}</span>
            <code class="ep-path">${escapeHtml(ep.path)}</code>
          </div>
          <p class="ep-desc">${escapeHtml(ep.description)}</p>
        </div>
        <button type="button" class="btn-outline" data-test-endpoint="${escapeHtml(ep.path)}">ทดสอบ</button>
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
  const urlLabel = document.getElementById('api-preview-url');
  const outEl = document.getElementById('api-json-output');
  urlLabel.textContent = `GET ${window.location.origin}${epPath}`;

  if (epPath.startsWith('/api/stream')) {
    outEl.textContent =
      'SSE Stream Endpoint (text/event-stream)\nตัวอย่างการใช้งานใน JavaScript:\n\n' +
      `const es = new EventSource('${window.location.origin}${epPath}');\n` +
      "es.addEventListener('quotes', (e) => console.log(JSON.parse(e.data)));\n" +
      "es.addEventListener('alerts', (e) => console.log('ALERT:', JSON.parse(e.data)));";
    return;
  }

  outEl.textContent = 'กำลังเรียก API...';
  try {
    const res = await fetch(epPath);
    const json = await res.json();
    const formatted = JSON.stringify(json, null, 2);
    outEl.textContent = formatted.length > 5000 ? `${formatted.slice(0, 5000)}\n... (ตัดบางส่วนเพื่อความกระชับ)` : formatted;
  } catch (err) {
    outEl.textContent = `Error: ${err.message}`;
  }
}

function renderProviderStatus(cfg) {
  const grid = document.getElementById('provider-status-grid');
  const providers = cfg?.providers || {};
  const entries = [
    { label: providers.yahooFinance?.label || 'Yahoo Finance', active: true, badge: 'ใช้งานอยู่ (ฟรี)' },
    { label: providers.googleNewsRss?.label || 'Google News RSS', active: true, badge: 'ใช้งานอยู่ (ฟรี)' },
    {
      label: providers.finnhub?.label || 'Finnhub API',
      active: Boolean(providers.finnhub?.configured),
      badge: providers.finnhub?.configured ? `เชื่อมต่อแล้ว (${providers.finnhub.masked})` : 'ยังไม่ใส่คีย์ (เสริม)',
    },
    {
      label: providers.gemini?.label || 'Gemini API',
      active: Boolean(providers.gemini?.configured),
      badge: providers.gemini?.configured ? `เชื่อมต่อแล้ว (${providers.gemini.masked})` : 'ยังไม่ใส่คีย์ (เสริม)',
    },
    {
      label: providers.openai?.label || 'OpenAI API',
      active: Boolean(providers.openai?.configured),
      badge: providers.openai?.configured ? `เชื่อมต่อแล้ว (${providers.openai.masked})` : 'ยังไม่ใส่คีย์ (เสริม)',
    },
  ];

  grid.innerHTML = entries
    .map(
      (item) => `
      <div class="provider-card">
        <span>${escapeHtml(item.label)}</span>
        <span class="status-tag ${item.active ? 'status-active' : 'status-optional'}">${escapeHtml(item.badge)}</span>
      </div>
    `
    )
    .join('');
}

// ---------- Theme Management ----------

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('stockpulse_theme', theme);
  document.getElementById('theme-icon-sun').classList.toggle('hidden', theme !== 'dark');
  document.getElementById('theme-icon-moon').classList.toggle('hidden', theme === 'dark');
  chartCtrl?.applyTheme(theme);
}

// ---------- Event Wiring & Boot ----------

function initEvents() {
  document.querySelectorAll('#market-switcher .seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#market-switcher .seg-btn').forEach((b) => b.classList.remove('active'));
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

  document.querySelectorAll('#chart-type-group .mini-seg').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#chart-type-group .mini-seg').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      chartCtrl.setChartType(btn.dataset.type);
    });
  });

  document.getElementById('toggle-ema').addEventListener('change', (e) => chartCtrl.setShowEma(e.target.checked));
  document.getElementById('toggle-bb').addEventListener('change', (e) => chartCtrl.setShowBollinger(e.target.checked));
  document.getElementById('toggle-levels').addEventListener('change', (e) => chartCtrl.setShowLevels(e.target.checked));
  document.getElementById('toggle-rsi').addEventListener('change', (e) => {
    document.getElementById('rsi-wrapper').classList.toggle('hidden', !e.target.checked);
  });
  document.getElementById('toggle-macd').addEventListener('change', (e) => {
    document.getElementById('macd-wrapper').classList.toggle('hidden', !e.target.checked);
    if (e.target.checked && chartCtrl?.lastChartData) {
      setTimeout(() => {
        chartCtrl.render(chartCtrl.lastChartData, chartCtrl.lastTradePlan);
      }, 30);
    }
  });

  document.getElementById('btn-toggle-watchlist').addEventListener('click', toggleWatchlist);
  document.getElementById('btn-add-scanner').addEventListener('click', addCurrentStockToScanner);
  document.getElementById('btn-generate-ai').addEventListener('click', generateAiThesis);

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

  document.getElementById('picks-signal-filter').addEventListener('change', renderPicksList);
  document.getElementById('news-sentiment-filter').addEventListener('change', renderMarketNews);
  document.getElementById('btn-refresh-picks').addEventListener('click', loadRecommendations);
  document.getElementById('btn-refresh-news').addEventListener('click', loadMarketNews);

  // Portfolio & Alert modals
  document.getElementById('btn-open-alert-modal').addEventListener('click', openAlertModal);
  document.getElementById('btn-rail-add-alert').addEventListener('click', openAlertModal);
  document.getElementById('btn-close-alert').addEventListener('click', () => document.getElementById('alert-modal').classList.add('hidden'));
  document.getElementById('alert-modal').addEventListener('click', (e) => {
    if (e.target.id === 'alert-modal') e.target.classList.add('hidden');
  });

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
      showToast('สร้างการแจ้งเตือนราคา (SQLite) แล้ว');
      loadPortfolioAndAlerts();
      connectLiveStream();
    } catch (err) {
      document.getElementById('alert-form-msg').textContent = err.message;
    }
  });

  document.getElementById('btn-open-portfolio-modal').addEventListener('click', openPortfolioModal);
  document.getElementById('btn-rail-add-pos').addEventListener('click', openPortfolioModal);
  document.getElementById('btn-close-portfolio').addEventListener('click', () => document.getElementById('portfolio-modal').classList.add('hidden'));
  document.getElementById('portfolio-modal').addEventListener('click', (e) => {
    if (e.target.id === 'portfolio-modal') e.target.classList.add('hidden');
  });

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
      showToast('บันทึกการซื้อเข้าพอร์ต (SQLite) เรียบร้อย');
      loadPortfolioAndAlerts();
    } catch (err) {
      document.getElementById('pf-form-msg').textContent = err.message;
    }
  });

  // Theme toggle
  document.getElementById('btn-theme-toggle').addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    applyTheme(cur === 'dark' ? 'light' : 'dark');
  });

  // API modal
  document.getElementById('btn-open-api').addEventListener('click', openApiModal);
  document.getElementById('btn-close-api').addEventListener('click', () => document.getElementById('api-modal').classList.add('hidden'));
  document.getElementById('api-modal').addEventListener('click', (e) => {
    if (e.target.id === 'api-modal') e.target.classList.add('hidden');
  });

  document.querySelectorAll('.modal-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const target = tab.dataset.modalTab;
      document.querySelectorAll('.modal-tab').forEach((t) => t.classList.toggle('active', t === tab));
      document.getElementById('mpane-endpoints').classList.toggle('hidden', target !== 'endpoints');
      document.getElementById('mpane-keys').classList.toggle('hidden', target !== 'keys');
    });
  });

  document.getElementById('btn-copy-curl').addEventListener('click', () => {
    const cmd = `curl -s "${window.location.origin}${state.lastTestedEndpoint}" | jq`;
    navigator.clipboard?.writeText(cmd);
    const btn = document.getElementById('btn-copy-curl');
    btn.textContent = 'คัดลอกแล้ว ✓';
    setTimeout(() => (btn.textContent = 'คัดลอก curl'), 1500);
  });

  document.getElementById('api-keys-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const msgEl = document.getElementById('keys-save-msg');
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
      msgEl.textContent = json.message;
      renderProviderStatus(json.data);
      connectLiveStream();
    } catch (err) {
      msgEl.textContent = err.message;
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  chartCtrl = new window.StockChartController(
    document.getElementById('main-chart-container'),
    document.getElementById('rsi-chart-container'),
    document.getElementById('macd-chart-container')
  );

  const savedTheme = localStorage.getItem('stockpulse_theme') || 'dark';
  applyTheme(savedTheme);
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
