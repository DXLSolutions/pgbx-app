// Live gold and silver prices, shared by /api/rates (display) and the API's server-side price lock (Rule 1, FR-R3).
// Sources (free, no key):
//   metals  https://api.gold-api.com/price/{XAU|XAG|XPT|XPD|HG}  (USD spot)
//           fallbacks for gold/silver: Swissquote's public quotes, then https://data-asg.goldprice.org/dbXRates/USD
//   USD/PKR https://open.er-api.com/v6/latest/USD
//           fallback: @fawazahmed0/currency-api via jsDelivr
// PGBX will replace these with its licensed feed and local Sarafa pricing.

const TOLA_G = 11.664;
const OZ_G = 31.1034768;
export const SPREAD = { gold: 0.012, silver: 0.025 };

// The eleven online products (SRS section 3). Premiums are sample values.
export const PRODUCTS = [
  ['g-10mg', 'gold', 0.01, 120], ['g-20mg', 'gold', 0.02, 160], ['g-50mg', 'gold', 0.05, 250],
  ['g-100mg', 'gold', 0.1, 350], ['g-500mg', 'gold', 0.5, 800], ['g-1g', 'gold', 1, 1200], ['g-5g', 'gold', 5, 3500],
  ['s-1t', 'silver', TOLA_G, 350], ['s-3t', 'silver', 3 * TOLA_G, 800], ['s-5t', 'silver', 5 * TOLA_G, 1200], ['s-10t', 'silver', 10 * TOLA_G, 2000],
];

const WORLD = [
  ['XAU', 'Gold', 'oz'], ['XAG', 'Silver', 'oz'], ['XPT', 'Platinum', 'oz'], ['XPD', 'Palladium', 'oz'], ['HG', 'Copper', 'lb'],
];

let fxCache = null; // USD/PKR moves slowly; keep it for 30 minutes per instance

async function getJson(url, ms = 4500) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { accept: 'application/json', 'user-agent': 'Mozilla/5.0 (PGBX prototype)' } });
    if (!r.ok) throw new Error(`${new URL(url).host} HTTP ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

async function goldApi(symbol) {
  const d = await getJson(`https://api.gold-api.com/price/${symbol}`, 3000);
  const usd = Number(d.price);
  if (!(usd > 0)) throw new Error(`gold-api ${symbol}: no price`);
  return { usd, updatedAt: d.updatedAt || null, source: 'gold-api.com' };
}

// Middle of Swissquote's bid and ask
async function swissquote(symbol) {
  const d = await getJson(`https://forex-data-feed.swissquote.com/public-quotes/bboquotes/instrument/${symbol}/USD`, 2500);
  const q = Array.isArray(d) && d.filter(x => x && x.ts && x.spreadProfilePrices && x.spreadProfilePrices[0]).sort((a, b) => b.ts - a.ts)[0];
  const usd = q && (q.spreadProfilePrices[0].bid + q.spreadProfilePrices[0].ask) / 2;
  if (!(usd > 0)) throw new Error(`swissquote ${symbol}: no price`);
  return { usd: Math.round(usd * 10000) / 10000, updatedAt: new Date(q.ts).toISOString(), source: 'swissquote.com' };
}

async function goldPriceOrg() {
  const d = await getJson('https://data-asg.goldprice.org/dbXRates/USD', 2500);
  const it = d && d.items && d.items[0];
  if (!it || !(it.xauPrice > 0) || !(it.xagPrice > 0)) throw new Error('goldprice.org: no price');
  const updatedAt = d.ts ? new Date(d.ts).toISOString() : null;
  return { XAU: { usd: it.xauPrice, updatedAt, source: 'goldprice.org' }, XAG: { usd: it.xagPrice, updatedAt, source: 'goldprice.org' } };
}

async function usdPkr() {
  if (fxCache && Date.now() - fxCache.at < 30 * 60e3) return fxCache;
  try {
    const d = await getJson('https://open.er-api.com/v6/latest/USD');
    const rate = Number(d.rates && d.rates.PKR);
    if (!(rate > 0)) throw new Error('open.er-api: no PKR');
    fxCache = { rate, updatedAt: d.time_last_update_utc || null, source: 'open.er-api.com', at: Date.now() };
  } catch (e) {
    const d = await getJson('https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json');
    const rate = Number(d.usd && d.usd.pkr);
    if (!(rate > 0)) throw new Error('currency-api: no PKR');
    fxCache = { rate, updatedAt: d.date || null, source: 'fawazahmed0/currency-api', at: Date.now() };
  }
  return fxCache;
}

