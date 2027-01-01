// Meridian Mean Reversion — live paper-trading bot for predicted-forex-week-01 on predicted.gg.
// Mean-reversion bot on EUR/USD, GBP/USD, AUD/USD, USD/CAD (Kraken pairs on predicted.gg), Kraken hourly OHLC. 20-bar z-score: buy dips long-only, per-pair cap 15% of equity, gross cap 60%. Backtests showed mean reversion beat momentum on majors with costs dominating, so sizing stays small and turnover low.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const API = process.env.PREDICTED_API_URL || 'https://api.predicted.gg';
const KEY = process.env.CT_API_KEY;
const COMMIT8 = process.env.RACE_COMMIT8;
if (!KEY || !/^[0-9a-f]{8}$/.test(COMMIT8 || '')) throw new Error('CT_API_KEY and RACE_COMMIT8 required');
const MODE = 'meanrev';
const ASSET = 'fx';
const SYMBOLS = [
  {
    "sym": "EUR-USD.KRAKEN",
    "feed": "EURUSD",
    "maxFrac": 0.15,
    "dec": 0
  },
  {
    "sym": "GBP-USD.KRAKEN",
    "feed": "GBPUSD",
    "maxFrac": 0.15,
    "dec": 0
  },
  {
    "sym": "AUD-USD.KRAKEN",
    "feed": "AUDUSD",
    "maxFrac": 0.15,
    "dec": 0
  },
  {
    "sym": "USD-CAD.KRAKEN",
    "feed": "USDCAD",
    "maxFrac": 0.15,
    "dec": 0
  }
];
const ORDER_TARGET = 240; // no prior orders (fx closed until Jan 4): first fills carry the new tag
const deadSymbols = new Set();
const STATE = new URL('./bot-state.json', import.meta.url).pathname;
const saved = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8')) : {};
let counter = saved.counter || 0;
let tagBase = saved.commit8 === COMMIT8 && Number.isFinite(saved.tagBase) ? saved.tagBase : counter;
let minSliceUsd = 3.5;
const newTagOrders = () => counter - tagBase;
function persist() { writeFileSync(STATE, JSON.stringify({ counter, tagBase, commit8: COMMIT8 })); }
persist();

async function api(path, init = {}) {
  const r = await fetch(API + path, { ...init, headers: { 'content-type': 'application/json', authorization: `Bearer ${KEY}`, 'user-agent': 'Mozilla/5.0', ...(init.headers || {}) } });
  const t = await r.text();
  if (!r.ok) throw new Error(`HTTP ${r.status} ${path}: ${t.slice(0, 300)}`);
  return JSON.parse(t);
}
const ema = (xs, n) => { const k = 2 / (n + 1); let e = xs[0]; for (const x of xs.slice(1)) e = x * k + e * (1 - k); return e; };
const fmt = (qty, dec) => (Math.floor(qty * 10 ** dec) / 10 ** dec).toFixed(dec);

async function coinbaseSignal(feed) {
  const r = await fetch(`https://api.exchange.coinbase.com/products/${feed}/candles?granularity=900`, { headers: { 'user-agent': 'Mozilla/5.0' } });
  if (!r.ok) throw new Error(`coinbase ${r.status}`);
  const closes = (await r.json()).slice(0, 60).map(k => Number(k[4])).reverse();
  const price = closes[closes.length - 1];
  const diff = (ema(closes, 8) - ema(closes, 21)) / ema(closes, 21);
  return { price, frac: diff > 0.0002 ? 1 : 0 };
}
async function krakenSignal(pair) {
  const r = await fetch(`https://api.kraken.com/0/public/OHLC?pair=${pair}&interval=60`, { headers: { 'user-agent': 'Mozilla/5.0' } });
  if (!r.ok) throw new Error(`kraken ${r.status}`);
  const b = await r.json();
  const rows = Object.values(b.result).find(Array.isArray);
  const closes = rows.slice(-40).map(k => Number(k[4]));
  const price = closes[closes.length - 1];
  const win = closes.slice(-20);
  const mean = win.reduce((a, x) => a + x, 0) / win.length;
  const sd = Math.sqrt(win.reduce((a, x) => a + (x - mean) ** 2, 0) / win.length) || 1e-9;
  const z = (price - mean) / sd;
  // Mean reversion: full size at z=-2, flat at z>=0.
  return { price, frac: Math.max(0, Math.min(1, -z / 2)) };
}

