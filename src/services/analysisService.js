const { runtimeConfig, cache } = require('../config');
const db = require('../db/database');
const { fetchChartData } = require('./marketService');
const { fetchSymbolNews } = require('./newsService');

// ---------- Technical Indicator Calculations ----------

function calcEMA(values, period) {
  const result = new Array(values.length).fill(null);
  if (values.length < period) return result;
  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i += 1) sum += values[i];
  let prev = sum / period;
  result[period - 1] = prev;
  for (let i = period; i < values.length; i += 1) {
    prev = values[i] * k + prev * (1 - k);
    result[i] = prev;
  }
  return result;
}

function calcRSI(closes, period = 14) {
  const result = new Array(closes.length).fill(null);
  if (closes.length <= period) return result;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i += 1) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum += Math.abs(diff);
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  result[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < closes.length; i += 1) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    result[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return result;
}

function calcMACD(closes) {
  const ema12 = calcEMA(closes, 12);
  const ema26 = calcEMA(closes, 26);
  const macdLine = closes.map((_, i) =>
    ema12[i] != null && ema26[i] != null ? ema12[i] - ema26[i] : null
  );

  const validMacd = [];
  const validIndices = [];
  macdLine.forEach((v, i) => {
    if (v != null) {
      validMacd.push(v);
      validIndices.push(i);
    }
  });

  const signalValid = calcEMA(validMacd, 9);
  const signalLine = new Array(closes.length).fill(null);
  const histogram = new Array(closes.length).fill(null);

  signalValid.forEach((sig, idx) => {
    if (sig != null) {
      const origIdx = validIndices[idx];
      signalLine[origIdx] = sig;
      histogram[origIdx] = macdLine[origIdx] - sig;
    }
  });

  return { macdLine, signalLine, histogram };
}

function calcBollinger(closes, period = 20, mult = 2) {
  if (closes.length < period) return null;
  const slice = closes.slice(-period);
  const mean = slice.reduce((a, b) => a + b, 0) / period;
  const variance = slice.reduce((acc, v) => acc + (v - mean) ** 2, 0) / period;
  const std = Math.sqrt(variance);
  const upper = mean + mult * std;
  const lower = mean - mult * std;
  const latest = closes[closes.length - 1];
  const percentB = upper !== lower ? (latest - lower) / (upper - lower) : 0.5;
  return {
    upper: Number(upper.toFixed(2)),
    middle: Number(mean.toFixed(2)),
    lower: Number(lower.toFixed(2)),
    percentB: Number(percentB.toFixed(2)),
  };
}

function calcATRSeries(candles, period = 14) {
  const out = new Array(candles.length).fill(null);
  if (candles.length <= period) return out;
  const trs = new Array(candles.length).fill(0);
  for (let i = 1; i < candles.length; i += 1) {
    const cur = candles[i];
    const prevClose = candles[i - 1].close;
    trs[i] = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prevClose),
      Math.abs(cur.low - prevClose)
    );
  }
  let sum = 0;
  for (let i = 1; i <= period; i += 1) sum += trs[i];
  let prev = sum / period;
  out[period] = prev;
  for (let i = period + 1; i < candles.length; i += 1) {
    prev = (prev * (period - 1) + trs[i]) / period;
    out[i] = prev;
  }
  return out;
}

function calcATR(candles, period = 14) {
  const series = calcATRSeries(candles, period);
  for (let i = series.length - 1; i >= 0; i -= 1) {
    if (series[i] != null) return series[i];
  }
  if (candles.length < 2) return 0;
  let sum = 0;
  for (let i = 1; i < candles.length; i += 1) {
    sum += Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - candles[i - 1].close),
      Math.abs(candles[i].low - candles[i - 1].close)
    );
  }
  return sum / (candles.length - 1);
}

function computeIndicatorSeries(candles) {
  const closes = candles.map((c) => c.close);
  const ema20Arr = calcEMA(closes, 20);
  const ema50Arr = calcEMA(closes, 50);
  const ema200Arr = calcEMA(closes, 200);
  const rsiArr = calcRSI(closes, 14);
  const atrArr = calcATRSeries(candles, 14);
  const { macdLine: macdArr, signalLine: sigArr, histogram: histArr } = calcMACD(closes);

  const ema20 = [];
  const ema50 = [];
  const ema200 = [];
  const rsi14 = [];
  const bbUpper = [];
  const bbLower = [];
  const macdLine = [];
  const macdSignal = [];
  const macdHistogram = [];
  const chandelierStop = [];

  for (let i = 0; i < candles.length; i += 1) {
    const time = candles[i].time;
    if (ema20Arr[i] != null) ema20.push({ time, value: Number(ema20Arr[i].toFixed(4)) });
    if (ema50Arr[i] != null) ema50.push({ time, value: Number(ema50Arr[i].toFixed(4)) });
    if (ema200Arr[i] != null) ema200.push({ time, value: Number(ema200Arr[i].toFixed(4)) });
    if (rsiArr[i] != null) rsi14.push({ time, value: Number(rsiArr[i].toFixed(2)) });

    // Rolling 22-bar Chandelier ATR Trailing Stop (adaptive 3.5x in uptrend, 2.5x below EMA50)
    if (i >= 14 && atrArr[i] != null) {
      const lookStart = Math.max(0, i - 21);
      let hh = -Infinity;
      for (let j = lookStart; j <= i; j += 1) {
        if (candles[j].high > hh) hh = candles[j].high;
      }
      const mult = ema50Arr[i] != null && candles[i].close < ema50Arr[i] ? 2.5 : 3.5;
      const stopVal = Math.max(0.01, hh - atrArr[i] * mult);
      chandelierStop.push({ time, value: Number(stopVal.toFixed(4)) });
    }

    if (i >= 19) {
      const slice = closes.slice(i - 19, i + 1);
      const mean = slice.reduce((a, b) => a + b, 0) / 20;
      const variance = slice.reduce((acc, v) => acc + (v - mean) ** 2, 0) / 20;
      const std = Math.sqrt(variance);
      bbUpper.push({ time, value: Number((mean + 2 * std).toFixed(4)) });
      bbLower.push({ time, value: Number((mean - 2 * std).toFixed(4)) });
    }

    if (macdArr[i] != null) macdLine.push({ time, value: Number(macdArr[i].toFixed(4)) });
    if (sigArr[i] != null) macdSignal.push({ time, value: Number(sigArr[i].toFixed(4)) });
    if (histArr[i] != null) {
      macdHistogram.push({
        time,
        value: Number(histArr[i].toFixed(4)),
        color: histArr[i] >= 0 ? 'rgba(16, 185, 129, 0.55)' : 'rgba(239, 68, 68, 0.55)',
      });
    }
  }

  return { ema20, ema50, ema200, rsi14, bbUpper, bbLower, macdLine, macdSignal, macdHistogram, chandelierStop };
}

function roundPrice(value, currency) {
  if (!Number.isFinite(value)) return 0;
  if (currency === 'THB') {
    if (value < 2) return Number(value.toFixed(2));
    if (value < 10) return Number((Math.round(value * 20) / 20).toFixed(2));
    if (value < 25) return Number((Math.round(value * 10) / 10).toFixed(2));
    if (value < 100) return Number((Math.round(value * 4) / 4).toFixed(2));
    return Number((Math.round(value * 2) / 2).toFixed(2));
  }
  return Number(value.toFixed(2));
}

