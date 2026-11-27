// Backtester and live-signal resolver. Decisions are made on a daily close and filled at the next
// day's open (no look-ahead). Stops are checked against each day's low. Fees + slippage on both sides.
import { buyConditions, exitConditions, initialStop, scoreAt } from "./strategy.js";

export function runStrategy(bars, ind, btcBullByDate, P) {
  const cost = (P.feePct + P.slippagePct) / 100;
  let cash = 1;
  let units = 0;
  let inPos = false;
  let entry = null;
  let stop = null;
  let highest = null;
  let pending = null;
  let start = -1;
  let bhBase = null;
  let daysInPos = 0;
  const trades = [];
  const marks = [];
  const equity = [];
  let last = null;

  const exitAt = (b, price, reason) => {
    cash = units * price * (1 - cost);
    trades.push({
      entryDate: entry.date,
      entryPrice: entry.price,
      exitDate: b.date,
      exitPrice: price,
      reason,
      ret: (price / entry.price) * (1 - cost) ** 2 - 1,
      days: Math.round((Date.parse(b.date) - Date.parse(entry.date)) / 864e5),
    });
    marks.push({ date: b.date, type: "EXIT", price });
    units = 0;
    inPos = false;
    entry = null;
    stop = null;
  };

  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];

    // 1) Fill yesterday's decision at today's open.
    if (pending === "BUY" && !inPos) {
      units = (cash * (1 - cost)) / b.open;
      cash = 0;
      inPos = true;
      entry = { date: b.date, price: b.open };
      highest = b.open;
      stop = initialStop(b.open, ind.atr[i - 1], P);
      marks.push({ date: b.date, type: "BUY", price: b.open });
    } else if (pending === "EXIT" && inPos) {
      exitAt(b, b.open, "signal");
    }
    pending = null;

    // 2) Protective / trailing stop during the day.
    if (inPos) {
      if (b.open <= stop) exitAt(b, b.open, "stop (gap)");
      else if (b.low <= stop) exitAt(b, stop, "stop");
    }

    // 3) Evaluate the close.
    const btcBull = btcBullByDate ? (btcBullByDate.get(b.date) ?? null) : null;
    const s = scoreAt(i, bars, ind, btcBull);
    if (!s) continue;
    if (start < 0) {
      start = i;
      bhBase = b.close;
    }
    if (!inPos) {
      if (buyConditions(s, btcBull, P)) pending = "BUY";
    } else {
      highest = Math.max(highest, b.close);
      stop = Math.max(stop, highest - P.trailAtr * s.values.atr);
      if (exitConditions(s, P)) pending = "EXIT";
      daysInPos++;
    }
    equity.push({ date: b.date, value: cash + units * b.close, bh: b.close / bhBase });
    last = { i, score: s, btcBull, pending, inPos, stop, entry: entry && { ...entry } };
  }

  return { trades, marks, equity, last, start, daysInPos };
}

function maxDrawdown(values) {
  let peak = values[0];
  let worst = 0;
  for (const v of values) {
    peak = Math.max(peak, v);
    worst = Math.min(worst, v / peak - 1);
  }
  return worst;
}

/** How far to trust this coin's signals, judged by how the same rules did on its history. */
export function reliability(st) {
  if (!st || st.trades < 10) return { grade: "unknown", note: "Too few past trades to judge these rules on this coin." };
  if (st.totalReturn <= 0 || (st.profitFactor ?? 0) < 1.3) {
    return {
      grade: "poor",
      note: `These rules lost money or barely broke even on this coin's history (${(st.totalReturn * 100).toFixed(0)}%, profit factor ${st.profitFactor?.toFixed(2) ?? "—"}). Do not trade its signals.`,
    };
  }
  if ((st.profitFactor ?? 0) >= 2 && st.maxDrawdown > st.bhMaxDrawdown) {
    return { grade: "good", note: "Rules have a solid record on this coin, with shallower drawdowns than buy & hold." };
  }
  return { grade: "fair", note: "Rules made money on this coin, but with weaker or less consistent results." };
}

export function stats(run) {
  const eq = run.equity;
  if (eq.length < 2) return null;
  const first = eq[0];
  const last = eq.at(-1);
  const days = (Date.parse(last.date) - Date.parse(first.date)) / 864e5;
  const total = last.value / first.value - 1;
  const bh = last.bh / first.bh - 1;
  const wins = run.trades.filter((t) => t.ret > 0);
  const losses = run.trades.filter((t) => t.ret <= 0);
  const grossWin = wins.reduce((s, t) => s + t.ret, 0);
  const grossLoss = Math.abs(losses.reduce((s, t) => s + t.ret, 0));
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  return {
    from: first.date,
    to: last.date,
    years: days / 365,
    totalReturn: total,
    cagr: (1 + total) ** (365 / days) - 1,
    maxDrawdown: maxDrawdown(eq.map((e) => e.value)),
    bhReturn: bh,
    bhCagr: (1 + bh) ** (365 / days) - 1,
    bhMaxDrawdown: maxDrawdown(eq.map((e) => e.bh)),
    trades: run.trades.length,
    winRate: run.trades.length ? wins.length / run.trades.length : null,
    avgWin: mean(wins.map((t) => t.ret)),
    avgLoss: mean(losses.map((t) => t.ret)),
    profitFactor: grossLoss ? grossWin / grossLoss : null,
    bestTrade: run.trades.length ? Math.max(...run.trades.map((t) => t.ret)) : null,
    worstTrade: run.trades.length ? Math.min(...run.trades.map((t) => t.ret)) : null,
    avgHoldDays: mean(run.trades.map((t) => t.days)),
    exposure: run.daysInPos / eq.length,
  };
}

