// Technical indicators on daily bars. Each returns one value per bar (null during warm-up).
// Conventions follow TA-Lib (EMA seeded with a simple mean, Wilder smoothing for RSI/ATR/ADX).

export function sma(values, n) {
  const out = new Array(values.length).fill(null);
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= n) sum -= values[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}

export function ema(values, n, seedEnd = n - 1) {
  const out = new Array(values.length).fill(null);
  if (seedEnd >= values.length || seedEnd < n - 1) return out;
  let level = 0;
  for (let i = seedEnd - n + 1; i <= seedEnd; i++) level += values[i];
  level /= n;
  out[seedEnd] = level;
  const alpha = 2 / (n + 1);
  for (let i = seedEnd + 1; i < values.length; i++) {
    level = (values[i] - level) * alpha + level;
    out[i] = level;
  }
  return out;
}

export function rsi(closes, n = 14) {
  const out = new Array(closes.length).fill(null);
  if (closes.length <= n) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) gain += d;
    else loss -= d;
  }
  gain /= n;
  loss /= n;
  const value = () => (gain + loss === 0 ? 50 : (100 * gain) / (gain + loss));
  out[n] = value();
  for (let i = n + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
    out[i] = value();
  }
  return out;
}

export function macd(closes, fast = 12, slow = 26, signal = 9) {
  const first = slow - 1;
  const slowLine = ema(closes, slow);
  const fastLine = ema(closes, fast, first);
  const line = closes.map((_, i) => (i >= first && slowLine[i] != null ? fastLine[i] - slowLine[i] : null));
  const tail = closes.length > first ? ema(line.slice(first), signal) : [];
  const signalLine = [...new Array(Math.min(first, closes.length)).fill(null), ...tail];
  const hist = line.map((v, i) => (v == null || signalLine[i] == null ? null : v - signalLine[i]));
  return { line, signal: signalLine, hist };
}

function trueRange(h, l, c) {
  return c.map((_, i) =>
    i === 0 ? h[0] - l[0] : Math.max(h[i] - l[i], Math.abs(h[i] - c[i - 1]), Math.abs(l[i] - c[i - 1])),
  );
}

export function atr(h, l, c, n = 14) {
  const tr = trueRange(h, l, c);
  const out = new Array(c.length).fill(null);
  if (c.length <= n) return out;
  let a = 0;
  for (let i = 1; i <= n; i++) a += tr[i];
  a /= n;
  out[n] = a;
  for (let i = n + 1; i < c.length; i++) {
    a = (a * (n - 1) + tr[i]) / n;
    out[i] = a;
  }
  return out;
}

export function adx(h, l, c, n = 14) {
  const len = c.length;
  const plus = new Array(len).fill(null);
  const minus = new Array(len).fill(null);
  const out = new Array(len).fill(null);
  if (len < 2 * n + 1) return { adx: out, plus, minus };
  const tr = trueRange(h, l, c);
  const dm = (i) => {
    const up = h[i] - h[i - 1];
    const down = l[i - 1] - l[i];
    return [up > down && up > 0 ? up : 0, down > up && down > 0 ? down : 0];
  };
  let sTR = 0;
  let sP = 0;
  let sM = 0;
  for (let i = 1; i <= n; i++) {
    const [p, m] = dm(i);
    sTR += tr[i];
    sP += p;
    sM += m;
  }
  const dx = new Array(len).fill(null);
  const setDI = (i) => {
    const pd = sTR ? (100 * sP) / sTR : 0;
    const md = sTR ? (100 * sM) / sTR : 0;
    plus[i] = pd;
    minus[i] = md;
    dx[i] = pd + md ? (100 * Math.abs(pd - md)) / (pd + md) : 0;
  };
  setDI(n);
  for (let i = n + 1; i < len; i++) {
    const [p, m] = dm(i);
    sTR = sTR - sTR / n + tr[i];
    sP = sP - sP / n + p;
    sM = sM - sM / n + m;
    setDI(i);
  }
  let a = 0;
  for (let i = n; i < 2 * n; i++) a += dx[i];
  a /= n;
  out[2 * n - 1] = a;
  for (let i = 2 * n; i < len; i++) {
    a = (a * (n - 1) + dx[i]) / n;
    out[i] = a;
  }
  return { adx: out, plus, minus };
}
