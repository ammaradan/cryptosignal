// Self-contained HTML dashboard (no external scripts or fonts): signal cards, price charts with
// past entries/exits, equity curves against buy & hold, and the full backtest numbers.
import { pct, price } from "./terminal.js";

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);

const ACTION_CLASS = { BUY: "buy", HOLD: "hold", EXIT: "exit", WATCH: "watch", WAIT: "wait" };

function priceChart(r, days = 240) {
  const W = 880;
  const H = 300;
  const L = 8;
  const R = 64;
  const T = 12;
  const B = 24;
  const n = Math.min(days, r.bars.length);
  const off = r.bars.length - n;
  const bars = r.bars.slice(off);
  const line = (arr) => arr.slice(off);
  const ema20 = line(r.ind.ema20);
  const ema50 = line(r.ind.ema50);
  const sma200 = line(r.ind.sma200);
  const stopLevel = r.signal.plan?.stop;
  const all = [
    ...bars.flatMap((b) => [b.high, b.low]),
    ...[ema20, ema50, sma200].flat().filter((x) => x != null),
    ...(stopLevel ? [stopLevel] : []),
  ];
  const lo = Math.min(...all) * 0.98;
  const hi = Math.max(...all) * 1.02;
  const step = (W - L - R) / n;
  const x = (i) => L + i * step + step / 2;
  const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);

  const grid = [];
  for (let k = 0; k <= 4; k++) {
    const v = lo + ((hi - lo) * k) / 4;
    grid.push(
      `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${W - R + 6}" y="${y(v) + 4}" class="axis">${price(v)}</text>`,
    );
  }
  let lastMonth = "";
  bars.forEach((b, i) => {
    const m = b.date.slice(0, 7);
    if (m !== lastMonth && b.date.slice(8) <= "07") {
      grid.push(`<text x="${x(i)}" y="${H - 6}" class="axis" text-anchor="middle">${b.date.slice(2, 7)}</text>`);
    }
    lastMonth = m;
  });

  const candles = bars
    .map((b, i) => {
      const up = b.close >= b.open;
      const top = y(Math.max(b.open, b.close));
      const h = Math.max(1, Math.abs(y(b.open) - y(b.close)));
      const w = Math.max(1, step * 0.6);
      return `<line x1="${x(i)}" x2="${x(i)}" y1="${y(b.high)}" y2="${y(b.low)}" class="${up ? "wick-up" : "wick-dn"}"/><rect x="${x(i) - w / 2}" y="${top}" width="${w}" height="${h}" class="${up ? "up" : "dn"}"/>`;
    })
    .join("");
  const poly = (arr, cls) => {
    const pts = arr.map((v, i) => (v == null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter(Boolean);
    return pts.length ? `<polyline points="${pts.join(" ")}" class="${cls}"/>` : "";
  };
  const index = new Map(bars.map((b, i) => [b.date, i]));
  const marks = r.run.marks
    .filter((m) => index.has(m.date))
    .map((m) => {
      const i = index.get(m.date);
      const b = bars[i];
      if (m.type === "BUY") {
        const yy = y(b.low) + 6;
        return `<path d="M${x(i)},${yy} l-5,9 h10 z" class="mark-buy"><title>BUY ${m.date} @ ${price(m.price)}</title></path>`;
      }
      const yy = y(b.high) - 6;
      return `<path d="M${x(i)},${yy} l-5,-9 h10 z" class="mark-exit"><title>EXIT ${m.date} @ ${price(m.price)}</title></path>`;
    })
    .join("");
  const stop = stopLevel
    ? `<line x1="${L}" x2="${W - R}" y1="${y(stopLevel)}" y2="${y(stopLevel)}" class="stop"/><text x="${L + 4}" y="${y(stopLevel) - 4}" class="stop-label">${r.signal.action === "HOLD" ? "trailing stop" : "stop if bought"} ${price(stopLevel)}</text>`
    : "";

  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="${esc(r.coin.symbol)} price chart">${grid.join("")}${candles}${poly(sma200, "ma200")}${poly(ema50, "ma50")}${poly(ema20, "ma20")}${stop}${marks}</svg>`;
}

function equityChart(r) {
  const W = 880;
  const H = 200;
  const L = 8;
  const R = 64;
  const T = 10;
  const B = 22;
  const eq = r.run.equity;
  const vals = eq.flatMap((e) => [e.value, e.bh]).map(Math.log);
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const x = (i) => L + (i / (eq.length - 1)) * (W - L - R);
  const y = (v) => T + (1 - (Math.log(v) - lo) / (hi - lo || 1)) * (H - T - B);
  const pts = (key) => eq.map((e, i) => `${x(i).toFixed(1)},${y(e[key]).toFixed(1)}`).join(" ");
  const grid = [];
  for (let k = 0; k <= 4; k++) {
    const v = Math.exp(lo + ((hi - lo) * k) / 4);
    grid.push(
      `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${W - R + 6}" y="${y(v) + 4}" class="axis">${v >= 10 ? v.toFixed(0) : v.toFixed(2)}x</text>`,
    );
  }
  let lastYear = "";
  eq.forEach((e, i) => {
    const yr = e.date.slice(0, 4);
    if (yr !== lastYear) grid.push(`<text x="${x(i)}" y="${H - 5}" class="axis" text-anchor="middle">${yr}</text>`);
    lastYear = yr;
  });
  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="${esc(r.coin.symbol)} equity curve">${grid.join("")}<polyline points="${pts("bh")}" class="eq-bh"/><polyline points="${pts("value")}" class="eq-strat"/></svg>`;
}

function card(r, config) {
  if (r.error) {
    return `<section class="coin"><h2>${esc(r.coin.name)} <span class="sym">${esc(r.coin.symbol)}</span></h2><p class="error">Could not analyse: ${esc(r.error)}</p></section>`;
  }
  const s = r.signal;
  const st = r.stats;
  const p = s.plan;
  const cls = ACTION_CLASS[s.action] ?? "wait";

  let planHtml = "";
  if (s.action === "BUY" || s.action === "WATCH") {
    planHtml = `<dl class="plan">
      <div><dt>${s.action === "BUY" ? "Entry (next open)" : "Entry if triggered"}</dt><dd>~${price(p.entry)}</dd></div>
      <div><dt>Stop-loss</dt><dd>${price(p.stop)} <small>${pct(p.stopPct)}</small></dd></div>
      <div><dt>1R / 2R levels</dt><dd>${price(p.target1R)} / ${price(p.target2R)}</dd></div>
      <div><dt>Position size</dt><dd>${p.units.toFixed(4)} <small>${price(p.positionUSD)} USD${p.capped ? ", capped" : ""}</small></dd></div>
      <div><dt>Money at risk</dt><dd>${p.riskUSD.toFixed(2)} USD <small>of ${config.account.equityUSD}</small></dd></div>
    </dl>`;
  } else if (s.action === "HOLD") {
    planHtml = `<dl class="plan">
      <div><dt>Entered</dt><dd>${esc(p.entryDate)} at ${price(p.entry)}</dd></div>
      <div><dt>Open P/L</dt><dd class="${p.unrealized >= 0 ? "pos" : "neg"}">${pct(p.unrealized)}</dd></div>
      <div><dt>Trailing stop</dt><dd>${price(p.stop)} <small>${pct(p.stopPct)}</small></dd></div>
    </dl>`;
  }

  const parts = s.parts
    .map(
      (pt) =>
        `<li><span class="pts ${pt.points > 0 ? "pos" : pt.points < 0 ? "neg" : ""}">${pt.points > 0 ? "+" : ""}${pt.points}</span><span class="lbl">${esc(pt.label)}</span><span class="det">${esc(pt.detail)}</span></li>`,
    )
    .join("");
  const years = r.yearly
    .map(
      (y) =>
        `<tr><td>${y.year}</td><td class="${y.strategy >= 0 ? "pos" : "neg"}">${pct(y.strategy, 0)}</td><td class="${y.buyHold >= 0 ? "pos" : "neg"}">${pct(y.buyHold, 0)}</td></tr>`,
    )
    .join("");
  const recent = r.run.trades
    .slice(-8)
    .reverse()
    .map(
      (t) =>
        `<tr><td>${t.entryDate}</td><td>${price(t.entryPrice)}</td><td>${t.exitDate}</td><td>${price(t.exitPrice)}</td><td>${t.days}d</td><td>${esc(t.reason)}</td><td class="${t.ret >= 0 ? "pos" : "neg"}">${pct(t.ret)}</td></tr>`,
    )
    .join("");

  return `<section class="coin" id="${esc(r.coin.symbol)}">
  <header class="coin-head">
    <div>
      <h2>${esc(r.coin.name)} <span class="sym">${esc(r.coin.symbol)}</span></h2>
      <p class="close"><span id="price-${esc(r.coin.symbol)}">${price(s.close)}</span> <span class="live-tag" id="livetag-${esc(r.coin.symbol)}">LIVE</span> <small>as of completed daily candle ${esc(s.date)} UTC</small></p>
    </div>
    <div class="signal ${cls}"><span class="action">${s.action}</span><span class="score">score ${s.score} / ${s.maxScore}</span></div>
  </header>
  <p class="headline">${esc(s.headline)}</p>
  <p class="trust ${r.reliability.grade}"><strong>Track record on this coin: ${r.reliability.grade}.</strong> ${esc(r.reliability.note)}</p>
  ${planHtml}
  ${s.missing.length ? `<p class="missing"><strong>Waiting for:</strong> ${esc(s.missing.join("; "))}</p>` : ""}
  <div class="cols">
    <div>
      <h3>Why this score</h3>
      <ul class="parts">${parts}</ul>
    </div>
    <div>
      <h3>Backtest ${esc(st.from)} → ${esc(st.to)} <small>(${st.years.toFixed(1)} years)</small></h3>
      <table class="kv">
        <tr><th></th><th>Strategy</th><th>Buy &amp; hold</th></tr>
        <tr><td>Total return</td><td class="${st.totalReturn >= 0 ? "pos" : "neg"}">${pct(st.totalReturn, 0)}</td><td class="${st.bhReturn >= 0 ? "pos" : "neg"}">${pct(st.bhReturn, 0)}</td></tr>
        <tr><td>Per year (CAGR)</td><td>${pct(st.cagr)}</td><td>${pct(st.bhCagr)}</td></tr>
        <tr><td>Worst drawdown</td><td class="neg">${pct(st.maxDrawdown)}</td><td class="neg">${pct(st.bhMaxDrawdown)}</td></tr>
        <tr><td>Trades / win rate</td><td colspan="2">${st.trades} trades · ${st.winRate == null ? "—" : `${Math.round(st.winRate * 100)}% winners`}</td></tr>
        <tr><td>Avg win / avg loss</td><td colspan="2">${pct(st.avgWin)} / ${pct(st.avgLoss)}</td></tr>
        <tr><td>Profit factor</td><td colspan="2">${st.profitFactor?.toFixed(2) ?? "—"}</td></tr>
        <tr><td>Time in market</td><td colspan="2">${Math.round(st.exposure * 100)}% · avg hold ${st.avgHoldDays?.toFixed(0) ?? "—"} days</td></tr>
      </table>
    </div>
  </div>
  <h3>Last 8 months <small>▲ past entries · ▼ past exits · lines: 20 EMA, 50 EMA, 200 SMA</small></h3>
  ${priceChart(r)}
  <h3>Growth of 1 USD <small><span class="key strat"></span>strategy <span class="key bh"></span>buy &amp; hold (log scale)</small></h3>
  ${equityChart(r)}
  <div class="cols">
    <div><h3>Year by year</h3><table class="grid-t"><tr><th>Year</th><th>Strategy</th><th>Buy &amp; hold</th></tr>${years}</table></div>
    <div><h3>Recent trades</h3><table class="grid-t"><tr><th>In</th><th>Price</th><th>Out</th><th>Price</th><th>Held</th><th>Why</th><th>Result</th></tr>${recent || '<tr><td colspan="7">No trades yet</td></tr>'}</table></div>
  </div>
