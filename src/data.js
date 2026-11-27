// Daily OHLCV loader: Yahoo Finance first, Binance as a fallback, and a local cache when offline.
// Only completed daily candles (UTC) are kept: today's unfinished candle is dropped.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const HEADERS = { "User-Agent": "Mozilla/5.0 (crypto-signal-agent)" };

async function fromYahoo(symbol, startDate) {
  const p1 = Math.floor(Date.parse(`${startDate}T00:00:00Z`) / 1000);
  const p2 = Math.floor(Date.now() / 1000) + 86400;
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?period1=${p1}&period2=${p2}&interval=1d`;
  const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`Yahoo HTTP ${res.status}`);
  const json = await res.json();
  const r = json?.chart?.result?.[0];
  if (!r?.timestamp) throw new Error(`Yahoo returned no data ${json?.chart?.error?.description ?? ""}`.trim());
  const q = r.indicators.quote[0];
  return r.timestamp.map((t, i) => ({
    date: new Date(t * 1000).toISOString().slice(0, 10),
    open: q.open[i],
    high: q.high[i],
    low: q.low[i],
    close: q.close[i],
    volume: q.volume[i] ?? 0,
  }));
}

async function fromBinance(pair, startDate) {
  let start = Date.parse(`${startDate}T00:00:00Z`);
  const out = [];
  for (let page = 0; page < 20; page++) {
    const url = `https://api.binance.com/api/v3/klines?symbol=${pair}&interval=1d&startTime=${start}&limit=1000`;
    const res = await fetch(url, { headers: HEADERS, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`Binance HTTP ${res.status}`);
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) break;
    for (const k of rows) {
      out.push({
        date: new Date(k[0]).toISOString().slice(0, 10),
        open: +k[1],
        high: +k[2],
        low: +k[3],
        close: +k[4],
        volume: +k[7],
      });
    }
    start = rows.at(-1)[0] + 86400000;
    if (rows.length < 1000) break;
  }
  return out;
}

function clean(rows) {
  const today = new Date().toISOString().slice(0, 10);
  const byDate = new Map();
  for (const b of rows) {
    const ok = [b.open, b.high, b.low, b.close].every((v) => Number.isFinite(v) && v > 0);
    if (ok && b.date < today) byDate.set(b.date, b);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

export async function loadBars(coin, startDate, root) {
  const cacheDir = join(root, "data", "cache");
  const cacheFile = join(cacheDir, `${coin.symbol}.json`);
  const warnings = [];
  const sources = [
    ["Yahoo Finance", () => fromYahoo(coin.symbol, startDate)],
    ...(coin.binance ? [["Binance", () => fromBinance(coin.binance, startDate)]] : []),
  ];
  for (const [name, load] of sources) {
    try {
      const bars = clean(await load());
      if (bars.length < 250) throw new Error(`only ${bars.length} daily bars`);
      mkdirSync(cacheDir, { recursive: true });
      writeFileSync(cacheFile, JSON.stringify({ source: name, savedAt: new Date().toISOString(), bars }));
      return { bars, source: name, warnings };
    } catch (error) {
      warnings.push(`${name} failed for ${coin.symbol}: ${error.message}`);
    }
  }
  if (existsSync(cacheFile)) {
    const cached = JSON.parse(readFileSync(cacheFile, "utf8"));
    warnings.push(`Using cached data from ${cached.savedAt} (live sources unavailable)`);
    return { bars: cached.bars, source: `${cached.source} (cache)`, warnings };
  }
  throw new Error(warnings.join("; "));
}
