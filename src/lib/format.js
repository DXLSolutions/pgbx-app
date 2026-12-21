// Formatting and checking: money, weights, dates, times and bank account numbers.

/* ============================================================
   Helpers
   ============================================================ */
// Formatters are built once: toLocaleString(locale, options) builds a new one on every call, which is up to 30x slower
// (it showed up as the main cost of redrawing long lists)
const F = {
  int: new Intl.NumberFormat('en-US'),
  dec: {},                                                     // by number of decimals
  dt: new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
  hm: new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }),
  dayMon: new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' }),
  wdHm: new Intl.DateTimeFormat('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }),
  dd2Mon: new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short' }),
  wdDayMonUtc: new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }),
};
const fmtDec = (n, d) => (F.dec[d] || (F.dec[d] = new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }))).format(n);
const fmt = n => (Number.isFinite(n) ? 'Rs ' + F.int.format(Math.round(n)) : 'Rs —');   // no price yet: a dash, never NaN or a sample
const fmtW = g => (g < 1 ? `${+(g * 1000).toFixed(0)} mg` : `${+g.toFixed(3)} g`);
const pct = n => (n >= 0 ? '+' : '') + n.toFixed(2) + '%';
const uid = () => Math.random().toString(36).slice(2, 8).toUpperCase();
const dt = ts => F.dt.format(new Date(ts));
const ago = ms => { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s}s ago` : `${Math.floor(s / 60)}m ${s % 60}s ago`; };
// Human-readable time for lists: "Just now", "5 min ago", "Today, 14:05", "Yesterday, 09:10", "28 Sept, 16:40"
const rel = (ts, now = Date.now()) => {
  const m = Math.floor((now - ts) / 60000), d = new Date(ts);
  const hm = F.hm.format(d);
  if (m < 1) return 'Just now';
  if (m < 60) return `${m} min ago`;
  if (sameDay(ts, now)) return `Today, ${hm}`;
  if (sameDay(ts, now - 86400e3)) return `Yesterday, ${hm}`;
  return `${F.dayMon.format(d)}, ${hm}`;
};
const dur = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 3600)}h ${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}m ${String(s % 60).padStart(2, '0')}s`; };
// Haptics (Android; iOS's WebView has no vibration API). A short tick for a key press, a double knock for a mistake,
// a rising pair for something done. Android needs the VIBRATE permission (mobile/android AndroidManifest.xml).
const HAPTIC = { tick: 6, error: [28, 60, 28], success: [12, 50, 24] };
const buzz = (kind = 'tick') => { try { navigator.vibrate && navigator.vibrate(HAPTIC[kind] || HAPTIC.tick); } catch (e) { } };
function mulberry(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
const maskCnic = c => (c ? c.slice(0, 5) + '-•••••••-' + c.slice(-1) : '');
const isoDay = ts => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// A Pakistani IBAN: PK, 2 check digits, 4-letter bank code, 16 account characters, and the ISO 13616 mod-97 check
function ibanValid(v) {
  if (!/^PK\d{2}[A-Z]{4}[0-9A-Z]{16}$/.test(v)) return false;
  const r = (v.slice(4) + v.slice(0, 4)).replace(/[A-Z]/g, c => String(c.charCodeAt(0) - 55));
  let m = 0; for (const d of r) m = (m * 10 + Number(d)) % 97;
  return m === 1;
}

export { F, fmtDec, fmt, fmtW, pct, uid, dt, ago, rel, dur, buzz, mulberry, sameDay, maskCnic, isoDay, ibanValid };