function formatCurrency(value, currency) {
  const prefix = currency === 'THB' ? '฿' : '$';
  return `${prefix}${Number(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

// ---------- Multi-Factor Technical + News Analysis (v3: EMA200 Regime + ATR Trailing + Volume Candle) ----------

async function analyzeStock(symbol, { includeAi = false } = {}) {
  const cleanSymbol = String(symbol || '').trim().toUpperCase();
  const cacheKey = `analysis:${cleanSymbol}`;
  const cached = !includeAi ? cache.get(cacheKey) : null;
  if (cached) return cached;

  // Fetch 1y daily bars (~250 bars) so EMA 200 macro regime is always computed on real data
  const [chart, news] = await Promise.all([
    fetchChartData(cleanSymbol, '1y', '1d'),
    fetchSymbolNews(cleanSymbol, 10),
  ]);

  const candles = chart.candles;
  if (!candles.length) {
    throw new Error(`ไม่มีข้อมูลแท่งเทียนสำหรับ ${cleanSymbol}`);
  }

  const closes = candles.map((c) => c.close);
  const volumes = candles.map((c) => c.volume);
  const lastIdx = closes.length - 1;
  const price = chart.price || closes[lastIdx];

  const ema20Arr = calcEMA(closes, 20);
  const ema50Arr = calcEMA(closes, 50);
  const ema200Arr = calcEMA(closes, Math.min(200, Math.max(50, closes.length - 5)));
  const rsiArr = calcRSI(closes, 14);
  const { macdLine, signalLine, histogram } = calcMACD(closes);
  const bollinger = calcBollinger(closes, 20, 2);
  const atr = calcATR(candles, 14) || price * 0.02;

  const ema20 = ema20Arr[lastIdx] ?? price;
  const ema50 = ema50Arr[lastIdx] ?? ema20;
  const ema200 = ema200Arr[lastIdx] ?? ema50;
  const rsi14 = rsiArr[lastIdx] ?? 50;
  const macdVal = macdLine[lastIdx] ?? 0;
  const signalVal = signalLine[lastIdx] ?? 0;
  const histVal = histogram[lastIdx] ?? 0;
  const prevHistVal = histogram[lastIdx - 1] ?? histVal;

  const inBullRegime = price > ema200;
  const regime = inBullRegime ? 'BULL' : 'BEAR';
  const regimeLabelTh = inBullRegime ? 'ขาขึ้นใหญ่ (> EMA 200)' : 'ขาลงใหญ่ (< EMA 200)';

  const recent20 = candles.slice(-20);
  const support20 = Math.min(...recent20.map((c) => c.low));
  const resistance20 = Math.max(...recent20.map((c) => c.high));
  const highest22 = Math.max(...candles.slice(-22).map((c) => c.high));

  const avgVol20 = volumes.slice(-21, -1).reduce((a, b) => a + b, 0) / Math.max(1, volumes.slice(-21, -1).length);
  const latestVol = chart.volume || volumes[lastIdx] || avgVol20;
  const volumeRatio = avgVol20 > 0 ? latestVol / avgVol20 : 1;

  const price20Ago = closes[Math.max(0, lastIdx - 20)];
  const momentum20d = price20Ago > 0 ? ((price - price20Ago) / price20Ago) * 100 : 0;

  // Check latest 2 bars for high-accuracy candlestick patterns
  const latestCandlePat = detectCandlestickPattern(candles, lastIdx) || detectCandlestickPattern(candles, lastIdx - 1);

  // News sentiment summary
  const positiveNews = news.filter((n) => n.sentiment === 'positive');
  const negativeNews = news.filter((n) => n.sentiment === 'negative');
  const avgNewsScore = news.length
    ? news.reduce((acc, n) => acc + n.sentimentScore, 0) / news.length
    : 0;

  // --- Scoring Components (Total 0 - 100) ---
  // 1. Trend + Macro EMA 200 Regime (0 - 30)
  let trendScore = 13;
  if (inBullRegime) trendScore += 6;
  else trendScore -= 6;
  if (price > ema20) trendScore += 5;
  else trendScore -= 4;
  if (price > ema50) trendScore += 4;
  else trendScore -= 3;
  if (ema20 > ema50) trendScore += 2;
  else trendScore -= 2;
  trendScore = Math.max(0, Math.min(30, trendScore));

  // 2. Momentum (0 - 25)
  let momentumScore = 12;
  if (rsi14 >= 42 && rsi14 <= 68) momentumScore += 7;
  else if (rsi14 < 35) momentumScore += 6;
  else if (rsi14 > 76) momentumScore -= 6;
  else if (rsi14 < 42) momentumScore -= 1;

  if (macdVal > signalVal) momentumScore += 4;
  else momentumScore -= 3;
  if (histVal > prevHistVal) momentumScore += 2;
  else momentumScore -= 1;
  momentumScore = Math.max(0, Math.min(25, momentumScore));

  // 3. Volume, Candlestick & Structure (0 - 20)
  let structureScore = 10;
  if (volumeRatio >= 1.15 && chart.changePercent >= 0) structureScore += 5;
  else if (volumeRatio >= 1.35 && chart.changePercent < -1.5) structureScore -= 5;
  else if (volumeRatio >= 1.0 && chart.changePercent > 0) structureScore += 2;

  // Stat-weighted candlestick boost (proven by 20Y NVDA study: Bullish Marubozu/Engulfing/Hammer > EMA200)
  if (latestCandlePat) {
    if (latestCandlePat.type === 'BUY' && inBullRegime && volumeRatio >= 1.0) structureScore += 4;
    else if (latestCandlePat.type === 'BUY') structureScore += 2;
    else if (latestCandlePat.type === 'SELL' && !inBullRegime) structureScore -= 4;
    else if (latestCandlePat.type === 'SELL' && rsi14 > 75) structureScore -= 3;
  }

  if (bollinger) {
    if (bollinger.percentB >= 0.2 && bollinger.percentB <= 0.78) structureScore += 2;
    else if (bollinger.percentB < 0.15) structureScore += 1;
    else if (bollinger.percentB > 0.96) structureScore -= 2;
  }
  structureScore = Math.max(0, Math.min(20, structureScore));

  // 4. News Sentiment (0 - 25)
  let newsScore = Math.round(13 + avgNewsScore * 12);
  if (positiveNews.length >= 2 && negativeNews.length === 0) newsScore += 2;
  newsScore = Math.max(2, Math.min(25, newsScore));

  const totalScore = Math.max(10, Math.min(98, Math.round(trendScore + momentumScore + structureScore + newsScore)));

  let signal = 'HOLD';
  let signalLabelTh = 'ถือรอดูจังหวะ';
  if (totalScore >= 72) {
    signal = 'STRONG_BUY';
    signalLabelTh = 'น่าซื้อมาก';
  } else if (totalScore >= 58) {
    signal = 'BUY';
    signalLabelTh = 'น่าซื้อ';
  } else if (totalScore < 44) {
    signal = 'SELL';
    signalLabelTh = 'ระมัดระวัง';
  }

  // --- Actionable Trade Plan + Dynamic Chandelier ATR Trailing Stop + Hybrid 50/50 Plan ---
  const anchorEntry = price > ema20 ? Math.max(ema20, price - atr * 0.55) : price;
  const entryLow = roundPrice(Math.max(support20 * 0.995, anchorEntry - atr * 0.35), chart.currency);
  const entryHigh = roundPrice(Math.max(entryLow, Math.min(price * 1.006, price + atr * 0.18)), chart.currency);
  const entryMid = (entryLow + entryHigh) / 2;

  const rawStop = Math.min(entryLow - atr * 1.15, support20 * 0.985);
  const stopLoss = roundPrice(Math.max(price * 0.86, Math.min(entryLow * 0.975, rawStop)), chart.currency);

  const atrMult = inBullRegime ? 3.5 : 2.5;
  const trailingStop = roundPrice(Math.max(price * 0.78, highest22 - atr * atrMult), chart.currency);

  const riskPerShare = Math.max(atr * 0.8, entryMid - stopLoss);
  const targetMultiplier = signal === 'STRONG_BUY' ? 2.4 : signal === 'BUY' ? 2.1 : 1.7;
  const rawTarget = Math.max(resistance20 * 1.02, entryMid + riskPerShare * targetMultiplier);
  const targetPrice = roundPrice(rawTarget, chart.currency);

  const upsidePercent = price > 0 ? Number((((targetPrice - price) / price) * 100).toFixed(1)) : 0;
  const downsidePercent = price > 0 ? Number((((stopLoss - price) / price) * 100).toFixed(1)) : 0;
  const riskReward = riskPerShare > 0 ? Number(((targetPrice - entryMid) / riskPerShare).toFixed(1)) : 1.5;

  const hybridPlan = {
    corePct: 50,
    swingPct: 50,
    coreStatus: inBullRegime ? 'HOLD_CORE' : 'CASH_WAIT',
    coreAction: inBullRegime
      ? `ถือยาวตราบที่ยืนเหนือ EMA 200 (${formatCurrency(ema200, chart.currency)})`
      : `ชะลอถือเงินสด รอกลับมายืนเหนือ EMA 200 (${formatCurrency(ema200, chart.currency)})`,
    swingAction: inBullRegime
      ? `ทยอยซื้อโซน ${formatCurrency(entryLow, chart.currency)}–${formatCurrency(entryHigh, chart.currency)} · เลื่อน Trailing Stop ที่ ${formatCurrency(trailingStop, chart.currency)}`
      : `รอรับลึกโซนแนวรับพร้อมแท่งเทียนกลับตัว · ตัดขาดทุนเคร่งครัดที่ ${formatCurrency(stopLoss, chart.currency)}`,
  };

  // --- Human-readable Thai Reasoning ---
  const reasons = [];
  const risks = [];

  if (inBullRegime && price > ema20 && ema20 > ema50) {
    reasons.push(
      `อยู่ในเทรนด์ขาขึ้นใหญ่ ราคา (${formatCurrency(price, chart.currency)}) ยืนเหนือ EMA 200 (${formatCurrency(ema200, chart.currency)}), EMA 50 และ EMA 20 ครบทุกเส้น`
    );
  } else if (inBullRegime) {
    reasons.push(
      `เทรนด์หลักยังเป็นขาขึ้นใหญ่ (เหนือ EMA 200 ที่ ${formatCurrency(ema200, chart.currency)}) เหมาะทยอยรับเมื่อย่อตัวและใช้ ATR Trailing Stop ล็อกกำไรที่ ${formatCurrency(trailingStop, chart.currency)}`
    );
  } else {
    risks.push(
      `ราคาต่ำกว่า EMA 200 (${formatCurrency(ema200, chart.currency)}) อยู่ในโหมดขาลงใหญ่ ระบบกรองปิดสัญญาณซื้อทั่วไปเพื่อกันรับมีด`
    );
  }

  if (latestCandlePat && latestCandlePat.type === 'BUY') {
    reasons.push(
      `พบแท่งเทียนกลับตัวขึ้น ${latestCandlePat.nameTh}${volumeRatio >= 1.05 ? ` พร้อมวอลุ่มยืนยัน ${volumeRatio.toFixed(2)}x` : ''}`
    );
  } else if (latestCandlePat && latestCandlePat.type === 'SELL' && (!inBullRegime || rsi14 > 75)) {
    risks.push(`พบแท่งเทียนแรงขาย ${latestCandlePat.nameTh} ระวังการย่อตัวระยะสั้น`);
  }

  if (rsi14 >= 42 && rsi14 <= 68) {
    reasons.push(`โมเมนตัมสมดุล RSI(14) อยู่ที่ ${rsi14.toFixed(1)} ยังมีพื้นที่ปรับขึ้นต่อโดยไม่ Overbought`);
  } else if (rsi14 < 35) {
    reasons.push(`RSI(14) ลงมาเขต Oversold (${rsi14.toFixed(1)}) มีโอกาสเกิดแรงซื้อรีบาวด์ระยะสั้น`);
  } else if (rsi14 > 76) {
    risks.push(`RSI(14) สูงถึง ${rsi14.toFixed(1)} เข้าเขต Overbought พิจารณาแบ่งขายทำกำไรส่วน Swing`);
  }

  if (macdVal > signalVal && histVal >= prevHistVal) {
    reasons.push('MACD อยู่เหนือเส้น Signal และ Histogram ขยายตัว สะท้อนแรงซื้อหนุนต่อเนื่อง');
  } else if (macdVal <= signalVal) {
    risks.push('MACD ยังอยู่ใต้เส้น Signal แรงส่งระยะสั้นยังต้องรอการยืนยัน');
  }

  if (volumeRatio >= 1.15 && chart.changePercent >= 0) {
    reasons.push(`วอลุ่มหนาแน่นกว่าค่าเฉลี่ย 20 วัน ${volumeRatio.toFixed(2)} เท่า สนับสนุนแรงซื้อ`);
  } else if (volumeRatio >= 1.3 && chart.changePercent < 0) {
    risks.push(`มีแรงขายพร้อมวอลุ่มสูง ${volumeRatio.toFixed(2)} เท่า ควรคุมความเสี่ยงที่ ${formatCurrency(stopLoss, chart.currency)}`);
  }

  if (positiveNews.length > negativeNews.length && positiveNews.length > 0) {
    reasons.push(`กระแสข่าวล่าสุดเป็นบวก (${positiveNews.length}/${news.length} ข่าว) เช่น “${positiveNews[0].title.slice(0, 88)}”`);
  } else if (negativeNews.length > positiveNews.length && negativeNews.length > 0) {
    risks.push(`มีข่าวเชิงลบกดดัน (${negativeNews.length}/${news.length} ข่าว) เช่น “${negativeNews[0].title.slice(0, 88)}”`);
  }

  if (risks.length === 0) {
    risks.push(`ใช้ ATR Trailing Stop (${formatCurrency(trailingStop, chart.currency)}) ล็อกกำไรแทนการขายเร็วเกินไป`);
  }

  const headlineReason = reasons[0] || `${regimeLabelTh} · โมเมนตัม 20 วัน ${momentum20d >= 0 ? '+' : ''}${momentum20d.toFixed(1)}%`;

  const result = {
    symbol: chart.symbol,
    displaySymbol: chart.displaySymbol,
    name: chart.name,
    nameEn: chart.nameEn,
    market: chart.market,
    sector: chart.sector,
    currency: chart.currency,
    exchange: chart.exchange,
    price: chart.price,
    prevClose: chart.prevClose,
    change: chart.change,
    changePercent: chart.changePercent,
    dayHigh: chart.dayHigh,
    dayLow: chart.dayLow,
    fiftyTwoWeekHigh: chart.fiftyTwoWeekHigh,
    fiftyTwoWeekLow: chart.fiftyTwoWeekLow,
    volume: chart.volume,
    updatedAt: Date.now(),

    regime,
    regimeLabelTh,
    score: totalScore,
    scoreBreakdown: {
      trend: trendScore,
      momentum: momentumScore,
      structure: structureScore,
      news: newsScore,
    },
    signal,
    signalLabelTh,
    headlineReason,
    reasons,
    risks,

    tradePlan: {
      entryLow,
      entryHigh,
      targetPrice,
      stopLoss,
      trailingStop,
      upsidePercent,
      downsidePercent,
      riskReward,
    },
    hybridPlan,

    technicals: {
      ema20: Number(ema20.toFixed(2)),
      ema50: Number(ema50.toFixed(2)),
      ema200: Number(ema200.toFixed(2)),
      rsi14: Number(rsi14.toFixed(1)),
      macd: Number(macdVal.toFixed(3)),
      macdSignal: Number(signalVal.toFixed(3)),
      macdHistogram: Number(histVal.toFixed(3)),
      atr14: Number(atr.toFixed(2)),
      support20: Number(support20.toFixed(2)),
      resistance20: Number(resistance20.toFixed(2)),
      volumeRatio: Number(volumeRatio.toFixed(2)),
      momentum20d: Number(momentum20d.toFixed(2)),
      latestPattern: latestCandlePat ? latestCandlePat.nameTh : null,
      bollinger,
    },

    newsSummary: {
      total: news.length,
      positive: positiveNews.length,
      negative: negativeNews.length,
      neutral: news.length - positiveNews.length - negativeNews.length,
      avgScore: Number(avgNewsScore.toFixed(2)),
      items: news.slice(0, 6),
    },
  };

  try {
    db.recordAnalysisSnapshot(result);
  } catch {
    // Non-fatal
  }

  if (includeAi) {
    result.aiThesis = await generateAiDeepDive(result);
  }

  return cache.set(cacheKey, result, 120000);
}

async function generateAiDeepDive(analysis) {
  const prompt = `คุณคือนักวิเคราะห์หลักทรัพย์มืออาชีพ ช่วยสรุปบทวิเคราะห์หุ้น ${analysis.displaySymbol} (${analysis.name}) เป็นภาษาไทยแบบกระชับ อ่านง่าย 3 ย่อหน้าสั้นๆ (1. ภาพรวมและแรงขับเคลื่อนวันนี้ 2. มุมมองเชิงเทคนิคและจุดเข้าซื้อ 3. ความเสี่ยงที่ต้องระวัง) โดยอ้างอิงจากข้อมูลจริงต่อไปนี้:
- ราคาปัจจุบัน: ${formatCurrency(analysis.price, analysis.currency)} (${analysis.changePercent >= 0 ? '+' : ''}${analysis.changePercent}%)
- สัญญาณระบบ: ${analysis.signalLabelTh} (คะแนน ${analysis.score}/100)
- โซนเข้าซื้อแนะนำ: ${formatCurrency(analysis.tradePlan.entryLow, analysis.currency)} - ${formatCurrency(analysis.tradePlan.entryHigh, analysis.currency)} | เป้าหมาย: ${formatCurrency(analysis.tradePlan.targetPrice, analysis.currency)} | ตัดขาดทุน: ${formatCurrency(analysis.tradePlan.stopLoss, analysis.currency)}
- ตัวชี้วัด: RSI(14)=${analysis.technicals.rsi14}, EMA20=${analysis.technicals.ema20}, EMA50=${analysis.technicals.ema50}, MACD=${analysis.technicals.macd}, Volume Ratio=${analysis.technicals.volumeRatio}x
- หัวข้อข่าวล่าสุด: ${(analysis.newsSummary.items || []).slice(0, 3).map((n) => n.title).join(' | ') || 'ไม่มีข่าวเด่น'}
ห้ามใช้คำฟุ่มเฟือย และปิดท้ายด้วยหมายเหตุสั้นๆ ว่าเป็นการวิเคราะห์เพื่อประกอบการตัดสินใจ`;

  // 1. Try Google Gemini API if configured
  if (runtimeConfig.geminiApiKey) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(runtimeConfig.geminiApiKey)}`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
        }),
      });
      if (res.ok) {
        const json = await res.json();
        const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
        if (text) {
          return { provider: 'Google Gemini API', text: text.trim(), generatedAt: Date.now() };
        }
      }
    } catch {
      // Fall through to OpenAI or local quant engine
    }
  }

  // 2. Try OpenAI API if configured
  if (runtimeConfig.openaiApiKey) {
    try {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${runtimeConfig.openaiApiKey}`,
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.4,
        }),
      });
      if (res.ok) {
        const json = await res.json();
        const text = json?.choices?.[0]?.message?.content;
        if (text) {
          return { provider: 'OpenAI GPT-4o-mini API', text: text.trim(), generatedAt: Date.now() };
        }
      }
    } catch {
      // Fall through to local synthesis
    }
  }

  // 3. Built-in Free Quantitative + NLP Synthesis (works immediately with no API key)
  const dir = analysis.changePercent >= 0 ? 'ปรับตัวขึ้น' : 'อ่อนตัวลง';
  const trendDesc =
    analysis.price > analysis.technicals.ema20 && analysis.technicals.ema20 > analysis.technicals.ema50
      ? 'อยู่ในกรอบแนวโน้มขาขึ้นอย่างชัดเจนทั้งระยะสั้นและระยะกลาง'
      : analysis.price > analysis.technicals.ema20
        ? 'กำลังฟื้นตัวเหนือค่าเฉลี่ยระยะสั้น 20 วัน'
        : 'กำลังพักตัวทดสอบแนวรับสำคัญ จึงควรเน้นการทยอยสะสมอย่างระมัดระวัง';

  const newsDesc =
    analysis.newsSummary.positive > analysis.newsSummary.negative
      ? `บรรยากาศข่าวสารล่าสุดเอนเอียงเชิงบวก (${analysis.newsSummary.positive} ข่าวบวก เทียบกับ ${analysis.newsSummary.negative} ข่าวลบ) ช่วยหนุนความเชื่อมั่นนักลงทุน`
      : analysis.newsSummary.negative > analysis.newsSummary.positive
        ? `มีแรงกดดันจากพาดหัวข่าวเชิงลบ (${analysis.newsSummary.negative} ข่าวลบ) จึงไม่ควรไล่ราคา`
        : 'ข่าวสารล่าสุดอยู่ในโทนกลางๆ ทำให้การเคลื่อนไหวของราคาขึ้นกับแรงเทคนิคและภาพรวมตลาดเป็นหลัก';

  const text = [
    `ภาพรวมวันนี้: ${analysis.displaySymbol} (${analysis.name}) เคลื่อนไหวที่ ${formatCurrency(analysis.price, analysis.currency)} (${dir} ${Math.abs(analysis.changePercent).toFixed(2)}%) ได้คะแนนวิเคราะห์รวม ${analysis.score}/100 อยู่ในระดับ “${analysis.signalLabelTh}” โดยโครงสร้างราคา${trendDesc} ขณะที่${newsDesc}`,
    `แผนการเข้าซื้อเชิงเทคนิค: ค่า RSI(14) ที่ ${analysis.technicals.rsi14} ร่วมกับปริมาณซื้อขาย ${analysis.technicals.volumeRatio}x ของค่าเฉลี่ย บ่งชี้โซนทยอยเข้าซื้อที่เหมาะสมบริเวณ ${formatCurrency(analysis.tradePlan.entryLow, analysis.currency)} – ${formatCurrency(analysis.tradePlan.entryHigh, analysis.currency)} โดยมีเป้าหมายทำกำไรที่ ${formatCurrency(analysis.tradePlan.targetPrice, analysis.currency)} (Upside ประมาณ +${analysis.tradePlan.upsidePercent}%) คิดเป็น Risk/Reward ราว 1 : ${analysis.tradePlan.riskReward}`,
    `การบริหารความเสี่ยง: ควรวางจุดตัดขาดทุนไว้ที่ ${formatCurrency(analysis.tradePlan.stopLoss, analysis.currency)} หากราคาหลุดแนวรับ 20 วัน (${formatCurrency(analysis.technicals.support20, analysis.currency)}) พร้อมติดตามข่าวสารตลาดอย่างใกล้ชิด (หมายเหตุ: ข้อมูลนี้ประมวลผลอัตโนมัติเพื่อประกอบการตัดสินใจ ไม่ใช่คำแนะนำการลงทุน — สามารถเพิ่ม Gemini หรือ OpenAI API Key ในเมนู “API & ตั้งค่า” เพื่อรับบทวิเคราะห์จาก LLM ได้ทันที)`,
  ].join('\n\n');

  return {
    provider: 'Built-in Quant + News NLP Engine (ฟรี)',
    text,
    generatedAt: Date.now(),
  };
}

async function getDailyRecommendations({ market = 'ALL', limit = 12 } = {}) {
  const normalized = String(market || 'ALL').toUpperCase();
  const cacheKey = `recs:${normalized}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached.slice(0, limit);

  const universe = db.listTrackedStocks(normalized);

  const analyses = [];
  const batchSize = 3;
  for (let i = 0; i < universe.length; i += batchSize) {
    const chunk = universe.slice(i, i + batchSize);
    const settled = await Promise.allSettled(chunk.map((s) => analyzeStock(s.symbol)));
    for (const item of settled) {
      if (item.status === 'fulfilled') analyses.push(item.value);
    }
  }

  analyses.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.tradePlan.upsidePercent - a.tradePlan.upsidePercent;
  });

  if (analyses.length > 0) {
    cache.set(cacheKey, analyses, 180000);
  }
  return analyses.slice(0, limit);
}

