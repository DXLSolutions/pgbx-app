// What the app keeps on the phone, and the blank and guest states.
import { MAX_UNITS } from './config.js';
import { DEALERS, P, PRODUCTS } from './data/catalog.js';
import { LIVE } from './env.js';
import { EMAIL_RE, PIN_MAX_FAILS, PK_MOBILE } from './lib/auth.js';
import { uid } from './lib/format.js';
import { hex, sha256 } from './lib/pin.js';
import { METHODS } from './screens/buy.js';
import { CHAT_KIND, CHAT_STATUS } from './screens/chat.js';
import { KARATS_ALL, LINK_NAMES, pkDay } from './screens/services.js';

/* ============================================================
   App (shared state)
   ============================================================ */
const TABS = [['rates', 'Rates'], ['buy', 'Buy'], ['services', 'Services'], ['wallet', 'Wallet'], ['account', 'Account']];
const OPEN_TABS = ['rates', 'services'];          // guests can use these (the jewellery worth calculator is free for everyone)
const GUEST_PUSH = ['worth', 'micro'];
const GUEST_REASON = { buy: 'Log in to buy gold and silver.', wallet: 'Log in to see your wallet.', account: 'Log in to manage your account.' };

// Prototype data is kept in this browser so a refresh does not wipe the demo. Sample data only; nothing leaves the device.
const STORE_KEY = LIVE ? 'pgbx-device-v1' : 'pgbx-demo-v1';
const KEEP = LIVE ? ['worth', 'cart', 'pin', 'pinFails', 'pinLockUntil', 'loginEmail', 'phone', 'biometric', 'notifPrefs', 'tips', 'pinSet', 'loggedIn'] : ['ledger', 'orders', 'redemptions', 'dealerStock', 'cart', 'profile', 'kyc', 'pin', 'pinFails', 'pinLockUntil', 'loginEmail', 'phone',
  'notifications', 'notifPrefs', 'alerts', 'biometric', 'tab', 'buyMetal', 'loggedIn', 'pinSet', 'tips', 'appraisals', 'giftOrders', 'worth', 'micro', 'chats', 'barSales'];
function loadSaved() { try { const d = JSON.parse(localStorage.getItem(STORE_KEY) || 'null'); return d && d.v === 1 && d.s && typeof d.s === 'object' ? sanitizeSaved(d.s) : null; } catch (e) { return null; } }