</section>`;
}

export function renderHtml(results, config, meta) {
  const P = config.strategy;
  const summary = results
    .map((r) =>
      r.error
        ? `<a class="pill wait" href="#${esc(r.coin.symbol)}">${esc(r.coin.symbol)} error</a>`
        : `<a class="pill ${ACTION_CLASS[r.signal.action]}" href="#${esc(r.coin.symbol)}"><b>${esc(r.coin.symbol.replace("-USD", ""))}</b> ${r.signal.action} <small>${r.signal.score}/${r.signal.maxScore}</small></a>`,
    )
    .join("");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Solana (SOL) Live Signals & Safety Dashboard</title>
<style>
.top-bar{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:12px}
.live-status-pill{display:inline-flex;align-items:center;gap:8px;padding:6px 14px;background:#1a231f;border:1px solid #28543f;border-radius:999px;font-size:12px;font-weight:600;color:#3fb37f}
.live-dot{width:8px;height:8px;background:#3fb37f;border-radius:50%;box-shadow:0 0 8px #3fb37f;animation:pulse 2s infinite}
@keyframes pulse{0%{opacity:1}50%{opacity:0.3}100%{opacity:1}}
.live-tag{font-size:13px;font-weight:700;color:#3fb37f;background:#1a2b22;padding:2px 8px;border-radius:4px;margin-left:8px;border:1px solid #28543f}
.live-glow{transition:background-color 0.4s ease}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--text);font:14px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:960px;margin:0 auto;padding:32px 20px 64px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:18px;margin:0}h3{font-size:13px;margin:24px 0 8px;color:var(--muted);font-weight:600}h3 small,p small{font-weight:400;color:var(--muted)}
.sub{color:var(--muted);margin:0 0 16px}
.note{border:1px solid var(--line);background:var(--panel);padding:12px 14px;border-radius:6px;color:var(--muted);margin:16px 0 24px}
.note strong{color:var(--text)}
.pills{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 24px}
.pill{padding:6px 12px;border-radius:999px;border:1px solid var(--line);text-decoration:none;color:var(--text)}
.pill small{color:var(--muted)}
.coin{background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:20px;margin:0 0 24px}
.coin-head{display:flex;justify-content:space-between;align-items:flex-start;gap:16px}
.sym{color:var(--muted);font-weight:400;font-size:14px}.close{font-size:20px;margin:4px 0 0;font-variant-numeric:tabular-nums}
.signal{text-align:right}.signal .action{display:block;font-size:22px;font-weight:700;letter-spacing:.5px}.signal .score{color:var(--muted);font-size:12px}
.buy .action,.pill.buy b{color:var(--green)}.hold .action,.pill.hold b{color:var(--blue)}.exit .action,.pill.exit b{color:var(--red)}.watch .action,.pill.watch b{color:var(--amber)}.wait .action,.pill.wait b{color:var(--muted)}
.headline{margin:12px 0}
.plan{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px;margin:12px 0}
.plan div{border:1px solid var(--line);border-radius:6px;padding:8px 10px}.plan dt{color:var(--muted);font-size:12px}.plan dd{margin:2px 0 0;font-variant-numeric:tabular-nums}.plan small{color:var(--muted)}
.missing{color:var(--muted)}
.trust{margin:8px 0;padding:8px 10px;border-radius:6px;border:1px solid var(--line);color:var(--muted)}
.trust strong{color:var(--text)}.trust.poor{border-color:var(--red)}.trust.poor strong{color:var(--red)}.trust.good strong{color:var(--green)}.trust.fair strong{color:var(--amber)}
.cols{display:grid;grid-template-columns:1fr 1fr;gap:24px}@media(max-width:760px){.cols{grid-template-columns:1fr}}
.parts{list-style:none;margin:0;padding:0}.parts li{display:grid;grid-template-columns:32px 120px 1fr;gap:6px;padding:4px 0;border-bottom:1px solid var(--line)}
.pts{font-weight:700;font-variant-numeric:tabular-nums}.lbl{color:var(--text)}.det{color:var(--muted)}
table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}td,th{padding:4px 6px;border-bottom:1px solid var(--line);text-align:left}th{color:var(--muted);font-weight:500}
.pos{color:var(--green)}.neg{color:var(--red)}.error{color:var(--red)}
.chart{width:100%;height:auto;display:block}
.grid{stroke:var(--line);stroke-width:1}.axis{fill:var(--muted);font-size:10px}
.up{fill:var(--green)}.dn{fill:var(--red)}.wick-up{stroke:var(--green)}.wick-dn{stroke:var(--red)}
.ma20,.ma50,.ma200{fill:none;stroke-width:1.5}.ma20{stroke:#c9d1d9}.ma50{stroke:var(--amber)}.ma200{stroke:var(--blue)}
.stop{stroke:var(--red);stroke-dasharray:4 4}.stop-label{fill:var(--red);font-size:10px}
.mark-buy{fill:var(--green)}.mark-exit{fill:var(--red)}
.eq-strat{fill:none;stroke:var(--green);stroke-width:1.6}.eq-bh{fill:none;stroke:var(--muted);stroke-width:1.2}
.key{display:inline-block;width:12px;height:2px;margin:0 4px 3px 8px;vertical-align:middle}.key.strat{background:var(--green)}.key.bh{background:var(--muted)}
footer{color:var(--muted);font-size:12px}
</style></head><body><main>
<header class="top-bar">
  <div>
    <h1>Solana (SOL) Spot Signal</h1>
    <p class="sub">Live Binance stream · 10-year-old friendly mode · spot only (no leverage)</p>
  </div>
  <div class="live-status-pill">
    <span class="live-dot"></span>
    <span id="live-status-text">Connecting to Live Prices...</span>
  </div>
</header>
<nav class="pills">${summary}</nav>
<div class="note"><strong>Read this first.</strong> These signals come from fixed rules, not predictions. Backtests show how the rules did in the past, after ${P.feePct}% fees and ${P.slippagePct}% slippage per side, with fills at the next day's open. The past does not guarantee the future. Expect many small losing trades; the rules aim to catch large trends and cut losers early. Always use the stop-loss and never risk money you cannot afford to lose.</div>
${results.map((r) => card(r, config)).join("\n")}
<footer>
<h3>The rules</h3>
<p><b>Score</b> (checked on each daily close): close above 200-day SMA (+2/−2) · 20-day EMA above 50-day EMA (±1) · 50-day SMA rising over 10 days (±1) · MACD histogram positive (±1) · RSI 50–70 (+1), above 75 or below 40 (−1) · ADX ≥ 20 with buyers/sellers in control (±1) · for altcoins, Bitcoin above its 200-day SMA (±1).</p>
<p><b>BUY</b> when score ≥ ${P.buyScore}, close above the 200-day SMA and 20-day EMA, RSI below ${P.rsiMaxEntry}, and (for altcoins) Bitcoin not below its 200-day SMA. Filled at the next open. <b>Stop-loss</b> ${P.stopAtr}× ATR(14) under the entry (never more than ${P.maxStopPct ?? "—"}% away), then trailed at ${P.trailAtr}× ATR under the highest close. <b>EXIT</b> when the stop is hit, the close drops below the 50-day EMA, or the score falls to ${P.exitScore} or lower. <b>WATCH</b> means score ≥ ${P.watchScore} but entry rules not all met. <b>WAIT</b> means stay in cash.</p>
</footer>
</main>
<script>
// Live Real-Time Price Polling every 5 seconds directly from Binance public ticker
const BINANCE_MAP = {
  "BTC-USD": "BTCUSDT",
  "ETH-USD": "ETHUSDT",
  "SOL-USD": "SOLUSDT",
  "BNB-USD": "BNBUSDT",
  "XRP-USD": "XRPUSDT"
};

async function updateLivePrices() {
  const statusEl = document.getElementById("live-status-text");
  try {
    const res = await fetch("https://api.binance.com/api/v3/ticker/price");
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    const map = new Map(data.map(item => [item.symbol, parseFloat(item.price)]));
    
    for (const [sym, binanceSym] of Object.entries(BINANCE_MAP)) {
      const livePrice = map.get(binanceSym);
      if (livePrice != null) {
        const el = document.getElementById("price-" + sym);
        if (el) {
          const oldVal = parseFloat(el.textContent.replace(/,/g, ""));
          el.textContent = livePrice >= 1000 
            ? livePrice.toLocaleString("en-US", { maximumFractionDigits: 1 })
            : (livePrice >= 1 ? livePrice.toFixed(2) : livePrice.toFixed(4));
          
          if (!isNaN(oldVal) && oldVal !== livePrice) {
            el.style.color = livePrice > oldVal ? "#3fb37f" : "#e5534b";
            setTimeout(() => { el.style.color = ""; }, 1200);
          }
        }
      }
    }
    const timeStr = new Date().toLocaleTimeString();
    if (statusEl) statusEl.textContent = "Live Stream Active (Updated " + timeStr + ")";
  } catch (err) {
    if (statusEl) statusEl.textContent = "Live Stream Reconnecting...";
  }
}

updateLivePrices();
setInterval(updateLivePrices, 4000);
</script>
</body></html>`;
}