/**
 * Computes automatic pivot-based Support & Resistance Trendlines projected to the latest candle.
 */
function computeTrendlines(candles = []) {
  if (candles.length < 12) {
    return { support: null, resistance: null, status: 'NONE', statusLabelTh: 'ข้อมูลไม่พอสร้างเทรนไลน์' };
  }

  const startOffset = Math.max(0, candles.length - 85);
  const win = candles.slice(startOffset);
  const n = win.length;
  const k = n >= 30 ? 3 : 2;

  const swingLows = [];
  const swingHighs = [];

  for (let i = k; i < n - k; i += 1) {
    let isLow = true;
    let isHigh = true;
    for (let j = i - k; j <= i + k; j += 1) {
      if (j === i) continue;
      if (win[j].low < win[i].low) isLow = false;
      if (win[j].high > win[i].high) isHigh = false;
    }
    if (isLow) swingLows.push({ idx: i, time: win[i].time, price: win[i].low });
    if (isHigh) swingHighs.push({ idx: i, time: win[i].time, price: win[i].high });
  }

  // Fallback pivots using split halves if market moved smoothly
  if (swingLows.length < 2) {
    const mid = Math.floor(n / 2);
    let i1 = 0;
    let i2 = mid;
    for (let i = 1; i < mid; i += 1) if (win[i].low < win[i1].low) i1 = i;
    for (let i = mid + 1; i < n - 1; i += 1) if (win[i].low < win[i2].low) i2 = i;
    swingLows.push({ idx: i1, time: win[i1].time, price: win[i1].low });
    swingLows.push({ idx: i2, time: win[i2].time, price: win[i2].low });
  }
  if (swingHighs.length < 2) {
    const mid = Math.floor(n / 2);
    let i1 = 0;
    let i2 = mid;
    for (let i = 1; i < mid; i += 1) if (win[i].high > win[i1].high) i1 = i;
    for (let i = mid + 1; i < n - 1; i += 1) if (win[i].high > win[i2].high) i2 = i;
    swingHighs.push({ idx: i1, time: win[i1].time, price: win[i1].high });
    swingHighs.push({ idx: i2, time: win[i2].time, price: win[i2].high });
  }

  const minLow = Math.min(...win.map((c) => c.low));
  const maxHigh = Math.max(...win.map((c) => c.high));
  const priceSpan = Math.max(0.01, maxHigh - minLow);

  function buildBestLine(pivots, isSupport) {
    const recent = pivots.slice(-7);
    let best = null;
    let bestScore = Infinity;
    const lastIdx = n - 1;

    for (let a = 0; a < recent.length - 1; a += 1) {
      for (let b = a + 1; b < recent.length; b += 1) {
        const p1 = recent[a];
        const p2 = recent[b];
        const dx = p2.idx - p1.idx;
        if (dx < 5) continue;

        const slope = (p2.price - p1.price) / dx;
        const projectedEnd = p1.price + slope * (lastIdx - p1.idx);

        // Reject runaway slopes that distort chart scaling
        if (projectedEnd < minLow - priceSpan * 0.25 || projectedEnd > maxHigh + priceSpan * 0.25) {
          continue;
        }

        // Count intermediate close violations; prefer recent well-respected trendlines
        let breaches = 0;
        for (let i = p1.idx; i <= lastIdx; i += 1) {
          const lineVal = p1.price + slope * (i - p1.idx);
          if (isSupport && win[i].close < lineVal * 0.992) breaches += 1;
          if (!isSupport && win[i].close > lineVal * 1.008) breaches += 1;
        }

        const recencyBonus = (lastIdx - p2.idx) * 0.08;
        const score = breaches * 2.5 + recencyBonus - Math.min(dx, 35) * 0.04;
        if (score < bestScore) {
          bestScore = score;
          best = { p1, p2, slope, projectedEnd };
        }
      }
    }

    if (!best) return null;
    const dir =
      best.slope > priceSpan * 0.002
        ? 'UP'
        : best.slope < -priceSpan * 0.002
          ? 'DOWN'
          : 'FLAT';

    return {
      startIdx: startOffset + best.p1.idx,
      endIdx: startOffset + (n - 1),
      slopePerBar: Number(best.slope.toFixed(4)),
      direction: dir,
      currentValue: Number(best.projectedEnd.toFixed(2)),
      points: [
        { time: best.p1.time, value: Number(best.p1.price.toFixed(4)) },
        { time: win[n - 1].time, value: Number(best.projectedEnd.toFixed(4)) },
      ],
      valueAt(globalIdx) {
        return best.p1.price + best.slope * (globalIdx - (startOffset + best.p1.idx));
      },
    };
  }

  const support = buildBestLine(swingLows, true);
  const resistance = buildBestLine(swingHighs, false);

  const lastClose = win[n - 1].close;
  const prevClose = win[n - 2]?.close ?? lastClose;
  let status = 'IN_CHANNEL';
  let statusLabelTh = 'เคลื่อนไหวในกรอบเทรนไลน์';

  if (resistance && lastClose > resistance.currentValue * 1.002 && prevClose <= resistance.currentValue * 1.005) {
    status = 'BREAKOUT_UP';
    statusLabelTh = 'ทะลุเทรนไลน์แนวต้าน (Breakout)';
  } else if (support && lastClose < support.currentValue * 0.998 && prevClose >= support.currentValue * 0.995) {
    status = 'BREAKDOWN_DOWN';
    statusLabelTh = 'หลุดเทรนไลน์แนวรับ (Breakdown)';
  } else if (support && Math.abs(lastClose - support.currentValue) / lastClose <= 0.02) {
    status = 'NEAR_SUPPORT';
    statusLabelTh = 'ทดสอบเทรนไลน์แนวรับ';
  } else if (resistance && Math.abs(resistance.currentValue - lastClose) / lastClose <= 0.02) {
    status = 'NEAR_RESISTANCE';
    statusLabelTh = 'ใกล้ชนเทรนไลน์แนวต้าน';
  } else if (support?.direction === 'UP' && resistance?.direction === 'UP') {
    status = 'UPTREND';
    statusLabelTh = 'กรอบเทรนไลน์ขาขึ้น';
  } else if (support?.direction === 'DOWN' && resistance?.direction === 'DOWN') {
    status = 'DOWNTREND';
    statusLabelTh = 'กรอบเทรนไลน์ขาลง';
  }

  return {
    support: support
      ? {
          direction: support.direction,
          currentValue: support.currentValue,
          points: support.points,
          startIdx: support.startIdx,
          valueAt: support.valueAt,
        }
      : null,
    resistance: resistance
      ? {
          direction: resistance.direction,
          currentValue: resistance.currentValue,
          points: resistance.points,
          startIdx: resistance.startIdx,
          valueAt: resistance.valueAt,
        }
      : null,
    status,
    statusLabelTh,
  };
}