// Saved data is untrusted (it may be damaged or from an older app version): keep only well-formed values,
// convert the older single-product order format, and let everything else fall back to defaults.
function sanitizeSaved(s) {
  const out = {};
  const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
  const num = v => typeof v === 'number' && isFinite(v);
  const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const str = v => typeof v === 'string';
  const list = (v, ok) => (Array.isArray(v) ? v.filter(x => isObj(x) && ok(x)) : null);
  const line = l => isObj(l) && P[l.pid] && int(l.units, 1, MAX_UNITS) && (l.unit === undefined || num(l.unit));
  const set = (k, v) => { if (v !== null && v !== undefined) out[k] = v; };
  const serialsOk = v => v === undefined || (Array.isArray(v) && v.every(str));
  set('ledger', list(s.ledger, e => P[e.pid] && Number.isInteger(e.delta) && num(e.ts) && str(e.reason) && str(e.ref) && serialsOk(e.serials)));
  if (Array.isArray(s.orders)) set('orders', s.orders.map(o => {
    if (!isObj(o) || !str(o.id) || !str(o.receipt) || !num(o.ts)) return null;
    const lines = Array.isArray(o.lines) ? o.lines : (P[o.pid] ? [{ pid: o.pid, units: o.units, unit: o.unit }] : null);
    if (!lines || !lines.length || !lines.every(l => line(l) && num(l.unit))) return null;
    return { ...o, lines, total: num(o.total) ? o.total : lines.reduce((a, l) => a + l.unit * l.units, 0), method: METHODS.some(m => m.id === o.method) ? o.method : 'bank', status: o.status === 'flagged' ? 'flagged' : 'credited' };
  }).filter(Boolean));
  set('redemptions', list(s.redemptions, r => str(r.id) && P[r.pid] && int(r.units, 1, 1000) && DEALERS.some(d => d.id === r.dealerId) && /^\d{6}$/.test(r.code) && num(r.expiresAt) && ['requested', 'ready', 'completed', 'cancelled'].includes(r.status) && serialsOk(r.serials)));
  set('cart', list(s.cart, line));
  const notes = list(s.notifications, n => str(n.id) && num(n.ts) && str(n.title) && str(n.body) && str(n.kind));
  set('notifications', notes && notes.map(n => (n.link && !(isObj(n.link) && LINK_NAMES.includes(n.link.name)) ? { ...n, link: undefined } : n)));
  set('alerts', list(s.alerts, a => str(a.id) && (a.metal === 'gold' || a.metal === 'silver') && (a.dir === 'above' || a.dir === 'below') && num(a.target) && a.target > 0));
  if (isObj(s.dealerStock) && DEALERS.every(d => isObj(s.dealerStock[d.id]) && PRODUCTS.every(p => int(s.dealerStock[d.id][p.id], 0, 1e6)))) out.dealerStock = s.dealerStock;
  if (isObj(s.profile) && str(s.profile.name) && s.profile.name.trim().length >= 1)
    out.profile = { name: s.profile.name, cnic: str(s.profile.cnic) ? s.profile.cnic : '', dob: str(s.profile.dob) ? s.profile.dob : '', email: str(s.profile.email) ? s.profile.email : '', address: str(s.profile.address) ? s.profile.address : '' };
  if (isObj(s.kyc) && ['none', 'pending', 'verified', 'reverify'].includes(s.kyc.status)) out.kyc = { status: s.kyc.status === 'pending' ? 'none' : s.kyc.status, at: num(s.kyc.at) ? s.kyc.at : null, expiry: str(s.kyc.expiry) ? s.kyc.expiry : '' };
  if (isObj(s.notifPrefs)) out.notifPrefs = { push: s.notifPrefs.push !== false, sms: s.notifPrefs.sms !== false, email: s.notifPrefs.email === true, alerts: s.notifPrefs.alerts !== false };
  if (typeof s.pinSet === 'boolean') out.pinSet = s.pinSet;
  if (isObj(s.tips)) out.tips = Object.fromEntries(Object.entries(s.tips).filter(([, v]) => typeof v === 'boolean'));
  if (str(s.pin) && (LIVE ? /^h1\$[0-9a-f]{32}\$[0-9a-f]{64}$/ : /^\d{4}$/).test(s.pin)) out.pin = s.pin;
  if (int(s.pinFails, 0, PIN_MAX_FAILS)) out.pinFails = s.pinFails;
  if (num(s.pinLockUntil)) out.pinLockUntil = Math.min(s.pinLockUntil, Date.now() + 30000);
  if (str(s.loginEmail) && EMAIL_RE.test(s.loginEmail)) out.loginEmail = s.loginEmail;
  if (str(s.phone) && (s.phone === '' || PK_MOBILE.test(s.phone))) out.phone = s.phone;
  if (typeof s.biometric === 'boolean') out.biometric = s.biometric;
  const metalOk = m => m === 'gold' || m === 'silver';
  set('appraisals', list(s.appraisals, a => str(a.id) && str(a.ref) && /^\d{4}-\d{2}-\d{2}$/.test(a.date) && str(a.slot) && Array.isArray(a.items) && a.items.every(i => isObj(i) && metalOk(i.metal)) && str(a.status) && str(a.visitCode) && str(a.city) && str(a.area)));
  set('giftOrders', list(s.giftOrders, g => str(g.id) && str(g.ref) && str(g.item) && isObj(g.recipient) && str(g.recipient.name) && str(g.recipient.city) && str(g.status) && num(g.total) && str(g.deliverBy)));
  if (isObj(s.micro) && num(s.micro.grams) && s.micro.grams >= 0 && Array.isArray(s.micro.txns) && isObj(s.micro.lots) && isObj(s.micro.lots.buy) && isObj(s.micro.lots.sell))
    out.micro = { grams: s.micro.grams, lots: s.micro.lots, txns: s.micro.txns.filter(t => isObj(t) && str(t.ref) && (t.side === 'buy' || t.side === 'sell') && num(t.grams) && num(t.amount) && num(t.ts) && str(t.status) && Array.isArray(t.lots)) };
  // rate chats: photos sent in the demo were only on screen (object URLs), so they don't survive a reload
  set('chats', list(s.chats, c => str(c.id) && str(c.ref) && CHAT_KIND[c.kind] && CHAT_STATUS[c.status] && str(c.summary) && num(c.lastAt) && isObj(c.details) && Array.isArray(c.messages))
    ?.map(c => ({ ...c, unread: int(c.unread, 0, 1e4) ? c.unread : 0, messages: c.messages.filter(m => isObj(m) && num(m.ts) && ['customer', 'staff', 'system'].includes(m.sender)).map(m => (m.attachment ? { ...m, attachment: { ...m.attachment, url: undefined } } : m)),
      confirmation: isObj(c.confirmation) && num(c.confirmation.expiresAt) && num(c.confirmation.total) && isObj(c.confirmation.prices) ? c.confirmation : null })));
  set('barSales', list(s.barSales, b => str(b.ref) && num(b.total) && num(b.ts) && Array.isArray(b.lines) && str(b.status)));
  set('worth', list(s.worth, w => str(w.id) && metalOk(w.metal) && str(w.karat) && KARATS_ALL[w.metal].includes(w.karat)));
  if (s.tab === 'redeem') out.tab = 'services';                       // the Redeem tab moved into Services
  else if (TABS.some(t => t[0] === s.tab)) out.tab = s.tab;
  if (s.buyMetal === 'gold' || s.buyMetal === 'silver') out.buyMetal = s.buyMetal;
  if (typeof s.loggedIn === 'boolean') out.loggedIn = s.loggedIn;
  if (LIVE && !out.pinSet) out.loggedIn = false;                      // no PIN chosen on this phone: log in again
  return out;
}
let saveOff = false;                       // set once the phone's data is cleared: a late save must not bring it back
function saveState(st) { if (saveOff) return; try { localStorage.setItem(STORE_KEY, JSON.stringify({ v: 1, s: Object.fromEntries(KEEP.map(k => [k, st[k]])) })); } catch (e) { } }
function clearSaved() { saveOff = true; try { localStorage.removeItem(STORE_KEY); } catch (e) { } }
const SAVED = loadSaved();
// A one-off message carried across a reload (for example after closing an account)
const CARRY_NOTE = (() => { try { const n = sessionStorage.getItem('pgbx-note'); sessionStorage.removeItem('pgbx-note'); return n || ''; } catch (e) { return ''; } })();

