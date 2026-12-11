/* TradingView Lightweight Charts controller with Candlestick/Area, EMA 20/50, Bollinger Bands, Entry/Target/SL, RSI(14), MACD(12,26,9), and real-time live ticks */

class StockChartController {
  constructor(mainEl, rsiEl, macdEl) {
    this.mainEl = mainEl;
    this.rsiEl = rsiEl;
    this.macdEl = macdEl;
    this.chartType = 'candlestick';
    this.showEma = true;
    this.showBollinger = false;
    this.showLevels = true;
    this.showSignals = true;
    this.showTrendlines = true;
    this.showTrailingStop = true;
    this.theme = 'dark';
    this.lastChartData = null;
    this.lastTradePlan = null;
    this.lastSignals = [];
    this.lastTrendlines = null;
    this.priceLines = [];
    this.lastBar = null;

    this.initCharts();
    this.bindResize();
  }

  getPalette(theme) {
    const isLight = theme === 'light';
    return {
      bg: isLight ? '#f5f6f8' : '#07090c',
      text: isLight ? '#475569' : '#64748b',
      grid: isLight ? 'rgba(15, 23, 42, 0.045)' : 'rgba(255, 255, 255, 0.03)',
      border: isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.06)',
      bull: isLight ? '#059669' : '#10b981',
      bear: isLight ? '#e11d48' : '#f43f5e',
      bullVol: isLight ? 'rgba(5, 150, 105, 0.22)' : 'rgba(16, 185, 129, 0.22)',
      bearVol: isLight ? 'rgba(225, 29, 72, 0.2)' : 'rgba(244, 63, 94, 0.22)',
      bb: isLight ? 'rgba(14, 165, 233, 0.45)' : 'rgba(56, 189, 248, 0.35)',
    };
  }

  initCharts() {
    const palette = this.getPalette(this.theme);
    const LWC = window.LightweightCharts;

    this.mainChart = LWC.createChart(this.mainEl, {
      width: this.mainEl.clientWidth || 720,
      height: this.mainEl.clientHeight || 370,
      layout: {
        background: { type: LWC.ColorType.Solid, color: palette.bg },
        textColor: palette.text,
        fontFamily: "'IBM Plex Mono', monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: palette.grid },
        horzLines: { color: palette.grid },
      },
      crosshair: { mode: LWC.CrosshairMode.Normal },
      rightPriceScale: {
        borderColor: palette.border,
        scaleMargins: { top: 0.08, bottom: 0.22 },
      },
      timeScale: {
        borderColor: palette.border,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 7,
      },
    });

    this.volumeSeries = this.mainChart.addHistogramSeries({
      priceFormat: { type: 'volume' },
      priceScaleId: '',
    });
    this.volumeSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.82, bottom: 0 },
    });

    this.createMainPriceSeries();

    this.ema20Series = this.mainChart.addLineSeries({
      color: '#3b82f6',
      lineWidth: 1.5,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });

    this.ema50Series = this.mainChart.addLineSeries({
      color: '#eab308',
      lineWidth: 1.5,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });

    this.ema200Series = this.mainChart.addLineSeries({
      color: 'rgba(226, 232, 240, 0.55)',
      lineWidth: 1.8,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
    });

    this.trailingStopSeries = this.mainChart.addLineSeries({
      color: 'rgba(245, 158, 11, 0.85)',
      lineWidth: 1.4,
      lineStyle: LWC.LineStyle.Dashed,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      visible: this.showTrailingStop,
    });

    this.bbUpperSeries = this.mainChart.addLineSeries({
      color: palette.bb,
      lineWidth: 1,
      lineStyle: LWC.LineStyle.Dashed,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      visible: this.showBollinger,
    });

    this.bbLowerSeries = this.mainChart.addLineSeries({
      color: palette.bb,
      lineWidth: 1,
      lineStyle: LWC.LineStyle.Dashed,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      visible: this.showBollinger,
    });

    // Auto Trendlines (Diagonal Support & Resistance Rays)
    this.supportTrendSeries = this.mainChart.addLineSeries({
      color: 'rgba(16, 185, 129, 0.9)',
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      visible: this.showTrendlines,
    });

    this.resistanceTrendSeries = this.mainChart.addLineSeries({
      color: 'rgba(244, 63, 94, 0.9)',
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      visible: this.showTrendlines,
    });

    // RSI(14) sub-chart
    this.rsiChart = LWC.createChart(this.rsiEl, {
      width: this.rsiEl.clientWidth || 720,
      height: this.rsiEl.clientHeight || 110,
      layout: {
        background: { type: LWC.ColorType.Solid, color: palette.bg },
        textColor: palette.text,
        fontFamily: "'IBM Plex Mono', monospace",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: palette.grid },
        horzLines: { color: palette.grid },
      },
      rightPriceScale: {
        borderColor: palette.border,
        autoScale: true,
        scaleMargins: { top: 0.08, bottom: 0.08 },
      },
      timeScale: { visible: false, borderColor: palette.border },
    });

    this.rsiSeries = this.rsiChart.addLineSeries({
      color: '#38bdf8',
      lineWidth: 1.8,
      priceLineVisible: false,
      autoscaleInfoProvider: () => ({
        priceRange: { minValue: 15, maxValue: 85 },
      }),
    });

    this.rsiSeries.createPriceLine({
      price: 70,
      color: 'rgba(239, 68, 68, 0.55)',
      lineWidth: 1,
      lineStyle: LWC.LineStyle.Dashed,
      axisLabelVisible: true,
      title: 'OB',
    });
    this.rsiSeries.createPriceLine({
      price: 30,
      color: 'rgba(16, 185, 129, 0.55)',
      lineWidth: 1,
      lineStyle: LWC.LineStyle.Dashed,
      axisLabelVisible: true,
      title: 'OS',
    });

    // MACD(12, 26, 9) sub-chart
    if (this.macdEl) {
      this.macdChart = LWC.createChart(this.macdEl, {
        width: this.macdEl.clientWidth || 720,
        height: this.macdEl.clientHeight || 110,
        layout: {
          background: { type: LWC.ColorType.Solid, color: palette.bg },
          textColor: palette.text,
          fontFamily: "'IBM Plex Mono', monospace",
          fontSize: 11,
        },
        grid: {
          vertLines: { color: palette.grid },
          horzLines: { color: palette.grid },
        },
        rightPriceScale: {
          borderColor: palette.border,
          autoScale: true,
          scaleMargins: { top: 0.1, bottom: 0.1 },
        },
        timeScale: { visible: false, borderColor: palette.border },
      });

      this.macdHistSeries = this.macdChart.addHistogramSeries({
        priceLineVisible: false,
        lastValueVisible: false,
      });

      this.macdLineSeries = this.macdChart.addLineSeries({
        color: '#3b82f6',
        lineWidth: 1.6,
        priceLineVisible: false,
      });

      this.macdSignalSeries = this.macdChart.addLineSeries({
        color: '#f59e0b',
        lineWidth: 1.5,
        priceLineVisible: false,
      });
    }

    // Synchronize zoom/pan across main chart, RSI, and MACD
    this.mainChart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
      if (!range) return;
      if (this.rsiChart) this.rsiChart.timeScale().setVisibleLogicalRange(range);
      if (this.macdChart) this.macdChart.timeScale().setVisibleLogicalRange(range);
    });
  }

  createMainPriceSeries() {
    const palette = this.getPalette(this.theme);
    if (this.priceSeries) {
      this.clearPriceLines();
      this.mainChart.removeSeries(this.priceSeries);
    }

    if (this.chartType === 'area') {
      this.priceSeries = this.mainChart.addAreaSeries({
        lineColor: palette.bull,
        topColor: 'rgba(16, 185, 129, 0.28)',
        bottomColor: 'rgba(16, 185, 129, 0.01)',
        lineWidth: 2,
      });
    } else {
      this.priceSeries = this.mainChart.addCandlestickSeries({
        upColor: palette.bull,
        downColor: palette.bear,
        borderUpColor: palette.bull,
        borderDownColor: palette.bear,
        wickUpColor: palette.bull,
        wickDownColor: palette.bear,
      });
    }
  }

  bindResize() {
    const resize = () => {
      if (this.mainChart && this.mainEl.clientWidth > 0) {
        this.mainChart.applyOptions({ width: this.mainEl.clientWidth, height: this.mainEl.clientHeight });
      }
      if (this.rsiChart && this.rsiEl.clientWidth > 0) {
        this.rsiChart.applyOptions({ width: this.rsiEl.clientWidth, height: this.rsiEl.clientHeight });
      }
      if (this.macdChart && this.macdEl && this.macdEl.clientWidth > 0) {
        this.macdChart.applyOptions({ width: this.macdEl.clientWidth, height: this.macdEl.clientHeight });
      }
    };
    window.addEventListener('resize', resize);
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(resize);
      ro.observe(this.mainEl);
      if (this.macdEl) ro.observe(this.macdEl);
    }
  }

  applyTheme(theme) {
    this.theme = theme;
    const palette = this.getPalette(theme);
    const LWC = window.LightweightCharts;
    const common = {
      layout: {
        background: { type: LWC.ColorType.Solid, color: palette.bg },
        textColor: palette.text,
      },
      grid: {
        vertLines: { color: palette.grid },
        horzLines: { color: palette.grid },
      },
      rightPriceScale: { borderColor: palette.border },
      timeScale: { borderColor: palette.border },
    };
    this.mainChart.applyOptions(common);
    this.rsiChart.applyOptions(common);
    if (this.macdChart) this.macdChart.applyOptions(common);
  }

  setChartType(type) {
    if (this.chartType === type) return;
    this.chartType = type;
    this.createMainPriceSeries();
    if (this.lastChartData) {
      this.render(this.lastChartData, this.lastTradePlan);
    }
  }

  setShowEma(visible) {
    this.showEma = visible;
    this.ema20Series.applyOptions({ visible });
    this.ema50Series.applyOptions({ visible });
    this.ema200Series?.applyOptions({ visible });
  }

  setShowTrailingStop(visible) {
    this.showTrailingStop = visible;
    this.trailingStopSeries?.applyOptions({ visible });
  }

  setShowBollinger(visible) {
    this.showBollinger = visible;
    this.bbUpperSeries.applyOptions({ visible });
    this.bbLowerSeries.applyOptions({ visible });
  }

  setShowLevels(visible) {
    this.showLevels = visible;
    this.applyTradePlanLines(this.lastTradePlan);
  }

  setShowSignals(visible) {
    this.showSignals = visible;
    this.applySignalMarkers(this.lastSignals);
  }

  setShowTrendlines(visible) {
    this.showTrendlines = visible;
    this.supportTrendSeries?.applyOptions({ visible });
    this.resistanceTrendSeries?.applyOptions({ visible });
  }

  applyTrendlines(trendlines = null) {
    this.lastTrendlines = trendlines;
    const supPts = trendlines?.support?.points || [];
    const resPts = trendlines?.resistance?.points || [];
    this.supportTrendSeries?.setData(supPts);
    this.resistanceTrendSeries?.setData(resPts);
    this.supportTrendSeries?.applyOptions({ visible: this.showTrendlines && supPts.length >= 2 });
    this.resistanceTrendSeries?.applyOptions({ visible: this.showTrendlines && resPts.length >= 2 });
  }

  applySignalMarkers(signals = []) {
    this.lastSignals = Array.isArray(signals) ? signals : [];
    if (!this.priceSeries || typeof this.priceSeries.setMarkers !== 'function') return;

    if (!this.showSignals || !this.lastSignals.length) {
      this.priceSeries.setMarkers([]);
      return;
    }

    const markers = this.lastSignals
      .filter((s) => Number.isFinite(s.time))
      .sort((a, b) => a.time - b.time)
      .map((s) => {
        const isBuy = s.type === 'BUY';
        return {
          time: s.time,
          position: isBuy ? 'belowBar' : 'aboveBar',
          color: isBuy ? '#10b981' : '#f43f5e',
          shape: isBuy ? 'arrowUp' : 'arrowDown',
          text: s.label || (isBuy ? 'BUY' : 'SELL'),
        };
      });

    this.priceSeries.setMarkers(markers);
  }

  clearPriceLines() {
    if (!this.priceSeries) return;
    for (const line of this.priceLines) {
      try {
        this.priceSeries.removePriceLine(line);
      } catch {
        // Ignore removed lines
      }
    }
    this.priceLines = [];
  }

  applyTradePlanLines(tradePlan) {
    this.lastTradePlan = tradePlan;
    this.clearPriceLines();
    if (!this.showLevels || !tradePlan || !this.priceSeries) return;

    const LWC = window.LightweightCharts;
    const lines = [
      {
        price: tradePlan.targetPrice,
        color: '#10b981',
        lineWidth: 1.5,
        lineStyle: LWC.LineStyle.Dashed,
        axisLabelVisible: true,
        title: `เป้าหมาย ${tradePlan.targetPrice}`,
      },
      {
        price: tradePlan.entryHigh,
        color: '#38bdf8',
        lineWidth: 1.5,
        lineStyle: LWC.LineStyle.Dotted,
        axisLabelVisible: true,
        title: `โซนซื้อ ${tradePlan.entryLow}–${tradePlan.entryHigh}`,
      },
      {
        price: tradePlan.stopLoss,
        color: '#ef4444',
        lineWidth: 1.5,
        lineStyle: LWC.LineStyle.Dashed,
        axisLabelVisible: true,
        title: `ตัดขาดทุน ${tradePlan.stopLoss}`,
      },
    ];

    for (const cfg of lines) {
      if (Number.isFinite(cfg.price) && cfg.price > 0) {
        this.priceLines.push(this.priceSeries.createPriceLine(cfg));
      }
    }
  }

  render(chartData, tradePlan = null) {
    this.lastChartData = chartData;
    const palette = this.getPalette(this.theme);
    const candles = chartData.candles || [];
    if (!candles.length) return;

    this.lastBar = { ...candles[candles.length - 1] };

    if (this.chartType === 'area') {
      this.priceSeries.setData(candles.map((c) => ({ time: c.time, value: c.close })));
    } else {
      this.priceSeries.setData(
        candles.map((c) => ({ time: c.time, open: c.open, high: c.high, low: c.low, close: c.close }))
      );
    }

    this.volumeSeries.setData(
      candles.map((c) => ({
        time: c.time,
        value: c.volume,
        color: c.close >= c.open ? palette.bullVol : palette.bearVol,
      }))
    );

    const ind = chartData.indicators || {};
    this.ema20Series.setData(ind.ema20 || []);
    this.ema50Series.setData(ind.ema50 || []);
    this.ema200Series?.setData(ind.ema200 || []);
    this.ema20Series.applyOptions({ visible: this.showEma });
    this.ema50Series.applyOptions({ visible: this.showEma });
    this.ema200Series?.applyOptions({ visible: this.showEma });

    this.trailingStopSeries?.setData(ind.chandelierStop || []);
    this.trailingStopSeries?.applyOptions({ visible: this.showTrailingStop });

    this.bbUpperSeries.setData(ind.bbUpper || []);
    this.bbLowerSeries.setData(ind.bbLower || []);
    this.bbUpperSeries.applyOptions({ visible: this.showBollinger });
    this.bbLowerSeries.applyOptions({ visible: this.showBollinger });

    const rsiData = ind.rsi14 || [];
    this.rsiSeries.setData(rsiData);

    const rsiLabel = document.getElementById('rsi-live-value');
    if (rsiLabel && rsiData.length) {
      const latestRsi = rsiData[rsiData.length - 1].value;
      rsiLabel.textContent = latestRsi.toFixed(1);
      rsiLabel.className = `num ${latestRsi >= 70 ? 'negative' : latestRsi <= 30 ? 'positive' : ''}`;
    }

    if (this.macdChart) {
      const macdLine = ind.macdLine || [];
      const macdSignal = ind.macdSignal || [];
      const macdHist = ind.macdHistogram || [];
      this.macdHistSeries.setData(macdHist);
      this.macdLineSeries.setData(macdLine);
      this.macdSignalSeries.setData(macdSignal);

      const macdVal = document.getElementById('macd-live-value');
      if (macdVal && macdLine.length) {
        const latest = macdLine[macdLine.length - 1].value;
        macdVal.textContent = `${latest >= 0 ? '+' : ''}${latest.toFixed(3)}`;
        macdVal.className = `num ${latest >= 0 ? 'positive' : 'negative'}`;
      }
    }

    this.applyTradePlanLines(tradePlan || this.lastTradePlan);
    this.applyTrendlines(chartData.trendlines || null);
    this.applySignalMarkers(chartData.signals || []);
    this.mainChart.timeScale().fitContent();
    this.rsiChart.timeScale().fitContent();
    if (this.macdChart) this.macdChart.timeScale().fitContent();
  }

  updateLiveQuote(quote) {
    if (!this.lastBar || !quote || !Number.isFinite(quote.price) || !this.priceSeries) return;
    const livePrice = quote.price;
    this.lastBar.close = livePrice;
    this.lastBar.high = Math.max(this.lastBar.high, livePrice);
    this.lastBar.low = Math.min(this.lastBar.low, livePrice);

    if (this.chartType === 'area') {
      this.priceSeries.update({ time: this.lastBar.time, value: livePrice });
    } else {
      this.priceSeries.update({
        time: this.lastBar.time,
        open: this.lastBar.open,
        high: this.lastBar.high,
        low: this.lastBar.low,
        close: this.lastBar.close,
      });
    }
  }
}

window.StockChartController = StockChartController;