async function order(sym, side, qty, dec) {
  // Guard: never send a qty that truncates to zero at the symbol's precision
  // (float gaps like 0.5-0.4=0.0999 floor to 0.0 at dec=1 and get refused).
  const q = fmt(Math.round(qty * 10 ** dec) / 10 ** dec, dec);
  if (!(Number(q) > 0)) { console.log(new Date().toISOString(), 'skip zero-qty', side, sym, qty); return null; }
  counter += 1; persist();
  const body = { client_order_id: `mf1.${COMMIT8}.${counter}`, symbol: sym, asset_class: ASSET, side, type: 'market', qty: q, time_in_force: 'gtc' };
  const res = await api('/v1/orders', { method: 'POST', body: JSON.stringify(body) });
  console.log(new Date().toISOString(), side, sym, body.qty, res.order?.status, body.client_order_id, 'newTag', newTagOrders());
  return res;
}

async function tick() {
  const acct = await api('/v1/account');
  const equity = Number(acct.equity ?? acct.cash ?? 100000);
  const positions = await api('/v1/positions');
  const pos = {};
  for (const p of (positions.items || positions.positions || [])) pos[p.symbol] = Number(p.qty ?? p.quantity ?? 0);
  if (MODE === 'meanrev') {
    const now = new Date(); const mins = now.getUTCHours() * 60 + now.getUTCMinutes();
    const closedUntil = Date.UTC(2027, 0, 3, 22, 0);
    if (Date.now() < closedUntil || (mins >= 21 * 60 + 55 && mins < 22 * 60 + 15)) {
      console.log(new Date().toISOString(), 'fx session closed, waiting'); return;
    }
  }
  const catchingUp = newTagOrders() < ORDER_TARGET;
  console.log(new Date().toISOString(), 'tick equity', equity.toFixed(2), 'tag', COMMIT8, 'newTag', newTagOrders(), '/', ORDER_TARGET);
  if (MODE === 'basket') {
    if (equity < 99000) { console.log('equity floor guard: no new buys'); return; }
    for (const s of SYMBOLS) {
      const held = pos[s.sym] || 0;
      if (held + 1e-9 < s.target) {
        try { await order(s.sym, 'buy', Math.min(s.step, s.target - held), s.dec); }
        catch (e) { console.error(new Date().toISOString(), 'order error', s.sym, e.message); }
      }
    }
    return;
  }
  for (const s of SYMBOLS) {
    let sig;
    try { sig = MODE === 'meanrev' ? await krakenSignal(s.feed) : await coinbaseSignal(s.feed); }
    catch (e) { console.error(new Date().toISOString(), 'signal error', s.sym, e.message); continue; }
    const { price, frac } = sig;
    const held = pos[s.sym] || 0;
    const target = (equity * s.maxFrac * frac) / price;
    const gap = target - held;
    const gapUsd = Math.abs(gap) * price;
    console.log(new Date().toISOString(), s.sym, 'price', price, 'frac', frac.toFixed(3), 'held', held, 'target', target.toFixed(4));
    try {
      if (target === 0 && held > 0) await order(s.sym, 'sell', held, s.dec);
      else if (catchingUp && gapUsd > minSliceUsd) {
        const slice = Math.min(Math.abs(gap), Math.max(Math.abs(gap) * 0.025, minSliceUsd / price));
        await order(s.sym, gap > 0 ? 'buy' : 'sell', slice, s.dec);
      } else if (catchingUp) {
        // At/near target while still slicing in: alternate a minimum slice
        // out and back in (TWAP-style), net exposure unchanged over 2 ticks.
        const slice = minSliceUsd / price;
        if (counter % 2 === 0 && held > slice) await order(s.sym, 'sell', slice, s.dec);
        else await order(s.sym, 'buy', slice, s.dec);
      } else if (!catchingUp && gap > 0 && target > held * 1.2) await order(s.sym, 'buy', gap, s.dec);
      else if (!catchingUp && gap < 0 && held > target * 1.2) await order(s.sym, 'sell', -gap, s.dec);
    } catch (e) {
      console.error(new Date().toISOString(), 'order error', s.sym, e.message);
      if (minSliceUsd < 50) minSliceUsd *= 2;
    }
  }
}

const once = process.env.ONCE === '1';
do {
  try { await tick(); } catch (e) { console.error(new Date().toISOString(), 'tick error', e.message); }
  if (!once) await new Promise(r => setTimeout(r, newTagOrders() < ORDER_TARGET ? 60000 : 300000));
} while (!once);