/**
 * Detects high-probability Japanese Candlestick reversal & momentum patterns at bar index `idx`.
 */
function detectCandlestickPattern(candles, idx) {
  if (idx < 2 || idx >= candles.length) return null;
  const c = candles[idx];
  const p = candles[idx - 1];
  const p2 = candles[idx - 2];

  const body = Math.abs(c.close - c.open);
  const range = Math.max(0.0001, c.high - c.low);
  const upperWick = c.high - Math.max(c.open, c.close);
  const lowerWick = Math.min(c.open, c.close) - c.low;
  const isBull = c.close > c.open;
  const isBear = c.close < c.open;

  const pBody = Math.abs(p.close - p.open);
  const pRange = Math.max(0.0001, p.high - p.low);
  const pBull = p.close > p.open;
  const pBear = p.close < p.open;

  const p2Body = Math.abs(p2.close - p2.open);
  const p2Bull = p2.close > p2.open;
  const p2Bear = p2.close < p2.open;

  // Short-term prior direction (last 3 bars before current)
  const prevMove = candles[idx - 1].close - candles[Math.max(0, idx - 4)].close;

  // 1. Morning Star (3-bar bullish reversal)
  if (
    p2Bear &&
    p2Body / Math.max(0.0001, p2.high - p2.low) >= 0.45 &&
    pBody <= p2Body * 0.45 &&
    isBull &&
    c.close >= (p2.open + p2.close) / 2 &&
    body >= p2Body * 0.5
  ) {
    return {
      type: 'BUY',
      nameEn: 'Morning Star',
      nameTh: 'Morning Star (ดาวรุ่งกลับตัวขึ้น)',
      strength: 3,
    };
  }

  // 2. Evening Star (3-bar bearish reversal)
  if (
    p2Bull &&
    p2Body / Math.max(0.0001, p2.high - p2.low) >= 0.45 &&
    pBody <= p2Body * 0.45 &&
    isBear &&
    c.close <= (p2.open + p2.close) / 2 &&
    body >= p2Body * 0.5
  ) {
    return {
      type: 'SELL',
      nameEn: 'Evening Star',
      nameTh: 'Evening Star (ดาวค่ำกลับตัวลง)',
      strength: 3,
    };
  }

  // 3. Bullish Engulfing
  if (
    pBear &&
    isBull &&
    pBody / pRange >= 0.25 &&
    c.open <= p.close * 1.003 &&
    c.close >= p.open &&
    body >= pBody * 1.08
  ) {
    return {
      type: 'BUY',
      nameEn: 'Bullish Engulfing',
      nameTh: 'Bullish Engulfing (แท่งเขียวกลืนกิน)',
      strength: 3,
    };
  }

  // 4. Bearish Engulfing
  if (
    pBull &&
    isBear &&
    pBody / pRange >= 0.25 &&
    c.open >= p.close * 0.997 &&
    c.close <= p.open &&
    body >= pBody * 1.08
  ) {
    return {
      type: 'SELL',
      nameEn: 'Bearish Engulfing',
      nameTh: 'Bearish Engulfing (แท่งแดงกลืนกิน)',
      strength: 3,
    };
  }

  // 5. Hammer / Bullish Pin Bar (after dip)
  if (
    prevMove < 0 &&
    lowerWick >= Math.max(body * 2.1, range * 0.56) &&
    upperWick <= range * 0.18 &&
    body / range <= 0.35
  ) {
    return {
      type: 'BUY',
      nameEn: 'Hammer',
      nameTh: 'Hammer (แท่งค้อนแรงซื้อดันกลับ)',
      strength: 2,
    };
  }

  // 6. Shooting Star / Bearish Pin Bar (after rally)
  if (
    prevMove > 0 &&
    upperWick >= Math.max(body * 2.1, range * 0.56) &&
    lowerWick <= range * 0.18 &&
    body / range <= 0.35
  ) {
    return {
      type: 'SELL',
      nameEn: 'Shooting Star',
      nameTh: 'Shooting Star (ดาวตกแรงขายกด)',
      strength: 2,
    };
  }

  // 7. Strong Bullish / Bearish Marubozu Momentum Candle
  const avgRange =
    candles
      .slice(Math.max(0, idx - 10), idx)
      .reduce((acc, bar) => acc + (bar.high - bar.low), 0) / Math.max(1, Math.min(10, idx));

  if (isBull && body / range >= 0.78 && range >= avgRange * 1.35) {
    return {
      type: 'BUY',
      nameEn: 'Bullish Marubozu',
      nameTh: 'Bullish Marubozu (แท่งเขียวเต็มแท่งแรงซื้อหนาแน่น)',
      strength: 2,
    };
  }

  if (isBear && body / range >= 0.78 && range >= avgRange * 1.35) {
    return {
      type: 'SELL',
      nameEn: 'Bearish Marubozu',
      nameTh: 'Bearish Marubozu (แท่งแดงเต็มแท่งแรงเทขายหนัก)',
      strength: 2,
    };
  }

  return null;
}

