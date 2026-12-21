// Live and simulated rates, and the prices derived from them.
import { FEED_FAIL, FORCE_SIM, FX_STALE_MS, TOLA } from '../config.js';
import { SEED, SPREAD } from './catalog.js';
import { LIVE } from '../env.js';
import { mulberry } from '../lib/format.js';

// Rule 1 / FR-R3: when live, buy/sell and product prices come from the server (/api/rates).
// The local formulas below are used only in simulated mode.
function rateOf(rates, metal) {
  // Production never shows the built-in sample prices: until the first live answer every price is unknown
  if (LIVE && rates.mode !== 'live') return { buyTola: NaN, sellTola: NaN, buyGram: NaN, sellGram: NaN, chg: 0 };
  const m = rates[metal];
  const buyTola = m.buy;
  const sellTola = m.sell != null ? m.sell : Math.round(buyTola * (1 - SPREAD[metal]));
  return { buyTola, sellTola, buyGram: buyTola / TOLA, sellGram: sellTola / TOLA, chg: (buyTola / m.open - 1) * 100 };
}
const priceOf = (p, rates) => (rates.products && rates.products[p.id]) || Math.round(rateOf(rates, p.metal).buyGram * p.grams + p.premium);

function seedHistory(end, vol, n = 36, seed = 7) {
  const r = mulberry(seed); const out = [end];
  for (let i = 1; i < n; i++) out.unshift(Math.round(out[0] * (1 + (r() - 0.52) * vol)));
  return out;
}
function initialRates() {
  const now = Date.now();
  const g = seedHistory(SEED.gold, 0.003, 36, 11), s = seedHistory(SEED.silver, 0.005, 36, 23);
  return {
    mode: FEED_FAIL || FORCE_SIM ? 'sim' : 'connecting',
    gold: { buy: SEED.gold, sell: null, open: g[0], hist: g },
    silver: { buy: SEED.silver, sell: null, open: s[0], hist: s },
    products: null, world: [], usdPkr: null, source: null,
    updatedAt: FEED_FAIL ? now - 47000 : now,
    tick: 0,
  };
}
// How old the prices are, not when we polled (FR-R4). Measured on the server's clock so a wrong phone clock can't
// hide or invent staleness: server time of the answer (Date header plus any cache Age) minus the oldest of the
// metal sources' timestamps and the server's own fetch time. Without readable headers, falls back to the difference
// between the server's fetch time and the sources' timestamps.
function dataAge(d, hdr = {}) {
  const fetched = Date.parse(d.fetchedAt);
  const src = ['gold', 'silver'].map(k => Date.parse(d.metals[k] && d.metals[k].sourceUpdatedAt)).filter(Number.isFinite);
  const oldest = Math.min(...[fetched, ...src].filter(Number.isFinite));
  if (!Number.isFinite(oldest)) return 0;
  const served = Date.parse(hdr.date || '') + (Number(hdr.age) || 0) * 1000;
  if (Number.isFinite(served)) return Math.max(0, served - oldest);
  return Math.max(0, (Number.isFinite(fetched) ? fetched : oldest) - oldest) + (Number(hdr.age) || 0) * 1000;
}
function applyLive(s, d, hdr) {
  const first = s.rates.mode !== 'live';
  const metal = k => {
    const prev = s.rates[k], buy = d.metals[k].buyTola;
    return { buy, sell: d.metals[k].sellTola, usdOz: d.metals[k].usdPerOz, open: first ? buy : prev.open, hist: first ? [buy] : [...prev.hist.slice(-59), buy] };
  };
  const gold = metal('gold'), silver = metal('silver');
  const changed = first || gold.buy !== s.rates.gold.buy || silver.buy !== s.rates.silver.buy;
  const world = (d.world || []).map(w => {
    const prev = !first && s.rates.world.find(x => x.symbol === w.symbol);
    return { ...w, open: prev ? prev.open : w.usd, hist: prev ? [...prev.hist.slice(-59), w.usd] : [w.usd] };
  });
  const now = Date.now(), age = dataAge(d, hdr), fxAt = d.usdPkr && Date.parse(d.usdPkr.updatedAt);
  return { rates: { mode: 'live', gold, silver, products: d.products, world, usdPkr: d.usdPkr, source: d.metals.gold.source,
    updatedAt: now - age,                         // when the prices were current
    polledAt: now,                                // when the server last answered
    fxOld: Number.isFinite(fxAt) && now - fxAt > FX_STALE_MS,
    warnings: Array.isArray(d.warnings) ? d.warnings.filter(w => typeof w === 'string').slice(0, 5) : [],
    tick: s.rates.tick + (changed ? 1 : 0) } };
}

// Append-only wallet ledger (FR-W3). Opening sample holdings: 2 × 1 tola silver, 1 × 1 g gold.
function initialLedger() {
  const t = Date.now() - 9 * 24 * 3600e3;
  return [
    { id: 'L-0001', ts: t, pid: 's-1t', delta: 2, reason: 'opening', ref: 'PGBX-R-260923-SMPL01', price: 6610 },
    { id: 'L-0002', ts: t + 3600e3, pid: 'g-1g', delta: 1, reason: 'opening', ref: 'PGBX-R-260923-SMPL02', price: 38900 },
  ];
}

export { rateOf, priceOf, initialRates, applyLive, initialLedger };
