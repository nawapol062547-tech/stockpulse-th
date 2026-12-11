const { cache } = require('../config');
const { fetchChartData } = require('./marketService');
const {
  calcEMA,
  calcRSI,
  calcATRSeries,
  calcMACD,
  detectCandlestickPattern,
} = require('./analysisService');

const INITIAL_CASH = 10000;
const FEE_RATE = 0.001; // 0.10% commission + slippage per side

function calcSMA(vals, period) {
  const out = new Array(vals.length).fill(null);
  let sum = 0;
  for (let i = 0; i < vals.length; i += 1) {
    sum += vals[i];
    if (i >= period) sum -= vals[i - period];
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

function summarizeRun(id, label, curve, trades, startIdx, endIdx, candles, inMarketDays) {
  const years = Math.max(0.1, (candles[endIdx].time - candles[startIdx].time) / (365.25 * 86400));
  const finalEq = curve[curve.length - 1]?.equity ?? INITIAL_CASH;
  const totalReturnPct = ((finalEq - INITIAL_CASH) / INITIAL_CASH) * 100;
  const cagrPct = (Math.pow(Math.max(0.01, finalEq / INITIAL_CASH), 1 / years) - 1) * 100;

  let peak = INITIAL_CASH;
  let maxDd = 0;
  for (const pt of curve) {
    if (pt.equity > peak) peak = pt.equity;
    const dd = (pt.equity - peak) / peak;
    if (dd < maxDd) maxDd = dd;
  }

  const rets = [];
  for (let i = 1; i < curve.length; i += 1) {
    rets.push((curve[i].equity - curve[i - 1].equity) / Math.max(1, curve[i - 1].equity));
  }
  const mean = rets.length ? rets.reduce((a, b) => a + b, 0) / rets.length : 0;
  const std = rets.length
    ? Math.sqrt(rets.reduce((a, r) => a + (r - mean) ** 2, 0) / rets.length)
    : 0;
  const sharpe = std > 0 ? (mean / std) * Math.sqrt(252) : 0;
  const calmar = Math.abs(maxDd) > 0 ? cagrPct / (Math.abs(maxDd) * 100) : 0;

  const wins = trades.filter((t) => t.pnlPct > 0);
  const losses = trades.filter((t) => t.pnlPct <= 0);
  const winRatePct = trades.length ? (wins.length / trades.length) * 100 : 0;
  const grossWin = wins.reduce((a, t) => a + Math.max(0, t.pnlDollar), 0);
  const grossLoss = Math.abs(losses.reduce((a, t) => a + Math.min(0, t.pnlDollar), 0));
  const profitFactor = grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? 99 : 0;

  return {
    id,
    label,
    initialCapital: INITIAL_CASH,
    finalEquity: Number(finalEq.toFixed(2)),
    totalReturnPct: Number(totalReturnPct.toFixed(1)),
    cagrPct: Number(cagrPct.toFixed(1)),
    maxDrawdownPct: Number((maxDd * 100).toFixed(1)),
    sharpe: Number(sharpe.toFixed(2)),
    calmar: Number(calmar.toFixed(2)),
    tradesCount: trades.length,
    winRatePct: Number(winRatePct.toFixed(1)),
    profitFactor: Number(profitFactor.toFixed(2)),
    exposurePct: Number(((inMarketDays / Math.max(1, endIdx - startIdx + 1)) * 100).toFixed(1)),
  };
}

function downsampleCurve(curve, maxPoints = 120) {
  if (curve.length <= maxPoints) {
    return curve.map((p) => ({ date: p.date, equity: Number(p.equity.toFixed(2)) }));
  }
  const step = (curve.length - 1) / (maxPoints - 1);
  const out = [];
  for (let i = 0; i < maxPoints; i += 1) {
    const pt = curve[Math.round(i * step)];
    out.push({ date: pt.date, equity: Number(pt.equity.toFixed(2)) });
  }
  return out;
}

/**
 * Strictly causal backtest engine running on real OHLCV daily candles:
 * Compares Buy & Hold vs V2 (EMA200 Regime + Volume-Confirmed Candle + ATR Trailing) vs V3 (50% Core EMA200 + 50% Tactical Swing)
 */
function runBacktestOnCandles(candles, requestedYears = 5) {
  if (!candles || candles.length < 60) {
    throw new Error('ข้อมูลย้อนหลังไม่เพียงพอสำหรับการทดสอบ (ต้องมีอย่างน้อย 60 วัน)');
  }

  const closes = candles.map((c) => c.close);
  const volumes = candles.map((c) => c.volume || 0);
  const ema20 = calcEMA(closes, 20);
  const ema50 = calcEMA(closes, 50);
  const ema200 = calcEMA(closes, Math.min(200, Math.floor(candles.length * 0.45)));
  const rsi14 = calcRSI(closes, 14);
  const atr14 = calcATRSeries(candles, 14);
  const { histogram: macdHist } = calcMACD(closes);
  const volSma20 = calcSMA(volumes, 20);

  const endIdx = candles.length - 1;
  const targetStartTs = candles[endIdx].time - requestedYears * 365.25 * 86400;
  const warmupMin = Math.min(205, Math.floor(candles.length * 0.48));
  let startIdx = warmupMin;
  for (let i = warmupMin; i < endIdx - 20; i += 1) {
    if (candles[i].time >= targetStartTs) {
      startIdx = i;
      break;
    }
  }

  const dateOf = (idx) => new Date(candles[idx].time * 1000).toISOString().slice(0, 10);

  // 1. Buy & Hold
  const bhEntry = candles[startIdx].open * (1 + FEE_RATE);
  const bhShares = INITIAL_CASH / bhEntry;
  const bhCurve = [];
  for (let i = startIdx; i <= endIdx; i += 1) {
    bhCurve.push({ date: dateOf(i), equity: bhShares * candles[i].close });
  }
  const bhSummary = summarizeRun(
    'buyHold',
    'Buy & Hold (ถือยาว)',
    bhCurve,
    [
      {
        pnlPct: ((candles[endIdx].close - bhEntry) / bhEntry) * 100,
        pnlDollar: bhShares * candles[endIdx].close - INITIAL_CASH,
      },
    ],
    startIdx,
    endIdx,
    candles,
    endIdx - startIdx + 1
  );

  // 2. V2: EMA200 Regime + Volume-Confirmed Candlestick + Chandelier ATR Trailing Stop
  let v2Cash = INITIAL_CASH;
  let v2Shares = 0;
  let v2Entry = 0;
  let v2EntryDate = '';
  let v2EntryReason = '';
  let v2Peak = 0;
  let v2Below50 = 0;
  let v2Pending = null;
  let v2Days = 0;
  const v2Curve = [];
  const v2Trades = [];

  for (let i = startIdx; i <= endIdx; i += 1) {
    const bar = candles[i];
    if (v2Pending) {
      if (v2Pending.type === 'BUY' && v2Shares === 0) {
        const p = bar.open * (1 + FEE_RATE);
        v2Shares = v2Cash / p;
        v2Entry = p;
        v2EntryDate = dateOf(i);
        v2EntryReason = v2Pending.reason;
        v2Peak = bar.high;
        v2Below50 = 0;
        v2Cash = 0;
      } else if (v2Pending.type === 'SELL' && v2Shares > 0) {
        const p = bar.open * (1 - FEE_RATE);
        const proceeds = v2Shares * p;
        v2Trades.push({
          entryDate: v2EntryDate,
          exitDate: dateOf(i),
          entryPrice: Number(v2Entry.toFixed(2)),
          exitPrice: Number(p.toFixed(2)),
          entryReason: v2EntryReason,
          exitReason: v2Pending.reason,
          pnlPct: Number((((p - v2Entry) / v2Entry) * 100).toFixed(2)),
          pnlDollar: Number((proceeds - v2Shares * v2Entry).toFixed(2)),
        });
        v2Cash = proceeds;
        v2Shares = 0;
        v2Peak = 0;
      }
      v2Pending = null;
    }

    if (v2Shares > 0) {
      v2Days += 1;
      if (bar.high > v2Peak) v2Peak = bar.high;
      if (ema50[i] != null && bar.close < ema50[i]) v2Below50 += 1;
      else v2Below50 = 0;
    }

    v2Curve.push({ date: dateOf(i), equity: v2Cash + v2Shares * bar.close });
    if (i === endIdx) break;

    const e200 = ema200[i] ?? ema50[i] ?? bar.close;
    const e50 = ema50[i] ?? ema20[i] ?? bar.close;
    const e20 = ema20[i] ?? bar.close;
    const atr = atr14[i] ?? bar.close * 0.02;
    const rsi = rsi14[i] ?? 50;
    const inBull = bar.close > e200 && e50 >= e200 * 0.98;
    const pat = detectCandlestickPattern(candles, i);
    const volOk = !volSma20[i] || bar.volume >= volSma20[i] * 1.0;

    if (v2Shares === 0) {
      if (inBull && pat && pat.type === 'BUY' && volOk && rsi < 72) {
        v2Pending = { type: 'BUY', reason: `แท่งเทียน ${pat.nameEn}` };
      } else if (
        inBull &&
        bar.close > e20 &&
        bar.close > e50 &&
        (candles[i - 1].close <= (ema20[i - 1] ?? e20) || candles[i - 1].close <= (ema50[i - 1] ?? e50))
      ) {
        v2Pending = { type: 'BUY', reason: 'ยืนเหนือ EMA20/50 (ขาขึ้นใหญ่)' };
      } else if (rsi < 34 && pat && pat.type === 'BUY' && pat.strength >= 2) {
        v2Pending = { type: 'BUY', reason: `Oversold ${pat.nameEn}` };
      }
    } else {
      const mult = bar.close > e200 ? 4.0 : 2.5;
      const trail = v2Peak - atr * mult;
      if (bar.close < trail) {
        v2Pending = { type: 'SELL', reason: `ATR Trailing Stop (${mult}x)` };
      } else if (v2Below50 >= 3 && bar.close < e200 && (macdHist[i] ?? 0) < 0) {
        v2Pending = { type: 'SELL', reason: 'หลุด EMA50/200 (เปลี่ยนเทรนด์)' };
      }
    }
  }

  const v2Summary = summarizeRun(
    'v2',
    'V2: EMA200 + แท่งเทียน + ATR Stop',
    v2Curve,
    v2Trades,
    startIdx,
    endIdx,
    candles,
    v2Days
  );

  // 3. V3 Hybrid: 50% Core (EMA200 Regime) + 50% Tactical Swing (Candle + ATR Trailing + Blowoff Take-Profit)
  let cCash = INITIAL_CASH * 0.5;
  let cShares = 0;
  let cAbove = 0;
  let cBelow = 0;
  let cPending = null;

  let sCash = INITIAL_CASH * 0.5;
  let sShares = 0;
  let sEntry = 0;
  let sEntryDate = '';
  let sEntryReason = '';
  let sPeak = 0;
  let sBelow50 = 0;
  let sPending = null;

  let v3Days = 0;
  const v3Curve = [];
  const v3Trades = [];

  for (let i = startIdx; i <= endIdx; i += 1) {
    const bar = candles[i];

    if (cPending === 'BUY' && cShares === 0) {
      cShares = cCash / (bar.open * (1 + FEE_RATE));
      cCash = 0;
    } else if (cPending === 'SELL' && cShares > 0) {
      cCash = cShares * (bar.open * (1 - FEE_RATE));
      cShares = 0;
    }
    cPending = null;

    if (sPending) {
      if (sPending.type === 'BUY' && sShares === 0) {
        const p = bar.open * (1 + FEE_RATE);
        sShares = sCash / p;
        sEntry = p;
        sEntryDate = dateOf(i);
        sEntryReason = sPending.reason;
        sPeak = bar.high;
        sBelow50 = 0;
        sCash = 0;
      } else if (sPending.type === 'SELL' && sShares > 0) {
        const p = bar.open * (1 - FEE_RATE);
        const proceeds = sShares * p;
        v3Trades.push({
          entryDate: sEntryDate,
          exitDate: dateOf(i),
          entryPrice: Number(sEntry.toFixed(2)),
          exitPrice: Number(p.toFixed(2)),
          entryReason: sEntryReason,
          exitReason: sPending.reason,
          pnlPct: Number((((p - sEntry) / sEntry) * 100).toFixed(2)),
          pnlDollar: Number((proceeds - sShares * sEntry).toFixed(2)),
        });
        sCash = proceeds;
        sShares = 0;
        sPeak = 0;
      }
      sPending = null;
    }

    if (cShares > 0 || sShares > 0) v3Days += 1;
    v3Curve.push({
      date: dateOf(i),
      equity: cCash + cShares * bar.close + sCash + sShares * bar.close,
    });
    if (i === endIdx) break;

    const e200 = ema200[i] ?? ema50[i] ?? bar.close;
    const e50 = ema50[i] ?? ema20[i] ?? bar.close;
    const e20 = ema20[i] ?? bar.close;
    const atr = atr14[i] ?? bar.close * 0.02;
    const rsi = rsi14[i] ?? 50;

    if (bar.close > e200) {
      cAbove += 1;
      cBelow = 0;
    } else {
      cBelow += 1;
      cAbove = 0;
    }
    if (cShares === 0 && cAbove >= 2) cPending = 'BUY';
    if (cShares > 0 && cBelow >= 5) cPending = 'SELL';

    if (sShares > 0) {
      if (bar.high > sPeak) sPeak = bar.high;
      if (bar.close < e50) sBelow50 += 1;
      else sBelow50 = 0;
    }

    const pat = detectCandlestickPattern(candles, i);
    const inBull = bar.close > e200;

    if (sShares === 0) {
      if (inBull && pat && pat.type === 'BUY' && rsi < 70) {
        sPending = { type: 'BUY', reason: `Swing ${pat.nameEn}` };
      } else if (inBull && bar.close > e20 && candles[i - 1].close <= (ema20[i - 1] ?? e20)) {
        sPending = { type: 'BUY', reason: 'Swing EMA20 Reclaim' };
      } else if (rsi < 34 && pat && pat.type === 'BUY') {
        sPending = { type: 'BUY', reason: `Oversold ${pat.nameEn}` };
      }
    } else {
      const trail = sPeak - atr * 3.5;
      if (rsi > 78 && pat && pat.type === 'SELL') {
        sPending = { type: 'SELL', reason: `Take Profit (${pat.nameEn} + RSI>78)` };
      } else if (bar.close < trail) {
        sPending = { type: 'SELL', reason: 'ATR Trailing Stop (3.5x)' };
      } else if (sBelow50 >= 3 && bar.close < e200) {
        sPending = { type: 'SELL', reason: 'หลุด EMA50/200' };
      }
    }
  }

  const v3Summary = summarizeRun(
    'v3',
    'V3: Hybrid (50% Core + 50% Swing)',
    v3Curve,
    v3Trades,
    startIdx,
    endIdx,
    candles,
    v3Days
  );

  const sampledBh = downsampleCurve(bhCurve, 100);
  const sampledV2 = downsampleCurve(v2Curve, 100);
  const sampledV3 = downsampleCurve(v3Curve, 100);

  return {
    startDate: dateOf(startIdx),
    endDate: dateOf(endIdx),
    barsTested: endIdx - startIdx + 1,
    initialCapital: INITIAL_CASH,
    feePercentPerSide: 0.1,
    strategies: [bhSummary, v2Summary, v3Summary],
    curves: {
      dates: sampledBh.map((p) => p.date),
      buyHold: sampledBh.map((p) => p.equity),
      v2: sampledV2.map((p) => p.equity),
      v3: sampledV3.map((p) => p.equity),
    },
    recentTrades: v2Trades.slice(-6).reverse(),
  };
}

async function runSymbolBacktest(symbol, yearsParam = 5) {
  const cleanSym = String(symbol || '').trim().toUpperCase();
  const years = [1, 3, 5, 10, 20].includes(Number(yearsParam)) ? Number(yearsParam) : 5;
  const cacheKey = `backtest:${cleanSym}:${years}`;
  const cached = cache.get(cacheKey);
  if (cached) return cached;

  // Fetch extra warmup window so EMA200 is ready from day 1 of the requested period
  const fetchRange = years <= 1 ? '2y' : years <= 3 ? '5y' : years <= 5 ? '10y' : '20y';
  const chart = await fetchChartData(cleanSym, fetchRange, '1d');
  const result = runBacktestOnCandles(chart.candles, years);

  const payload = {
    symbol: chart.symbol,
    displaySymbol: chart.displaySymbol,
    name: chart.name,
    currency: chart.currency,
    requestedYears: years,
    ...result,
  };

  return cache.set(cacheKey, payload, 300000); // 5 min cache
}

module.exports = {
  runBacktestOnCandles,
  runSymbolBacktest,
};