/**
 * Generates actionable BUY / SELL points on the chart (v3 Quant-Validated) by fusing:
 * 1) Real timestamped news headlines & sentiment
 * 2) Macro EMA 200 Regime Filter (suppresses bull-trap red-candle sells & bear-market knife-catching)
 * 3) Volume-confirmed Candlestick patterns + Auto Trendline breakouts + Chandelier ATR Trailing Stop
 */
function generateChartBuySellSignals(
  candles = [],
  newsItems = [],
  currency = 'USD',
  precomputedTrendlines = null,
  macroEma200 = null
) {
  if (!candles.length) return [];

  const trendlines = precomputedTrendlines || computeTrendlines(candles);
  const closes = candles.map((c) => c.close);
  const volumes = candles.map((c) => c.volume || 0);
  const ema20Arr = calcEMA(closes, Math.min(20, Math.max(5, Math.floor(candles.length / 3))));
  const ema50Arr = calcEMA(closes, Math.min(50, Math.max(12, Math.floor(candles.length / 2))));
  const ema200Arr = calcEMA(closes, 200);
  const rsiArr = calcRSI(closes, 14);
  const atrArr = calcATRSeries(candles, 14);
  const { histogram: macdHist } = calcMACD(closes);

  const firstTimeMs = candles[0].time * 1000;
  const lastIdx = candles.length - 1;
  const signalsByBar = new Map();

  function avgVol(idx) {
    const start = Math.max(0, idx - 20);
    const slice = volumes.slice(start, idx);
    if (!slice.length) return volumes[idx] || 1;
    return slice.reduce((a, b) => a + b, 0) / slice.length;
  }

  function isBullAt(idx) {
    const ref200 = ema200Arr[idx] ?? macroEma200 ?? ema50Arr[idx];
    if (ref200 == null) return true;
    return candles[idx].close >= ref200;
  }

  function findBarIndexForTimestamp(tsMs) {
    if (!Number.isFinite(tsMs)) return lastIdx;
    if (tsMs >= candles[lastIdx].time * 1000) return lastIdx;
    if (tsMs < firstTimeMs - 3 * 86400000) return -1;

    let bestIdx = lastIdx;
    let bestDiff = Infinity;
    for (let i = 0; i < candles.length; i += 1) {
      const diff = Math.abs(candles[i].time * 1000 - tsMs);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    return bestIdx;
  }

  // 1. Real News Signals (enriched with Candlestick Pattern & Volume confirmation)
  const barNewsBuckets = new Map();
  for (const item of newsItems || []) {
    if (!item || item.sentiment === 'neutral' || Math.abs(item.sentimentScore || 0) < 0.2) continue;
    const idx = findBarIndexForTimestamp(item.publishedAt);
    if (idx < 0) continue;
    if (!barNewsBuckets.has(idx)) barNewsBuckets.set(idx, []);
    barNewsBuckets.get(idx).push(item);
  }

  for (const [idx, bucket] of barNewsBuckets.entries()) {
    const bar = candles[idx];
    const netScore = bucket.reduce((acc, n) => acc + (n.sentimentScore || 0), 0) / bucket.length;
    if (Math.abs(netScore) < 0.15) continue;

    const sorted = [...bucket].sort((a, b) => Math.abs(b.sentimentScore) - Math.abs(a.sentimentScore));
    const topNews = sorted[0];
    const isBuy = netScore > 0;
    const candlePat = detectCandlestickPattern(candles, idx);
    const candleAligned = candlePat && candlePat.type === (isBuy ? 'BUY' : 'SELL');
    const volRatio = avgVol(idx) > 0 ? bar.volume / avgVol(idx) : 1;

    const ema20 = ema20Arr[idx];
    const rsi = rsiArr[idx];
    const techAligned = isBuy
      ? (ema20 == null || bar.close >= ema20 * 0.985) && (rsi == null || rsi < 72)
      : (ema20 == null || bar.close <= ema20 * 1.015) || (rsi != null && rsi > 66);

    const source = candleAligned ? 'NEWS+CANDLE' : techAligned ? 'NEWS+TECH' : 'NEWS';
    const confidence = candleAligned ? 'สูงมาก' : techAligned ? 'สูง' : 'ปานกลาง';

    const candleNote = candleAligned ? ` + แท่งเทียน ${candlePat.nameTh}` : '';
    const volNote = volRatio >= 1.15 ? ` · วอลุ่ม ${volRatio.toFixed(1)}x` : '';
    const reason = isBuy
      ? `ข่าวบวกจริง (${bucket.length} ข่าว)${candleNote}${volNote} สนับสนุนจุดเข้าซื้อที่ ${formatCurrency(bar.close, currency)}`
      : `ข่าวลบจริง (${bucket.length} ข่าว)${candleNote}${volNote} กดดันราคาที่ ${formatCurrency(bar.close, currency)}`;

    signalsByBar.set(idx, {
      time: bar.time,
      type: isBuy ? 'BUY' : 'SELL',
      source,
      confidence,
      price: Number(bar.close.toFixed(2)),
      label: isBuy ? 'BUY ข่าว' : 'SELL ข่าว',
      pattern: candleAligned ? candlePat.nameTh : null,
      headline: topNews.title,
      newsUrl: topNews.url,
      newsSource: topNews.source,
      publishedAt: topNews.publishedAt,
      sentimentScore: Number(netScore.toFixed(2)),
      newsCount: bucket.length,
      reason,
    });
  }

  // 2. Regime-Filtered Candlestick + Volume + Trendline + Chandelier ATR Trailing Stop Signals
  let lastSignalIdx = -10;
  let lastSignalType = null;

  for (let i = 14; i < candles.length; i += 1) {
    if (signalsByBar.has(i) || i - lastSignalIdx < 6) continue;
    const bar = candles[i];
    const prev = candles[i - 1];
    const ema = ema20Arr[i];
    const prevEma = ema20Arr[i - 1];
    const rsi = rsiArr[i];
    const atr = atrArr[i];
    const hist = macdHist[i];
    const pat = detectCandlestickPattern(candles, i);
    const bullRegime = isBullAt(i);
    const volRatio = avgVol(i) > 0 ? bar.volume / avgVol(i) : 1;
    const volConfirmed = volRatio >= 1.05;

    // Chandelier ATR Trailing Stop level at bar i
    let highest22 = -Infinity;
    for (let j = Math.max(0, i - 21); j <= i - 1; j += 1) {
      if (candles[j].high > highest22) highest22 = candles[j].high;
    }
    const atrMult = bullRegime ? 3.5 : 2.5;
    const atrStop = atr != null ? highest22 - atr * atrMult : null;
    const brokeAtrStop = atrStop != null && prev.close >= atrStop && bar.close < atrStop && bar.close < bar.open;

    // Trendline breakout / breakdown check
    const resVal = trendlines.resistance && i >= trendlines.resistance.startIdx ? trendlines.resistance.valueAt(i) : null;
    const prevResVal = trendlines.resistance && i - 1 >= trendlines.resistance.startIdx ? trendlines.resistance.valueAt(i - 1) : null;
    const supVal = trendlines.support && i >= trendlines.support.startIdx ? trendlines.support.valueAt(i) : null;
    const prevSupVal = trendlines.support && i - 1 >= trendlines.support.startIdx ? trendlines.support.valueAt(i - 1) : null;

    const brokeResUp = resVal != null && prevResVal != null && prev.close <= prevResVal && bar.close > resVal * 1.003 && bar.close > bar.open;
    const bouncedSup = supVal != null && bar.low <= supVal * 1.012 && bar.close > supVal * 1.004 && bar.close > bar.open;
    const brokeSupDown = supVal != null && prevSupVal != null && prev.close >= prevSupVal && bar.close < supVal * 0.997 && bar.close < bar.open;

    // --- BUY SIGNALS (Regime-Filtered: Bull Regime OR Deep Oversold Reversal) ---
    const allowBuyHere = bullRegime || (rsi != null && rsi < 35 && pat && pat.type === 'BUY' && pat.strength >= 2);

    if (allowBuyHere && pat && pat.type === 'BUY' && lastSignalType !== 'BUY' && (rsi == null || rsi < 70)) {
      // In bull regime prefer volume confirmation or strong pattern / trendline alignment
      if (volConfirmed || brokeResUp || bouncedSup || pat.strength >= 3) {
        const tlNote = brokeResUp ? ' + ทะลุเทรนไลน์แนวต้าน' : bouncedSup ? ' + เด้งเทรนไลน์แนวรับ' : '';
        const volNote = volRatio >= 1.1 ? ` · วอลุ่มยืนยัน ${volRatio.toFixed(1)}x` : '';
        const regimeTag = bullRegime ? ' (เทรนด์ขาขึ้นใหญ่)' : ' (Oversold รีบาวด์)';
        signalsByBar.set(i, {
          time: bar.time,
          type: 'BUY',
          source: brokeResUp || bouncedSup ? 'CANDLE+TREND' : 'CANDLE',
          confidence: volConfirmed || brokeResUp || bouncedSup ? 'สูง' : 'ปานกลาง',
          price: Number(bar.close.toFixed(2)),
          label: 'BUY แท่งเทียน',
          pattern: pat.nameTh,
          headline: null,
          newsUrl: null,
          newsSource: pat.nameEn,
          publishedAt: bar.time * 1000,
          sentimentScore: 0,
          newsCount: 0,
          reason: `เกิด ${pat.nameTh}${tlNote}${volNote}${regimeTag} ที่ ${formatCurrency(bar.close, currency)}`,
        });
        lastSignalIdx = i;
        lastSignalType = 'BUY';
        continue;
      }
    }

    if (bullRegime && brokeResUp && lastSignalType !== 'BUY') {
      signalsByBar.set(i, {
        time: bar.time,
        type: 'BUY',
        source: 'TREND',
        confidence: 'สูง',
        price: Number(bar.close.toFixed(2)),
        label: 'BUY เทรนไลน์',
        pattern: 'Trendline Breakout',
        headline: null,
        newsUrl: null,
        newsSource: 'Trendline',
        publishedAt: bar.time * 1000,
        sentimentScore: 0,
        newsCount: 0,
        reason: `ทะลุเส้นเทรนไลน์แนวต้านในขาขึ้นใหญ่ที่ ${formatCurrency(bar.close, currency)}`,
      });
      lastSignalIdx = i;
      lastSignalType = 'BUY';
      continue;
    }

    // --- SELL SIGNALS (Anti-Bull-Trap: Do NOT exit whole position on single red candle in uptrend!) ---
    // 1. ATR Chandelier Trailing Stop Breach (best risk-adjusted exit)
    if (brokeAtrStop && lastSignalType !== 'SELL') {
      signalsByBar.set(i, {
        time: bar.time,
        type: 'SELL',
        source: 'ATR_STOP',
        confidence: 'สูง',
        price: Number(bar.close.toFixed(2)),
        label: 'SELL Trailing',
        pattern: `ATR Trailing Stop (${atrMult}x)`,
        headline: null,
        newsUrl: null,
        newsSource: 'ATR Stop',
        publishedAt: bar.time * 1000,
        sentimentScore: 0,
        newsCount: 0,
        reason: `ราคาหลุดเส้น ATR Trailing Stop (${formatCurrency(atrStop, currency)}) แนะนำล็อกกำไร/ลดความเสี่ยง`,
      });
      lastSignalIdx = i;
      lastSignalType = 'SELL';
      continue;
    }

    // 2. Trendline Breakdown
    if (brokeSupDown && lastSignalType !== 'SELL') {
      signalsByBar.set(i, {
        time: bar.time,
        type: 'SELL',
        source: 'TREND',
        confidence: 'สูง',
        price: Number(bar.close.toFixed(2)),
        label: 'SELL เทรนไลน์',
        pattern: 'Trendline Breakdown',
        headline: null,
        newsUrl: null,
        newsSource: 'Trendline',
        publishedAt: bar.time * 1000,
        sentimentScore: 0,
        newsCount: 0,
        reason: `หลุดเส้นเทรนไลน์แนวรับลงมาที่ ${formatCurrency(bar.close, currency)}`,
      });
      lastSignalIdx = i;
      lastSignalType = 'SELL';
      continue;
    }

    // 3. Bearish Candlestick: ONLY trigger in Bear Regime OR Overbought Blow-off (RSI > 75 -> Take Profit Swing)
    if (pat && pat.type === 'SELL' && lastSignalType !== 'SELL') {
      const isBlowoffTop = bullRegime && rsi != null && rsi >= 75;
      if (!bullRegime || isBlowoffTop) {
        signalsByBar.set(i, {
          time: bar.time,
          type: 'SELL',
          source: 'CANDLE',
          confidence: isBlowoffTop ? 'สูง' : 'ปานกลาง',
          price: Number(bar.close.toFixed(2)),
          label: isBlowoffTop ? 'SELL แบ่งขาย' : 'SELL แท่งเทียน',
          pattern: pat.nameTh,
          headline: null,
          newsUrl: null,
          newsSource: pat.nameEn,
          publishedAt: bar.time * 1000,
          sentimentScore: 0,
          newsCount: 0,
          reason: isBlowoffTop
            ? `เกิด ${pat.nameTh} ขณะ RSI สูง (${rsi.toFixed(1)}) เหมาะแบ่งขายทำกำไรส่วน Swing (ถือ Core ต่อ)`
            : `เกิด ${pat.nameTh} ในเทรนด์ขาลงใหญ่ (< EMA 200) ที่ ${formatCurrency(bar.close, currency)}`,
        });
        lastSignalIdx = i;
        lastSignalType = 'SELL';
        continue;
      }
    }

    // 4. EMA20 Reclaim in Bull Regime / EMA20 Breakdown in Bear Regime
    const bullishReclaim =
      bullRegime && ema != null && prevEma != null && prev.close < prevEma && bar.close > ema && bar.close > bar.open && (rsi == null || rsi < 66);
    const bearishBreak =
      !bullRegime && ema != null && prevEma != null && prev.close > prevEma && bar.close < ema && bar.close < bar.open && (hist == null || hist < 0);

    if (bullishReclaim && lastSignalType !== 'BUY') {
      signalsByBar.set(i, {
        time: bar.time,
        type: 'BUY',
        source: 'TECH',
        confidence: 'ปานกลาง',
        price: Number(bar.close.toFixed(2)),
        label: 'BUY',
        pattern: null,
        headline: null,
        newsUrl: null,
        newsSource: 'EMA20',
        publishedAt: bar.time * 1000,
        sentimentScore: 0,
        newsCount: 0,
        reason: `ตัดกลับยืนเหนือ EMA 20 ในขาขึ้นใหญ่ที่ ${formatCurrency(bar.close, currency)}`,
      });
      lastSignalIdx = i;
      lastSignalType = 'BUY';
    } else if (bearishBreak && lastSignalType !== 'SELL') {
      signalsByBar.set(i, {
        time: bar.time,
        type: 'SELL',
        source: 'TECH',
        confidence: 'ปานกลาง',
        price: Number(bar.close.toFixed(2)),
        label: 'SELL',
        pattern: null,
        headline: null,
        newsUrl: null,
        newsSource: 'EMA20',
        publishedAt: bar.time * 1000,
        sentimentScore: 0,
        newsCount: 0,
        reason: `ปิดหลุด EMA 20 ในขาลงใหญ่ที่ ${formatCurrency(bar.close, currency)}`,
      });
      lastSignalIdx = i;
      lastSignalType = 'SELL';
    }
  }

  return Array.from(signalsByBar.values()).sort((a, b) => a.time - b.time);
}

function serializeTrendlines(tl) {
  if (!tl) return null;
  return {
    status: tl.status,
    statusLabelTh: tl.statusLabelTh,
    support: tl.support
      ? { direction: tl.support.direction, currentValue: tl.support.currentValue, points: tl.support.points }
      : null,
    resistance: tl.resistance
      ? { direction: tl.resistance.direction, currentValue: tl.resistance.currentValue, points: tl.resistance.points }
      : null,
  };
}

module.exports = {
  calcEMA,
  calcRSI,
  calcATRSeries,
  calcMACD,
  computeIndicatorSeries,
  computeTrendlines,
  serializeTrendlines,
  detectCandlestickPattern,
  generateChartBuySellSignals,
  analyzeStock,
  generateAiDeepDive,
  getDailyRecommendations,
};
