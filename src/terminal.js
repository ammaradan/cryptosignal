// Plain terminal summary with ANSI colours.
const C = {
  reset: "\x1b[0m",
  dim: "\x1b[2m",
  bold: "\x1b[1m",
  green: "\x1b[32m",
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  cyan: "\x1b[36m",
};
const COLOR = { BUY: C.green, HOLD: C.cyan, EXIT: C.red, WATCH: C.yellow, WAIT: C.dim };

export const pct = (x, d = 1) => (x == null || !Number.isFinite(x) ? "—" : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(d)}%`);
export const price = (p) =>
  p == null || !Number.isFinite(p)
    ? "—"
    : p >= 1000
      ? p.toLocaleString("en-US", { maximumFractionDigits: 0 })
      : p >= 1
        ? p.toFixed(2)
        : p.toFixed(4);
const pad = (s, n) => String(s).padEnd(n);
const lpad = (s, n) => String(s).padStart(n);

export function printTerminal(results, config) {
  const out = [];
  const asOf = results.find((r) => r.signal)?.signal.date ?? "—";
  out.push("");
  out.push(`${C.bold}Crypto Signal Agent${C.reset}  ${C.dim}daily close ${asOf} (UTC) · spot only · not financial advice${C.reset}`);
  out.push("");
  out.push(
    `${C.dim}${pad("COIN", 10)}${lpad("CLOSE", 11)}  ${pad("SIGNAL", 7)}${lpad("SCORE", 7)}${lpad("STOP", 12)}   ${pad("TRUST", 8)}${pad("BACKTEST: strategy vs buy&hold", 34)} ${lpad("MAX DD", 15)} ${lpad("WIN%", 6)} ${lpad("PF", 5)} ${lpad("TRADES", 7)}${C.reset}`,
  );
  const TRUST = { good: C.green, fair: C.yellow, poor: C.red, unknown: C.dim };
  for (const r of results) {
    if (r.error) {
      out.push(`${pad(r.coin.symbol, 10)}${C.red}error: ${r.error}${C.reset}`);
      continue;
    }
    const s = r.signal;
    const st = r.stats;
    const col = COLOR[s.action] ?? "";
    out.push(
      `${pad(r.coin.symbol, 10)}${lpad(price(s.close), 11)}  ${col}${pad(s.action, 7)}${C.reset}${lpad(`${s.score}/${s.maxScore}`, 7)}${lpad(price(s.plan.stop), 12)}   ${TRUST[r.reliability.grade]}${pad(r.reliability.grade, 8)}${C.reset}${pad(`${pct(st.totalReturn, 0)} vs ${pct(st.bhReturn, 0)} (${st.from.slice(0, 4)}+)`, 34)} ${lpad(`${pct(st.maxDrawdown, 0)} vs ${pct(st.bhMaxDrawdown, 0)}`, 15)} ${lpad(st.winRate == null ? "—" : `${Math.round(st.winRate * 100)}`, 6)} ${lpad(st.profitFactor?.toFixed(2) ?? "—", 5)} ${lpad(st.trades, 7)}`,
    );
  }
  out.push("");
  for (const r of results) {
    if (r.error) continue;
    const s = r.signal;
    const col = COLOR[s.action] ?? "";
    out.push(`${col}${C.bold}${r.coin.symbol} ${s.action}${C.reset}  ${s.headline}`);
    if (r.reliability.grade === "poor") out.push(`  ${C.red}caution:${C.reset} ${r.reliability.note}`);
    if (s.action === "BUY" || s.action === "WATCH") {
      const p = s.plan;
      out.push(
        `  ${C.dim}plan:${C.reset} entry ~${price(p.entry)} · stop ${price(p.stop)} (${pct(p.stopPct)}) · size ${p.units.toFixed(4)} (${price(p.positionUSD)} USD, risk ${p.riskUSD.toFixed(2)} USD on a ${config.account.equityUSD} USD account)${p.capped ? " · capped at max position" : ""}`,
      );
    }
    if (s.action === "HOLD") {
      const p = s.plan;
      out.push(`  ${C.dim}position:${C.reset} entered ${p.entryDate} at ${price(p.entry)} · now ${pct(p.unrealized)} · trailing stop ${price(p.stop)} (${pct(p.stopPct)})`);
    }
    if (s.missing.length) out.push(`  ${C.dim}waiting for:${C.reset} ${s.missing.join("; ")}`);
  }
  for (const r of results) for (const w of r.warnings ?? []) out.push(`${C.yellow}warning:${C.reset} ${w}`);
  out.push("");
  console.log(out.join("\n"));
}
