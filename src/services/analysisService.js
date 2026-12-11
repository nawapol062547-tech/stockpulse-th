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

function calcATR(candles, period = 14) {
  if (candles.length < 2) return 0;
  const trs = [];
  for (let i = 1; i < candles.length; i += 1) {
    const cur = candles[i];
    const prevClose = candles[i - 1].close;
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prevClose),
      Math.abs(cur.low - prevClose)
    );
    trs.push(tr);
  }
  const window = trs.slice(-Math.min(period, trs.length));
  return window.reduce((a, b) => a + b, 0) / window.length;
}

function computeIndicatorSeries(candles) {
  const closes = candles.map((c) => c.close);
  const ema20Arr = calcEMA(closes, 20);
  const ema50Arr = calcEMA(closes, 50);
  const rsiArr = calcRSI(closes, 14);
  const { macdLine: macdArr, signalLine: sigArr, histogram: histArr } = calcMACD(closes);

  const ema20 = [];
  const ema50 = [];
  const rsi14 = [];
  const bbUpper = [];
  const bbLower = [];
  const macdLine = [];
  const macdSignal = [];
  const macdHistogram = [];

  for (let i = 0; i < candles.length; i += 1) {
    const time = candles[i].time;
    if (ema20Arr[i] != null) ema20.push({ time, value: Number(ema20Arr[i].toFixed(4)) });
    if (ema50Arr[i] != null) ema50.push({ time, value: Number(ema50Arr[i].toFixed(4)) });
    if (rsiArr[i] != null) rsi14.push({ time, value: Number(rsiArr[i].toFixed(2)) });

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

  return { ema20, ema50, rsi14, bbUpper, bbLower, macdLine, macdSignal, macdHistogram };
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

// ---------- Multi-Factor Technical + News Analysis ----------

async function analyzeStock(symbol, { includeAi = false } = {}) {
  const cleanSymbol = String(symbol || '').trim().toUpperCase();
  const cacheKey = `analysis:${cleanSymbol}`;
  const cached = !includeAi ? cache.get(cacheKey) : null;
  if (cached) return cached;

  const [chart, news] = await Promise.all([
    fetchChartData(cleanSymbol, '6mo', '1d'),
    fetchSymbolNews(cleanSymbol, 8),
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
  const rsiArr = calcRSI(closes, 14);
  const { macdLine, signalLine, histogram } = calcMACD(closes);
  const bollinger = calcBollinger(closes, 20, 2);
  const atr = calcATR(candles, 14) || price * 0.02;

  const ema20 = ema20Arr[lastIdx] ?? price;
  const ema50 = ema50Arr[lastIdx] ?? ema20;
  const rsi14 = rsiArr[lastIdx] ?? 50;
  const macdVal = macdLine[lastIdx] ?? 0;
  const signalVal = signalLine[lastIdx] ?? 0;
  const histVal = histogram[lastIdx] ?? 0;
  const prevHistVal = histogram[lastIdx - 1] ?? histVal;

  const recent20 = candles.slice(-20);
  const support20 = Math.min(...recent20.map((c) => c.low));
  const resistance20 = Math.max(...recent20.map((c) => c.high));

  const avgVol20 = volumes.slice(-21, -1).reduce((a, b) => a + b, 0) / Math.max(1, volumes.slice(-21, -1).length);
  const latestVol = chart.volume || volumes[lastIdx] || avgVol20;
  const volumeRatio = avgVol20 > 0 ? latestVol / avgVol20 : 1;

  const price20Ago = closes[Math.max(0, lastIdx - 20)];
  const momentum20d = price20Ago > 0 ? ((price - price20Ago) / price20Ago) * 100 : 0;

  // News sentiment summary
  const positiveNews = news.filter((n) => n.sentiment === 'positive');
  const negativeNews = news.filter((n) => n.sentiment === 'negative');
  const avgNewsScore = news.length
    ? news.reduce((acc, n) => acc + n.sentimentScore, 0) / news.length
    : 0;

  // --- Scoring Components (Total 0 - 100) ---
  // 1. Trend (0 - 30)
  let trendScore = 15;
  if (price > ema20) trendScore += 6;
  else trendScore -= 5;
  if (price > ema50) trendScore += 5;
  else trendScore -= 4;
  if (ema20 > ema50) trendScore += 4;
  else trendScore -= 3;
  trendScore = Math.max(0, Math.min(30, trendScore));

  // 2. Momentum (0 - 25)
  let momentumScore = 12;
  if (rsi14 >= 42 && rsi14 <= 66) momentumScore += 7;
  else if (rsi14 < 36) momentumScore += 6; // Oversold rebound setup
  else if (rsi14 > 75) momentumScore -= 6; // Overheated / pullback risk
  else if (rsi14 < 42) momentumScore -= 1;

  if (macdVal > signalVal) momentumScore += 4;
  else momentumScore -= 3;
  if (histVal > prevHistVal) momentumScore += 2;
  else momentumScore -= 1;
  momentumScore = Math.max(0, Math.min(25, momentumScore));

  // 3. Volume & Structure (0 - 20)
  let structureScore = 10;
  if (volumeRatio >= 1.25 && chart.changePercent >= 0) structureScore += 6;
  else if (volumeRatio >= 1.35 && chart.changePercent < -1.5) structureScore -= 5;
  else if (volumeRatio >= 1.0 && chart.changePercent > 0) structureScore += 3;

  if (bollinger) {
    if (bollinger.percentB >= 0.2 && bollinger.percentB <= 0.78) structureScore += 3;
    else if (bollinger.percentB < 0.15) structureScore += 2; // Near lower band support
    else if (bollinger.percentB > 0.95) structureScore -= 3; // Stretched above upper band
  }
  if (chart.changePercent > 0.3 && chart.changePercent < 6) structureScore += 1;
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

  // --- Actionable Trade Plan (Entry Zone, Target Price, Stop Loss) ---
  const anchorEntry = price > ema20 ? Math.max(ema20, price - atr * 0.55) : price;
  const entryLow = roundPrice(Math.max(support20 * 0.995, anchorEntry - atr * 0.35), chart.currency);
  const entryHigh = roundPrice(Math.max(entryLow, Math.min(price * 1.006, price + atr * 0.18)), chart.currency);
  const entryMid = (entryLow + entryHigh) / 2;

  const rawStop = Math.min(entryLow - atr * 1.15, support20 * 0.985);
  const stopLoss = roundPrice(Math.max(price * 0.86, Math.min(entryLow * 0.975, rawStop)), chart.currency);

  const riskPerShare = Math.max(atr * 0.8, entryMid - stopLoss);
  const targetMultiplier = signal === 'STRONG_BUY' ? 2.4 : signal === 'BUY' ? 2.1 : 1.7;
  const rawTarget = Math.max(
    resistance20 * 1.02,
    entryMid + riskPerShare * targetMultiplier
  );
  const targetPrice = roundPrice(rawTarget, chart.currency);

  const upsidePercent = price > 0 ? Number((((targetPrice - price) / price) * 100).toFixed(1)) : 0;
  const downsidePercent = price > 0 ? Number((((stopLoss - price) / price) * 100).toFixed(1)) : 0;
  const riskReward = riskPerShare > 0
    ? Number(((targetPrice - entryMid) / riskPerShare).toFixed(1))
    : 1.5;

  // --- Human-readable Thai Reasoning ---
  const reasons = [];
  const risks = [];

  if (price > ema20 && ema20 > ema50) {
    reasons.push(
      `โครงสร้างราคาเป็นขาขึ้นชัดเจน ราคาปัจจุบัน (${formatCurrency(price, chart.currency)}) ยืนเหนือทั้งเส้น EMA 20 (${formatCurrency(ema20, chart.currency)}) และ EMA 50 (${formatCurrency(ema50, chart.currency)})`
    );
  } else if (price > ema20) {
    reasons.push(
      `ราคากลับมายืนเหนือเส้นค่าเฉลี่ยระยะสั้น EMA 20 (${formatCurrency(ema20, chart.currency)}) เริ่มส่งสัญญาณฟื้นตัว`
    );
  } else if (rsi14 < 38) {
    reasons.push(
      `ราคาลงมาใกล้โซนแนวรับระยะสั้น (${formatCurrency(support20, chart.currency)}) พร้อม RSI อยู่ในเขตขายมากเกินไป (${rsi14.toFixed(1)}) มีลุ้นรีบาวด์ทางเทคนิค`
    );
  } else {
    risks.push(
      `ราคายังเคลื่อนไหวต่ำกว่าเส้น EMA 20 (${formatCurrency(ema20, chart.currency)}) แนะนำทยอยสะสมใกล้แนวรับหรือรอสัญญาณกลับตัว`
    );
  }

  if (rsi14 >= 42 && rsi14 <= 66) {
    reasons.push(
      `โมเมนตัมสมดุล RSI(14) อยู่ที่ ${rsi14.toFixed(1)} ยังมีพื้นที่ปรับขึ้นต่อโดยยังไม่เข้าเขตซื้อมากเกินไป (Overbought)`
    );
  } else if (rsi14 > 70) {
    risks.push(
      `RSI(14) สูงถึง ${rsi14.toFixed(1)} เข้าเขต Overbought ระวังแรงขายทำกำไรระยะสั้น แนะนำรอย่อตัวในโซน ${formatCurrency(entryLow, chart.currency)}–${formatCurrency(entryHigh, chart.currency)}`
    );
  }

  if (macdVal > signalVal && histVal >= prevHistVal) {
    reasons.push('สัญญาณ MACD อยู่เหนือเส้น Signal และ Histogram ขยายตัว สะท้อนแรงซื้อหนุนต่อเนื่อง');
  } else if (macdVal > signalVal) {
    reasons.push('MACD ยังคงยืนเหนือเส้น Signal รักษาภาพรวมโมเมนตัมเชิงบวก');
  } else {
    risks.push('MACD ยังอยู่ใต้เส้น Signal แรงส่งระยะสั้นยังต้องรอการยืนยัน');
  }

  if (volumeRatio >= 1.2 && chart.changePercent >= 0) {
    reasons.push(`ปริมาณการซื้อขายหนาแน่นกว่าค่าเฉลี่ย 20 วัน ${volumeRatio.toFixed(2)} เท่า สนับสนุนทิศทางขาขึ้น`);
  } else if (volumeRatio >= 1.3 && chart.changePercent < 0) {
    risks.push(`มีแรงขายพร้อมวอลุ่มสูงกว่าค่าเฉลี่ย ${volumeRatio.toFixed(2)} เท่า ควรตั้งจุดตัดขาดทุนที่ ${formatCurrency(stopLoss, chart.currency)} อย่างเคร่งครัด`);
  }

  if (positiveNews.length > negativeNews.length && positiveNews.length > 0) {
    reasons.push(
      `กระแสข่าวล่าสุดเป็นบวก (${positiveNews.length}/${news.length} ข่าว) เช่น “${positiveNews[0].title.slice(0, 88)}”`
    );
  } else if (negativeNews.length > positiveNews.length && negativeNews.length > 0) {
    risks.push(
      `มีข่าวเชิงลบกดดันระยะสั้น (${negativeNews.length}/${news.length} ข่าว) เช่น “${negativeNews[0].title.slice(0, 88)}”`
    );
  } else if (news.length > 0) {
    reasons.push(`กระแสข่าวล่าสุดอยู่ในระดับทรงตัว ไม่พบปัจจัยลบเฉพาะตัวที่รุนแรง (ติดตามข่าวล่าสุด ${news.length} รายการ)`);
  }

  if (risks.length === 0) {
    risks.push(
      `ควรบริหารความเสี่ยงด้วยการแบ่งไม้เข้าซื้อในโซน ${formatCurrency(entryLow, chart.currency)}–${formatCurrency(entryHigh, chart.currency)} และวางจุดตัดขาดทุนที่ ${formatCurrency(stopLoss, chart.currency)}`
    );
  }

  const headlineReason = reasons[0] || `วิเคราะห์จากราคาและแนวโน้มล่าสุดรอบ 20 วัน (${momentum20d >= 0 ? '+' : ''}${momentum20d.toFixed(1)}%)`;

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
      upsidePercent,
      downsidePercent,
      riskReward,
    },

    technicals: {
      ema20: Number(ema20.toFixed(2)),
      ema50: Number(ema50.toFixed(2)),
      rsi14: Number(rsi14.toFixed(1)),
      macd: Number(macdVal.toFixed(3)),
      macdSignal: Number(signalVal.toFixed(3)),
      macdHistogram: Number(histVal.toFixed(3)),
      atr14: Number(atr.toFixed(2)),
      support20: Number(support20.toFixed(2)),
      resistance20: Number(resistance20.toFixed(2)),
      volumeRatio: Number(volumeRatio.toFixed(2)),
      momentum20d: Number(momentum20d.toFixed(2)),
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
    // Non-fatal history write failure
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
 * Generates actionable BUY / SELL points on the chart by combining:
 * 1) Real timestamped news headlines & sentiment mapped directly to chart candles
 * 2) Technical swing confirmations (EMA20 reclaim/breakdown & RSI oversold/overbought)
 */
function generateChartBuySellSignals(candles = [], newsItems = [], currency = 'USD') {
  if (!candles.length) return [];

  const closes = candles.map((c) => c.close);
  const ema20Arr = calcEMA(closes, Math.min(20, Math.max(5, Math.floor(candles.length / 3))));
  const rsiArr = calcRSI(closes, 14);
  const { histogram: macdHist } = calcMACD(closes);

  const firstTimeMs = candles[0].time * 1000;
  const lastIdx = candles.length - 1;
  const signalsByBar = new Map();

  // Helper: map a real news timestamp to the closest visible chart candle
  function findBarIndexForTimestamp(tsMs) {
    if (!Number.isFinite(tsMs)) return lastIdx;
    // If news is newer than latest bar (e.g. after-hours / weekend), attach to latest bar
    if (tsMs >= candles[lastIdx].time * 1000) return lastIdx;
    // Ignore news older than visible chart range by > 3 days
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

  // 1. Aggregate real news sentiment per candle bar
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

    // Pick strongest matching headline for this bar
    const sorted = [...bucket].sort((a, b) => Math.abs(b.sentimentScore) - Math.abs(a.sentimentScore));
    const topNews = sorted[0];
    const isBuy = netScore > 0;

    const ema20 = ema20Arr[idx];
    const rsi = rsiArr[idx];
    const techAligned = isBuy
      ? (ema20 == null || bar.close >= ema20 * 0.985) && (rsi == null || rsi < 72)
      : (ema20 == null || bar.close <= ema20 * 1.015) || (rsi != null && rsi > 66);

    const source = techAligned ? 'NEWS+TECH' : 'NEWS';
    const confidence = techAligned ? 'สูง' : 'ปานกลาง';

    const reason = isBuy
      ? techAligned
        ? `ข่าวบวกจริง (${bucket.length} ข่าว) สอดคล้องแนวโน้มราคาที่ยืนรับได้ (${formatCurrency(bar.close, currency)})`
        : `มีข่าวบวกเด่นเข้ามากระตุ้น (${bucket.length} ข่าว) น่าจับตาจังหวะเข้าซื้อ`
      : techAligned
        ? `ข่าวลบจริง (${bucket.length} ข่าว) กดดันพร้อมสัญญาณเทคนิคอ่อนตัว (${formatCurrency(bar.close, currency)})`
        : `มีข่าวลบเข้ามากดดัน (${bucket.length} ข่าว) ควรระวังแรงขายทำกำไร`;

    signalsByBar.set(idx, {
      time: bar.time,
      type: isBuy ? 'BUY' : 'SELL',
      source,
      confidence,
      price: Number(bar.close.toFixed(2)),
      label: isBuy ? 'BUY ข่าวบวก' : 'SELL ข่าวลบ',
      headline: topNews.title,
      newsUrl: topNews.url,
      newsSource: topNews.source,
      publishedAt: topNews.publishedAt,
      sentimentScore: Number(netScore.toFixed(2)),
      newsCount: bucket.length,
      reason,
    });
  }

  // 2. Supplement clean technical swing Buy/Sell points across earlier bars (spaced >= 7 bars apart)
  let lastTechIdx = -10;
  let lastTechType = null;
  for (let i = 15; i < candles.length - 1; i += 1) {
    if (signalsByBar.has(i) || i - lastTechIdx < 7) continue;
    const bar = candles[i];
    const prev = candles[i - 1];
    const ema = ema20Arr[i];
    const prevEma = ema20Arr[i - 1];
    const rsi = rsiArr[i];
    const hist = macdHist[i];

    const bullishReclaim =
      ema != null &&
      prevEma != null &&
      prev.close < prevEma &&
      bar.close > ema &&
      bar.close > bar.open &&
      (rsi == null || rsi < 66);
    const oversoldBounce = rsi != null && rsiArr[i - 1] != null && rsiArr[i - 1] <= 36 && rsi > rsiArr[i - 1] && bar.close > bar.open;

    const bearishBreak =
      ema != null &&
      prevEma != null &&
      prev.close > prevEma &&
      bar.close < ema &&
      bar.close < bar.open &&
      (hist == null || hist < 0);
    const overboughtReject = rsi != null && rsiArr[i - 1] != null && rsiArr[i - 1] >= 71 && rsi < rsiArr[i - 1] && bar.close < bar.open;

    if ((bullishReclaim || oversoldBounce) && lastTechType !== 'BUY') {
      signalsByBar.set(i, {
        time: bar.time,
        type: 'BUY',
        source: 'TECH',
        confidence: 'ปานกลาง',
        price: Number(bar.close.toFixed(2)),
        label: 'BUY',
        headline: null,
        newsUrl: null,
        newsSource: 'Technical',
        publishedAt: bar.time * 1000,
        sentimentScore: 0,
        newsCount: 0,
        reason: oversoldBounce
          ? `จุดรีบาวด์จากเขต Oversold (RSI ${rsi.toFixed(1)}) ที่ ${formatCurrency(bar.close, currency)}`
          : `ราคาตัดกลับขึ้นยืนเหนือเส้น EMA 20 ที่ ${formatCurrency(bar.close, currency)}`,
      });
      lastTechIdx = i;
      lastTechType = 'BUY';
    } else if ((bearishBreak || overboughtReject) && lastTechType !== 'SELL') {
      signalsByBar.set(i, {
        time: bar.time,
        type: 'SELL',
        source: 'TECH',
        confidence: 'ปานกลาง',
        price: Number(bar.close.toFixed(2)),
        label: 'SELL',
        headline: null,
        newsUrl: null,
        newsSource: 'Technical',
        publishedAt: bar.time * 1000,
        sentimentScore: 0,
        newsCount: 0,
        reason: overboughtReject
          ? `จุดพักตัวจากเขต Overbought (RSI ${rsi.toFixed(1)}) ที่ ${formatCurrency(bar.close, currency)}`
          : `ราคาหลุดต่ำกว่าเส้น EMA 20 พร้อมแรงขายที่ ${formatCurrency(bar.close, currency)}`,
      });
      lastTechIdx = i;
      lastTechType = 'SELL';
    }
  }

  return Array.from(signalsByBar.values()).sort((a, b) => a.time - b.time);
}

module.exports = {
  computeIndicatorSeries,
  generateChartBuySellSignals,
  analyzeStock,
  generateAiDeepDive,
  getDailyRecommendations,
};