// Account data. Cleared on logout and session end; hidden while browsing as a guest.
const ACCOUNT_BLANK = LIVE ? { synced: false, phone: '', missing: [], lastIban: '', termsVersion: null, ledger: [], orders: [], redemptions: [], notifications: [], alerts: [], appraisals: [], giftOrders: [], chats: [], barSales: [], banner: null, apprDraft: null, giftDraft: null, micro: { grams: 0, txns: [], lots: null },
  profile: { name: '', cnic: '', dob: '', email: '', address: '' }, kyc: { status: 'none', at: null }, checkout: [], lock: null } : {};
const GUEST_VIEW = { ledger: [], orders: [], redemptions: [], notifications: [], alerts: [], appraisals: [], giftOrders: [], chats: [], barSales: [], banner: null, micro: { grams: 0, txns: [], lots: { buy: { no: 1, filled: 0 }, sell: { no: 1, filled: 0 } } } };
// A request key for a draft: the same draft sent twice (a retry after a lost answer) books once; any change makes a new one
const draftKey = (prefix, d) => { const { key, ...rest } = d; return prefix + (key || '') + hex(sha256(new TextEncoder().encode(JSON.stringify(rest)))).slice(0, 24); };
const apprDefaults = s => ({ key: uid() + uid(), items: [{ metal: 'gold', karat: '', approx_g: 0, note: '' }], date: '', slot: '', city: (s.svc && s.svc.appraisal.cities[0]) || 'Karachi', area: '', address: (s.profile && s.profile.address) || '', phone: s.phone || '', notes: '' });
const giftDefaults = s => { const it = (s.svc && s.svc.gift.items[0]) || { id: 'gg-1g', metal: 'gold', shapes: ['coin'] };
  return { key: uid() + uid(), metal: it.metal, item: it.id, shape: (it.shapes || ['coin'])[0], design: 'eid', engraving: '', message: '', packaging: 'premium', name: '', phone: '', city: (s.svc && s.svc.gift.cities && s.svc.gift.cities[0]) || 'Karachi', address: '',
  deliverBy: pkDay(Date.now() + (((s.svc && s.svc.gift.leadDays) || 5) + 2) * 86400e3) }; };

export { TABS, OPEN_TABS, GUEST_PUSH, GUEST_REASON, KEEP, saveState, clearSaved, SAVED, CARRY_NOTE, ACCOUNT_BLANK, GUEST_VIEW, draftKey, apprDefaults, giftDefaults };
