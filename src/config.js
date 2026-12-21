// Timings, limits and API addresses. The limits are PGBX settings in production (applyLimits).
import * as Live from '../live.js';
import { LIVE } from './env.js';

/* ============================================================
   Constants (SRS references in comments)
   ============================================================ */
const TOLA = 11.664;                       // 1 tola = 11.664 g in every calculation
const params = new URLSearchParams(location.search);
const START = LIVE ? null : params.get('start');   // demo only: home | login | pin
const FEED_FAIL = !LIVE && params.get('feedFail') === '1';
const FORCE_SIM = !LIVE && params.get('sim') === '1';
const POLL_MS = 10000;                     // FR-R1: update every 5–10 s
const SYNC_MS = 20000;                     // production: the account's records, while the app is open
const MICRO_QUOTE_MS = 20000;              // production: today's $1 price, while a $1 gold screen is open
const PUBLIC_RETRY_MS = 30000;             // production: dealers, products and service settings that didn't load
const SIM_TICK_MS = 5000;
const STALE_MS = 30000;                    // FR-R4: freshness limit (proposed default): no successful update for 30 s
const DATA_STALE_MS = 90000;               // FR-R4: the prices themselves older than 90 s (the source updates about every 30 s)
const FX_STALE_MS = 36 * 3600e3;           // USD/PKR comes from a once-a-day source; older than 36 h is flagged
let LOCK_S = 60;                           // FR-B2: 60 s price lock (production: from the server)
let MAX_UNITS = 10;                        // FR-B6: per-order limit (sample; production: from the server)
let RESERVE_MS = 24 * 3600 * 1000;         // redemption code expiry (24 h; production: from the server)
const AUTOLOCK_MS = 2 * 60 * 1000;         // FR-A4: lock after 2 minutes inactivity
const TBC = '[To be confirmed by PGBX]';
// Live rates come from the prototype's own server endpoint (Rule 1, FR-R3).
// Locally (no /api), it falls back to the deployed endpoint, then to simulated rates.
// Fixed list only: a link must never be able to point the app at another server (phishing / fake prices).
// Same origin first; the production host is the fallback for local static servers that have no /api.
// Production: only the PGBX API, priced with PGBX's own spread and premiums (/api/v1/rates).
const API_BASES = LIVE ? [Live.API_ROOT.replace(/\/api\/v1$/, '')] : [...new Set(['', 'https://pgbx-exchange.vercel.app'])];
const API_URLS = LIVE ? [Live.API_ROOT + '/rates'] : API_BASES.map(b => b + '/api/rates');
const KYC_START = !LIVE && params.get('kyc') === 'done' ? 'verified' : 'none';   // ?kyc=done skips identity verification
let DAY_LIMIT = 1500000;                   // FR-B6: per-day purchase limit in PKR (sample; production: from the server)
let MIN_PURCHASE = null;
// Every purchase and sale needs a final rate confirmed by PGBX support in chat (production: from the server; demo: ?ratechat=0 shows instant prices)
let RATE_CHAT = LIVE || params.get('ratechat') !== '0';
// Production with in-app payment off: paying opens WhatsApp with PGBX staff, who record the payment (server config)
let WA_PAY = false;
const setWaPay = on => { WA_PAY = on; };   // from the server's settings (App)
const payLabel = amount => WA_PAY ? `Pay ${amount} on WhatsApp` : `Pay ${amount}`;
// Production: limits come from the PGBX settings, so the app and the server always agree
function applyLimits(l) {
  if (!l) return;
  if (Number.isInteger(l.max_units_per_order)) MAX_UNITS = l.max_units_per_order;
  if (Number.isInteger(l.daily_limit_pkr)) DAY_LIMIT = l.daily_limit_pkr;
  if (Number.isInteger(l.price_lock_seconds)) LOCK_S = l.price_lock_seconds;
  if (Number.isInteger(l.redemption_valid_hours)) RESERVE_MS = l.redemption_valid_hours * 3600e3;
  MIN_PURCHASE = Number.isInteger(l.min_purchase_pkr) ? l.min_purchase_pkr : null;
  if (typeof l.rate_chat_required === 'boolean') RATE_CHAT = l.rate_chat_required;
}
const PIN_DEFAULT = '1234';                // prototype PIN (changeable in Account > Change PIN)

export { TOLA, START, FEED_FAIL, FORCE_SIM, POLL_MS, SYNC_MS, MICRO_QUOTE_MS, PUBLIC_RETRY_MS, SIM_TICK_MS, STALE_MS, DATA_STALE_MS, FX_STALE_MS, LOCK_S, MAX_UNITS, RESERVE_MS, AUTOLOCK_MS, TBC, API_BASES, API_URLS, KYC_START, DAY_LIMIT, MIN_PURCHASE, RATE_CHAT, WA_PAY, setWaPay, payLabel, applyLimits, PIN_DEFAULT };
