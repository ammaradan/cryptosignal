// Signal rules. Each daily close gets a score from independent checks (trend, momentum,
// strength, BTC market filter). The same rules drive both the live signal and the backtest.
import { adx, atr, ema, macd, rsi, sma } from "./indicators.js";

export function computeIndicators(bars) {
  const c = bars.map((b) => b.close);
  const h = bars.map((b) => b.high);
  const l = bars.map((b) => b.low);
  return {
    ema20: ema(c, 20),
    ema50: ema(c, 50),
    sma50: sma(c, 50),
    sma200: sma(c, 200),
    rsi: rsi(c, 14),
    macd: macd(c),
    atr: atr(h, l, c, 14),
    adx: adx(h, l, c, 14),
  };
}

/** Score of bar i, or null while indicators are still warming up. btcBull: true / false / null (n/a). */
export function scoreAt(i, bars, ind, btcBull) {
  const close = bars[i].close;
  const v = {
    ema20: ind.ema20[i],
    ema50: ind.ema50[i],
    sma50: ind.sma50[i],
    sma50Before: ind.sma50[i - 10],
    sma200: ind.sma200[i],
    rsi: ind.rsi[i],
    hist: ind.macd.hist[i],
    atr: ind.atr[i],
    adx: ind.adx.adx[i],
    plusDI: ind.adx.plus[i],
    minusDI: ind.adx.minus[i],
  };
  if (Object.values(v).some((x) => x == null || !Number.isFinite(x))) return null;

  const parts = [];
  const add = (label, points, detail) => parts.push({ label, points, detail });

  add(
    "Long-term trend",
    close > v.sma200 ? 2 : -2,
    `Close ${close > v.sma200 ? "above" : "below"} 200-day average (${fmt(v.sma200)})`,
  );
  add(
    "Trend alignment",
    v.ema20 > v.ema50 ? 1 : -1,
    `20-day EMA ${v.ema20 > v.ema50 ? "above" : "below"} 50-day EMA (${fmt(v.ema20)} vs ${fmt(v.ema50)})`,
  );
  add(
    "50-day direction",
    v.sma50 > v.sma50Before ? 1 : -1,
    `50-day average ${v.sma50 > v.sma50Before ? "rising" : "falling"} over the last 10 days`,
  );
  add("MACD momentum", v.hist > 0 ? 1 : -1, `MACD histogram ${v.hist > 0 ? "positive" : "negative"} (${v.hist.toFixed(3)})`);

  let rsiPts = 0;
  let rsiNote = "neutral zone";
  if (v.rsi >= 50 && v.rsi <= 70) [rsiPts, rsiNote] = [1, "healthy bullish momentum"];
  else if (v.rsi > 75) [rsiPts, rsiNote] = [-1, "overheated, avoid chasing"];
  else if (v.rsi < 40) [rsiPts, rsiNote] = [-1, "weak momentum"];
  add("RSI(14)", rsiPts, `RSI ${v.rsi.toFixed(1)}: ${rsiNote}`);

  let adxPts = 0;
  let adxNote = `ADX ${v.adx.toFixed(1)}: no clear trend`;
  if (v.adx >= 20 && v.plusDI > v.minusDI) [adxPts, adxNote] = [1, `ADX ${v.adx.toFixed(1)}: buyers in control`];
  else if (v.adx >= 20) [adxPts, adxNote] = [-1, `ADX ${v.adx.toFixed(1)}: sellers in control`];
  add("Trend strength", adxPts, adxNote);

  if (btcBull !== null && btcBull !== undefined) {
    add("BTC market filter", btcBull ? 1 : -1, `Bitcoin ${btcBull ? "above" : "below"} its 200-day average`);
  }

  const total = parts.reduce((s, p) => s + p.points, 0);
  // Every check is worth 1 point except the long-term trend, worth 2.
  const max = parts.length + 1;
  return { total, max, parts, values: v, close };
}

export function buyConditions(s, btcBull, P) {
  const v = s.values;
  const notStretched = P.maxExtensionPct == null || s.close <= v.ema20 * (1 + P.maxExtensionPct / 100);
  return (
    s.total >= P.buyScore &&
    s.close > v.sma200 &&
    s.close > v.ema20 &&
    v.rsi < P.rsiMaxEntry &&
    notStretched &&
    btcBull !== false
  );
}

/** Initial stop: ATR-based, but never further than maxStopPct below the entry. */
export function initialStop(entry, atrValue, P) {
  const atrStop = entry - P.stopAtr * atrValue;
  return P.maxStopPct == null ? atrStop : Math.max(atrStop, entry * (1 - P.maxStopPct / 100));
}

export function exitConditions(s, P) {
  return s.close < s.values.ema50 || s.total <= P.exitScore;
}

function fmt(x) {
  return x >= 1000 ? x.toFixed(0) : x >= 1 ? x.toFixed(2) : x.toFixed(4);
}
