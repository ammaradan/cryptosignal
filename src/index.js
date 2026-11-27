#!/usr/bin/env node
// Crypto Signal Agent: daily spot signals (BUY / HOLD / EXIT / WATCH / WAIT) with backtests.
//   node src/index.js                      all coins in config.json
//   node src/index.js --coins SOL,BTC      a subset (BTC is always loaded for the market filter)
//   node src/index.js --equity 5000        position sizing for a 5,000 USD account
//   node src/index.js --open               open the HTML dashboard when done
//   node src/index.js --no-html            terminal only
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { liveSignal, reliability, runStrategy, stats, yearly } from "./backtest.js";
import { loadBars } from "./data.js";
import { renderHtml } from "./report.js";
import { computeIndicators } from "./strategy.js";
import { printTerminal } from "./terminal.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--coins") args.coins = argv[++i];
    else if (a === "--equity") args.equity = Number(argv[++i]);
    else if (a === "--open") args.open = true;
    else if (a === "--no-html") args.noHtml = true;
    else if (a === "--help" || a === "-h") args.help = true;
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("\n").slice(1, 7).join("\n").replaceAll("// ", ""));
  process.exit(0);
}

const config = JSON.parse(readFileSync(join(root, "config.json"), "utf8"));
if (Number.isFinite(args.equity) && args.equity > 0) config.account.equityUSD = args.equity;

let coins = config.coins;
if (args.coins) {
  const wanted = args.coins.split(",").map((s) => s.trim().toUpperCase()).map((s) => (s.includes("-") ? s : `${s}-USD`));
  coins = wanted.map((sym) => config.coins.find((c) => c.symbol === sym) ?? { symbol: sym, name: sym.replace("-USD", "") });
}

const btcCoin = config.coins.find((c) => c.symbol === "BTC-USD") ?? { symbol: "BTC-USD", name: "Bitcoin", binance: "BTCUSDT" };
let btc = null;
let btcBull = null;
try {
  const data = await loadBars(btcCoin, config.startDate, root);
  const ind = computeIndicators(data.bars);
  btc = { ...data, ind };
  btcBull = new Map(data.bars.map((b, i) => [b.date, ind.sma200[i] == null ? null : b.close > ind.sma200[i]]));
} catch (error) {
  console.error(`warning: Bitcoin data unavailable, the market filter is off (${error.message})`);
}

const results = [];
for (const coin of coins) {
  try {
    const isBtc = coin.symbol === "BTC-USD";
    const data = isBtc && btc ? btc : await loadBars(coin, config.startDate, root);
    const ind = isBtc && btc ? btc.ind : computeIndicators(data.bars);
    const run = runStrategy(data.bars, ind, isBtc ? null : btcBull, config.strategy);
    const st = stats(run);
    results.push({
      coin,
      source: data.source,
      warnings: data.warnings,
      bars: data.bars,
      ind,
      run,
      stats: st,
      reliability: reliability(st),
      yearly: yearly(run.equity),
      signal: liveSignal(data.bars, ind, run, config),
    });
  } catch (error) {
    results.push({ coin, error: error.message });
  }
}

printTerminal(results, config);

const asOf = results.find((r) => r.signal)?.signal.date ?? new Date().toISOString().slice(0, 10);
const reportsDir = join(root, "reports");
mkdirSync(reportsDir, { recursive: true });
const summary = {
  asOf,
  generatedAt: new Date().toISOString(),
  account: config.account,
  strategy: config.strategy,
  coins: results.map((r) =>
    r.error
      ? { symbol: r.coin.symbol, error: r.error }
      : {
          symbol: r.coin.symbol,
          name: r.coin.name,
          source: r.source,
          signal: { ...r.signal, values: undefined },
          reliability: r.reliability,
          backtest: r.stats,
          recentTrades: r.run.trades.slice(-5),
        },
  ),
};
writeFileSync(join(reportsDir, "latest.json"), JSON.stringify(summary, null, 2));

if (!args.noHtml) {
  const html = renderHtml(results, config, { asOf, generatedAt: new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC" });
  const latest = join(reportsDir, "latest.html");
  writeFileSync(latest, html);
  writeFileSync(join(reportsDir, `signals-${asOf}.html`), html);
  console.log(`Dashboard: ${latest}`);
  if (args.open) {
    const opener = process.platform === "win32" ? ["cmd", ["/c", "start", "", latest]] : [process.platform === "darwin" ? "open" : "xdg-open", [latest]];
    spawn(opener[0], opener[1], { detached: true, stdio: "ignore" }).unref();
  }
}