export function yearly(equity) {
  const years = new Map();
  let prev = equity[0];
  for (const e of equity) {
    const y = e.date.slice(0, 4);
    if (!years.has(y)) years.set(y, { year: y, base: prev, end: e });
    years.get(y).end = e;
    prev = e;
  }
  return [...years.values()].map(({ year, base, end }) => ({
    year,
    strategy: end.value / base.value - 1,
    buyHold: end.bh / base.bh - 1,
  }));
}

export function liveSignal(bars, ind, run, config) {
  const P = config.strategy;
  const A = config.account;
  const lastBar = bars.at(-1);
  const st = run.last;
  if (!st || st.i !== bars.length - 1) return { action: "NO DATA", reasons: ["Indicators not ready for the latest bar"] };
  const s = st.score;
  const lastTrade = run.trades.at(-1);
  const stoppedToday = lastTrade && lastTrade.exitDate === lastBar.date && lastTrade.reason.startsWith("stop");

  let action;
  let headline;
  if (st.pending === "BUY") {
    action = "BUY";
    headline = "All entry rules met at the close: buy at the next open.";
  } else if (st.pending === "EXIT") {
    action = "EXIT";
    headline =
      s.close < s.values.ema50
        ? "Close fell below the 50-day EMA: exit at the next open."
        : `Score dropped to ${s.total}: exit at the next open.`;
  } else if (stoppedToday) {
    action = "EXIT";
    headline = `Trailing stop hit at ${lastTrade.exitPrice.toFixed(4)}: position closed.`;
  } else if (st.inPos) {
    action = "HOLD";
    headline = "In a position and the trend is intact: keep holding, move the stop up as shown.";
  } else if (s.total >= P.watchScore) {
    action = "WATCH";
    headline = "Setup is forming but not all entry rules are met yet.";
  } else {
    action = "WAIT";
    headline = "No setup: conditions favour staying in cash.";
  }

  const close = lastBar.close;
  const atrNow = s.values.atr;
  const plan = {};
  if (action === "BUY" || action === "WATCH") {
    const stop = initialStop(close, atrNow, P);
    const riskPerUnit = close - stop;
    const riskUSD = (A.equityUSD * A.riskPerTradePct) / 100;
    let units = riskUSD / riskPerUnit;
    let value = units * close;
    const cap = (A.equityUSD * A.maxPositionPct) / 100;
    const capped = value > cap;
    if (capped) {
      value = cap;
      units = cap / close;
    }
    Object.assign(plan, {
      entry: close,
      stop,
      stopPct: stop / close - 1,
      target1R: close + riskPerUnit,
      target2R: close + 2 * riskPerUnit,
      units,
      positionUSD: value,
      riskUSD: units * riskPerUnit,
      capped,
    });
  }
  if (action === "HOLD") {
    Object.assign(plan, {
      entry: st.entry.price,
      entryDate: st.entry.date,
      stop: st.stop,
      stopPct: st.stop / close - 1,
      unrealized: close / st.entry.price - 1,
    });
  }

  const missing = [];
  if (action === "WATCH" || action === "WAIT") {
    const v = s.values;
    if (s.total < P.buyScore) missing.push(`score ${s.total} (needs ${P.buyScore}+)`);
    if (close <= v.sma200) missing.push(`close above 200-day average ${v.sma200.toFixed(4)}`);
    if (close <= v.ema20) missing.push(`close above 20-day EMA ${v.ema20.toFixed(4)}`);
    if (v.rsi >= P.rsiMaxEntry) missing.push(`RSI below ${P.rsiMaxEntry} (now ${v.rsi.toFixed(1)})`);
    if (P.maxExtensionPct != null && close > v.ema20 * (1 + P.maxExtensionPct / 100))
      missing.push(`price to cool off to within ${P.maxExtensionPct}% of the 20-day EMA`);
    if (st.btcBull === false) missing.push("Bitcoin back above its 200-day average");
  }

  return {
    action,
    headline,
    date: lastBar.date,
    close,
    score: s.total,
    maxScore: s.max,
    parts: s.parts,
    values: s.values,
    plan,
    missing,
  };
}