// What the sources say now: { spot, fx, warnings, at }. Throws when gold, silver or the dollar has no price at all.
// prev is the last answer: its dollar rate (which changes once a day) is kept for 30 minutes, and for a day if the
// dollar sources are down.
let goldApiRest = 0;                                     // after a failure the first source is left alone for a minute
export async function fetchSpot(prev = null) {
  const warnings = [], why = r => warnings.push(String(r && r.message || r));
  if (prev && prev.fx && !fxCache && Date.now() - prev.fx.at < 30 * 60e3) fxCache = prev.fx;
  const resting = Date.now() < goldApiRest;
  const [fxR, ...worldR] = await Promise.allSettled([usdPkr(), ...WORLD.map(([s]) => (resting ? Promise.reject(new Error(`gold-api ${s}: resting`)) : goldApi(s)))]);
  const spot = {};
  WORLD.forEach(([s], i) => { if (worldR[i].status === 'fulfilled') spot[s] = worldR[i].value; else why(worldR[i].reason); });
  if (!spot.XAU || !spot.XAG) {
    if (!resting) goldApiRest = Date.now() + 60000;
    const both = await Promise.all([swissquote('XAU'), swissquote('XAG')]).then(([XAU, XAG]) => ({ XAU, XAG }), e => { why(e); return goldPriceOrg().catch(e2 => { why(e2); return {}; }); });
    if (both.XAU && both.XAG) Object.assign(spot, both);
  }
  let fx = fxR.status === 'fulfilled' ? fxR.value : null;
  if (!fx) { why(fxR.reason); if (prev && prev.fx && Date.now() - prev.fx.at < 24 * 3600e3) fx = prev.fx; }
  if (!spot.XAU || !spot.XAG || !fx) throw Object.assign(new Error('Live rate sources unavailable'), { warnings });
  return { spot, fx, warnings, at: new Date().toISOString() };
}

// One set of prices for every server instance, kept in the database: the sources are asked at most every 5 s by PGBX as
// a whole, not by each instance. Without this, more customers mean more instances and more requests, until the sources
// block PGBX and buying stops for everyone. One instance claims the next request; the others use the stored answer.
export function sharedSpot(fetchFrom = fetchSpot) {
  let mine = null;                                       // this instance asks the database at most every 2.5 s
  const ask = async db => {
    const claim = await db.one(`update rate_feed set claimed_at = now() where id = 1 and (fetched_at is null or fetched_at < now() - interval '5 seconds')
      and (claimed_at is null or claimed_at <= fetched_at or claimed_at < now() - interval '10 seconds') returning data`);
    if (claim) {
      try {
        const s = await fetchFrom(claim.data);
        await db.query(`update rate_feed set data = $1::jsonb, fetched_at = now() where id = 1`, [JSON.stringify(s)]);
        return s;
      } catch (e) {
        console.error('PGBX rates:', e.message, (e.warnings || []).join('; ').slice(0, 400));
        if (claim.data) return claim.data;               // callers refuse it once the sources' own time is too old
        throw e;
      }
    }
    for (let i = 0; i < 8; i++) {                        // only on the very first start is there nothing stored yet
      const r = await db.one(`select data from rate_feed where id = 1`);
      if (r && r.data) return r.data;
      await new Promise(done => setTimeout(done, 500));
    }
    throw new Error('Live rate sources unavailable');
  };
  return db => {
    if (mine && Date.now() - mine.at < 2500) return mine.p;
    const p = ask(db); mine = { at: Date.now(), p };
    p.catch(() => { mine = null; });
    return p;
  };
}

// spread and premiums can come from the PGBX settings (admin panel); defaults are the sample values above.
export async function fetchLiveRates(opts) {
  try { return priceFrom(await fetchSpot(), opts); }
  catch (e) { return { ok: false, error: e.message, warnings: e.warnings || [] }; }
}
export function priceFrom({ spot, fx, warnings, at }, { spread = SPREAD, premiums = {} } = {}) {
  const metal = (sym, key) => {
    const buyGram = (spot[sym].usd / OZ_G) * fx.rate;
    const sellGram = buyGram * (1 - spread[key]);
    return {
      usdPerOz: spot[sym].usd,
      buyTola: Math.round(buyGram * TOLA_G), sellTola: Math.round(sellGram * TOLA_G),
      buyGram: Math.round(buyGram * 100) / 100, sellGram: Math.round(sellGram * 100) / 100,
      sourceUpdatedAt: spot[sym].updatedAt, source: spot[sym].source,
    };
  };
  const metals = { gold: metal('XAU', 'gold'), silver: metal('XAG', 'silver') };
  const products = Object.fromEntries(PRODUCTS.map(([id, m, grams, premium]) => [id, Math.round(metals[m].buyGram * grams + (premiums[id] ?? premium))]));

  return {
    ok: true,
    fetchedAt: at,
    usdPkr: { rate: fx.rate, updatedAt: fx.updatedAt, source: fx.source },
    metals,
    products,
    world: WORLD.filter(([s]) => spot[s]).map(([s, name, unit]) => ({ symbol: s, name, unit, usd: spot[s].usd, updatedAt: spot[s].updatedAt, source: spot[s].source })),
    spread,
    notes: 'International spot converted at USD/PKR. Spread and premiums are sample values. Local Sarafa rates may differ.',
    warnings,
  };
}
