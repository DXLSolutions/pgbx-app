// The app shell: shared state, every action, navigation and the screen on top.
import * as Live from '../live.js';
import { html, useEffect, useMemo, useRef, useState } from '../vendor/htm-preact-standalone-3.1.1.module.js';
import { API_BASES, API_URLS, AUTOLOCK_MS, DATA_STALE_MS, DAY_LIMIT, FEED_FAIL, FORCE_SIM, KYC_START, LOCK_S, MAX_UNITS, MICRO_QUOTE_MS, MIN_PURCHASE, PIN_DEFAULT, POLL_MS, PUBLIC_RETRY_MS, RATE_CHAT, RESERVE_MS, SIM_TICK_MS, STALE_MS, START, SYNC_MS, TOLA, WA_PAY, setWaPay, applyLimits } from './config.js';
import { DEALERS, P, PRODUCTS, initialDealerStock, kmTo, learnProduct, metalName, pname } from './data/catalog.js';
import { applyLive, initialLedger, initialRates, priceOf, rateOf } from './data/rates.js';
import { LIVE, TERMS_VERSION } from './env.js';
import { PIN_COOLDOWN_AT, PIN_MAX_FAILS } from './lib/auth.js';
import { buzz, fmt, fmtW, sameDay, uid } from './lib/format.js';
import { fetchT } from './lib/net.js';
import { pinOk, pinStore } from './lib/pin.js';
import { AccountScreen, ChangePin, CloseAccount, InfoScreen } from './screens/account.js';
import { CreatePin, LockScreen, Login, Splash, bioName } from './screens/auth.js';
import { BuyList, CartScreen, PayScreen, Processing, ProductScreen, Receipt } from './screens/buy.js';
import { ChatScreen, ChatsScreen, SellBarsScreen, chatSummary, keepFile, normDetails } from './screens/chat.js';
import { InboxScreen, NotifSettings, PushBanner } from './screens/inbox.js';
import { MicroScreen, MicroSell, MicroTxn, fmtG, microQuote } from './screens/micro.js';
import { KycScreen, ProfileScreen } from './screens/profile.js';
import { HistoryScreen, RatesHome } from './screens/rates.js';
import { CodeScreen, RedeemScreen } from './screens/redeem.js';
import { AppraisalBook, AppraisalDetail, GiftDetail, GiftNew, LINK_NAMES, SVC_SAMPLE, ServicesScreen, WorthScreen, dayName, giftPrice, pkTime, slotName, ymd } from './screens/services.js';
import { StatementScreen, WalletScreen } from './screens/wallet.js';
import { ACCOUNT_BLANK, CARRY_NOTE, GUEST_PUSH, GUEST_REASON, GUEST_VIEW, KEEP, OPEN_TABS, SAVED, TABS, apprDefaults, clearSaved, draftKey, giftDefaults, saveState } from './state.js';
import { linesText, linesTotal, linesUnits } from './ui/components.js';
import { Icon } from './ui/icons.js';
import { ACT, setAct } from './ui/render.js';

function App() {
  const [phase, setPhase] = useState(START === 'home' ? 'app' : START === 'login' ? 'login' : START === 'pin' ? 'pin' : 'splash');
  const returning = !!(SAVED && SAVED.loggedIn);   // a returning customer unlocks with the PIN instead of logging in again
  const [st, setSt] = useState(() => ({
    guest: false, tab: 'rates', stack: [], navDir: 'fade', buyMetal: 'gold', qty: 1, lock: null, method: 'bank', paying: false, loginEmail: '', phone: '',
    rates: initialRates(), ledger: LIVE ? [] : initialLedger(), orders: [], redemptions: [], dealerStock: LIVE ? {} : initialDealerStock(), premiums: null,
    biometric: !LIVE, toast: null, lockNote: '', loginNote: '',   // production: only when the customer switches it on
    // loginIntent: why the customer was sent to log in and where to take them afterwards ({ note, go: { tab } | { pid } })
    loginIntent: CARRY_NOTE ? { note: CARRY_NOTE } : null, pinReset: false, tips: {},
    // pinSet: whether this phone has a PIN the customer chose. Demo links that skip login use the demo PIN.
    pinSet: LIVE ? false : !!SAVED || START === 'home' || START === 'pin',
    profile: LIVE ? { name: '', cnic: '', dob: '', email: '', address: '' } : { name: 'Ahmed Khan', cnic: KYC_START === 'verified' ? '42000-0000000-1' : '', dob: KYC_START === 'verified' ? '1990-01-01' : '', email: '', address: '' },
    kyc: { status: KYC_START, at: KYC_START === 'verified' ? Date.now() - 20 * 86400e3 : null },
    pin: LIVE ? null : PIN_DEFAULT, pinFails: 0, pinLockUntil: 0,
    cart: [], checkout: [], checkoutFrom: 'now', simCreditFail: false,
    appraisals: [], giftOrders: [], worth: [], chats: [], barSales: [], apprDraft: null, giftDraft: null, svc: LIVE ? null : SVC_SAMPLE,
    // $1 gold. Demo: the pool already holds other customers' gold, so the open lot isn't empty.
    micro: { grams: 0, txns: [], lots: { buy: { no: 3, filled: 7.912 }, sell: { no: 1, filled: 2.406 } } }, microQuote: null,
    notifications: [], banner: null, notifPrefs: { push: true, sms: true, email: false, alerts: true },
    alerts: [], history: {}, dialog: null, offline: typeof navigator !== 'undefined' && navigator.onLine === false,
    authCfg: LIVE ? { checked: false } : { checked: true, google: true },
    loggedIn: false,
    ...(SAVED || {}),
    ...(START === 'home' ? { loggedIn: true } : {}),
    ...(KYC_START === 'verified' ? { kyc: { status: 'verified', at: Date.now() - 20 * 86400e3 }, profile: { ...((SAVED && SAVED.profile) || { name: 'Ahmed Khan', email: '', address: '' }), cnic: (SAVED && SAVED.profile && SAVED.profile.cnic) || '42000-0000000-1', dob: (SAVED && SAVED.profile && SAVED.profile.dob) || '1990-01-01' } } : {}),
  }));
  const [now, setNow] = useState(Date.now());
  const phaseRef = useRef(phase); phaseRef.current = phase;
  const set = patch => setSt(s => ({ ...s, ...(typeof patch === 'function' ? patch(s) : patch) }));
  const lastActive = useRef(Date.now());
  const committed = useRef(new Set(st.orders.map(o => o.id)));       // idempotency (Rule 2 / NFR-1), survives refresh
  const receipts = useRef(new Set(st.orders.map(o => o.receipt)));
  const histLoading = useRef({});
  const lockSeq = useRef(0);
  const aRef = useRef(null);
  const guardRef = useRef(null);          // set by a screen with unsaved work; called with the navigation it would interrupt
  const stRef = useRef(null);             // latest state for the system back handler
  const histDepth = useRef(0), ignorePop = useRef(null);   // ignorePop: depth an app-initiated history.go() is heading to

  // On-screen keyboard: when it takes the bottom of the screen, the tab bar and the action bar's summary step aside so the
  // field being typed in stays visible above the buttons
  useEffect(() => {
    // Some phones shrink only the visible area, others (the Android app) the whole page: the second is caught by
    // comparing with the tallest page seen in this orientation while a text field has focus
    const vv = window.visualViewport; if (!vv) return;
    const tall = {};
    const typing = () => { const e = document.activeElement; return !!e && (e.tagName === 'TEXTAREA' || (e.tagName === 'INPUT' && !/^(checkbox|radio|button|submit|file|range|color)$/.test(e.type))); };
    const f = () => {
      const o = innerWidth > innerHeight ? 'l' : 'p';
      if (!typing()) tall[o] = Math.max(tall[o] || 0, innerHeight);
      document.documentElement.classList.toggle('kb', innerHeight - vv.height > 150 || (typing() && (tall[o] || innerHeight) - innerHeight > 150));
    };
    f();
    vv.addEventListener('resize', f, { passive: true }); addEventListener('resize', f, { passive: true });
    const out = () => setTimeout(f, 50);
    addEventListener('focusin', f); addEventListener('focusout', out);
    return () => { vv.removeEventListener('resize', f); removeEventListener('resize', f); removeEventListener('focusin', f); removeEventListener('focusout', out); };
  }, []);
  // The clock behind countdowns and "x min ago"; it stops while the app is in the background
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState !== 'hidden') setNow(Date.now()); }, 1000);
    const back = () => { if (document.visibilityState === 'visible') setNow(Date.now()); };
    document.addEventListener('visibilitychange', back);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', back); };
  }, []);
  // Network state: tell the customer when they are offline instead of silently showing old prices
  useEffect(() => {
    const on = () => set({ offline: false }), off = () => set({ offline: true });
    addEventListener('online', on); addEventListener('offline', off);
    return () => { removeEventListener('online', on); removeEventListener('offline', off); };
  }, []);

  // FR-A1: ask the server how customers log in. When it answers but login isn't switched on (no database or Firebase
  // settings yet), say so rather than blame the customer's connection.
  const checkAuth = () => {
    if (!LIVE) return;
    set({ authCfg: { checked: false } });
    Live.config().then(c => {
      applyLimits(c.limits);
      setWaPay(!!(c.payments && c.payments.provider === 'whatsapp'));
      const on = !!c.live && !!c.login && c.login.mode !== 'off';
      set({ authCfg: on ? { checked: true, test: c.login.mode === 'test', google: Live.googleReady() } : { checked: true, unreachable: true, notReady: true } });
    }, () => set({ authCfg: { checked: true, unreachable: true } }));
  };
  useEffect(checkAuth, []);
  useEffect(() => { if (LIVE && phase === 'login' && st.authCfg.checked) Live.warmLogin(); }, [phase, st.authCfg.checked]);

  // Live rates: poll the server every 10 s (FR-R1). If it never answers, fall back to simulation.
  const pollNow = useRef(null), syncNow = useRef(null);
  useEffect(() => {
    if (FEED_FAIL || FORCE_SIM) return;
    let alive = true, idx = 0, polling = false;
    const poll = async () => {
      if (polling) return false;                    // a slow answer is still on its way: don't start another
      polling = true;
      try { return await pollOnce(); } finally { polling = false; }
    };
    const pollOnce = async () => {
      for (let k = 0; k < API_URLS.length; k++) {
        const url = API_URLS[(idx + k) % API_URLS.length];
        try {
          const ctl = new AbortController(); const to = setTimeout(() => ctl.abort(), 8000);
          const r = await fetch(url, { cache: 'no-store', signal: ctl.signal }); clearTimeout(to);
          if (!r.ok) continue;
          const d = await r.json();
          if (!d || !d.ok || !d.metals) continue;
          idx = (idx + k) % API_URLS.length;
          const hdr = { date: r.headers.get('date'), age: r.headers.get('age') };
          if (alive) set(s => applyLive(s, d, hdr));
          return true;
        } catch (e) { }
      }
      return false;
    };
    poll().then(ok => { if (!ok && alive) set(s => (s.rates.mode !== 'connecting' ? {} : LIVE
      ? { toast: { msg: 'Live prices are unavailable right now. Buying is paused until they’re back.', id: Math.random() } }
      : { rates: { ...s.rates, mode: 'sim', updatedAt: Date.now() }, toast: { msg: 'Live rates are unavailable. Showing simulated rates.', id: Math.random() } })); });
    pollNow.current = poll;                          // pull to refresh fetches the rates at once
    // Nothing is fetched while the app is in the background; prices are fetched again the moment it comes back
    const t = setInterval(() => { if (document.visibilityState !== 'hidden') poll(); }, POLL_MS);
    const back = () => { if (document.visibilityState === 'visible') poll(); };
    document.addEventListener('visibilitychange', back);
    return () => { alive = false; clearInterval(t); document.removeEventListener('visibilitychange', back); };
  }, []);

  // Simulated ticks (only when the live feed is unavailable, never with ?feedFail=1)
  useEffect(() => {
    if (FEED_FAIL) return;
    const t = setInterval(() => set(s => {
      if (s.rates.mode !== 'sim') return {};
      const step = (m, vol) => { const b = Math.round(s.rates[m].buy * (1 + (Math.random() - 0.5) * vol)); return { ...s.rates[m], buy: b, hist: [...s.rates[m].hist.slice(1), b] }; };
      return { rates: { ...s.rates, gold: step('gold', 0.003), silver: step('silver', 0.005), updatedAt: Date.now(), tick: s.rates.tick + 1 } };
    }), SIM_TICK_MS);
    return () => clearInterval(t);
  }, []);

  // ---------- production: the server is the source of truth ----------
  const knownNotes = useRef(null);
  const syncSeq = useRef(0);              // only the newest sync's answer is applied
  const readAt = useRef(0);
  const lastSync = useRef(null);          // the newest complete answer, for actions that need what the server now says               // when the customer last marked all notifications read
  const unchanged = (s, d) => { const out = {}; for (const k in d) out[k] = s[k] !== undefined && JSON.stringify(s[k]) === JSON.stringify(d[k]) ? s[k] : d[k]; return out; };
  const sessionEnded = note => { Live.forget(); knownNotes.current = null; syncSeq.current++;
    set({ ...ACCOUNT_BLANK, loggedIn: false, guest: false, stack: [], pinSet: false, pin: null, pinFails: 0, pinLockUntil: 0, biometric: false, loginIntent: null, loginNote: note || 'Your session has ended. Log in again to continue.' }); setPhase('login'); };
  const endedNote = e => (e.code === 'ACCOUNT_INACTIVE' || e.code === 'PIN_LOCKED_OUT' ? e.message : undefined);
  const sync = async () => {
    if (!LIVE) return;
    const n = ++syncSeq.current, n0 = Date.now();
    try {
      const d = await Live.loadAll();
      if (n !== syncSeq.current) return true;                  // a newer sync (or a logout) superseded this one
      lastSync.current = d;
      const ids = [...(d.ledger || []).map(e => e.pid), ...(d.redemptions || []).map(r => r.pid), ...(d.orders || []).flatMap(o => o.lines.map(l => l.pid))];
      if (ids.some(id => !P[id])) { ids.forEach(id => { if (!P[id]) learnProduct({ id }); }); loadProducts(); }
      const fresh = knownNotes.current && d.notifications ? d.notifications.filter(n => !knownNotes.current.has(n.id) && !n.read && !n.quiet) : [];
      if (d.notifications) knownNotes.current = new Set(d.notifications.map(n => n.id));
      // A mark-all-read made while this sync was on its way wins over the older unread flags
      if (d.notifications && readAt.current > n0) d.notifications = d.notifications.map(x => ({ ...x, read: true }));
      // Parts that didn't change keep their old objects, so screens (and Keep lists) don't redraw for nothing
      set(s => {
        const t = s.stack[s.stack.length - 1];
        const reading = fresh.length && fresh[0].link && fresh[0].link.name === 'chat' && t && t.name === 'chat' && t.id === fresh[0].link.id;   // already on screen
        return { ...unchanged(s, d), synced: s.synced || !d.missing.length, banner: fresh.length && !reading && s.notifPrefs.push && !(fresh[0].kind === 'alert' && s.notifPrefs.alerts === false) ? fresh[0] : s.banner };
      });
      return !d.missing.length;
    } catch (e) { if (Live.signedOut(e)) sessionEnded(endedNote(e)); return false; }
  };
  const loadDealers = () => Live.dealers().then(ds => {
    DEALERS.splice(0, DEALERS.length, ...ds.map(d => ({ ...d, km: kmTo(d), out: [] })));
    set({ dealersFailed: false, dealerStock: Object.fromEntries(ds.map(d => [d.id, Object.fromEntries(PRODUCTS.map(p => [p.id, d.available[p.id] || 0]))])) });
  }).catch(() => set({ dealersFailed: true }));
  // Dealers, product premiums and service settings are public. Whatever hasn't loaded is asked for again when the
  // connection comes back, when the app returns to the front, and from the Try again buttons.
  const loadProducts = () => Live.products().then(ps => { ps.forEach(learnProduct); set({ premiums: Object.fromEntries(ps.map(p => [p.id, p.premium_pkr])) }); }).catch(() => {});
  const loadPublic = () => {
    if (!LIVE) return;
    if (!DEALERS.length) loadDealers();
    if (!stRef.current || !stRef.current.premiums) loadProducts();
    // Service fees, deductions and cities from PGBX's settings (public, so guests can use the calculator)
    if (!stRef.current || !stRef.current.svc) Live.servicesConfig().then(c => set({ svc: { purity: c.purity, buybackDeductionPct: c.buybackDeductionPct, appraisal: c.appraisal,
      gift: { ...c.gift, items: c.gift.items.map(i => ({ id: i.id, metal: i.metal, label: i.label, grams: i.grams, shapes: i.shapes })) } } })).catch(() => {});
  };
  useEffect(() => {
    if (!LIVE) return;
    Live.restoreSession();
    loadPublic();
    const again = () => { if (document.visibilityState !== 'hidden') loadPublic(); };
    addEventListener('online', again); document.addEventListener('visibilitychange', again);
    const t = setInterval(again, PUBLIC_RETRY_MS);
    return () => { removeEventListener('online', again); document.removeEventListener('visibilitychange', again); clearInterval(t); };
  }, []);
  const signedIn = phase === 'app' && st.loggedIn && !st.guest;
  // Production: a customer who hasn't accepted the current terms (they changed, or the account is older than the
  // login-screen consent) is asked once per app start; declining logs out.
  const termsAsked = useRef(false);
  useEffect(() => {
    if (!signedIn) { termsAsked.current = false; return; }
    if (!LIVE || !st.synced || termsAsked.current || st.termsVersion === TERMS_VERSION) return;
    termsAsked.current = true;
    set({ dialog: { title: 'Updated terms', body: 'Please read and accept PGBX’s Terms of use and Privacy policy to keep using the app. You can read them in Account › Terms and privacy.',
      confirm: 'I accept', cancel: 'Log out', required: true,
      onConfirm: () => Live.acceptTerms(TERMS_VERSION).then(() => set({ termsVersion: TERMS_VERSION }), e => { termsAsked.current = false; liveFail(e); }),
      onCancel: () => ACT.logout() } });
  }, [signedIn, st.synced, st.termsVersion]);
  useEffect(() => {
    if (!LIVE || !signedIn) return;
    sync();
    const t = setInterval(() => { if (document.visibilityState !== 'hidden') sync(); }, SYNC_MS);
    const vis = () => document.visibilityState === 'visible' && sync();
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [signedIn]);
  // Native app: register for push once signed in, and open what a tapped notification points to
  useEffect(() => {
    const push = LIVE && window.PGBXNative && window.PGBXNative.push;
    if (!push || !signedIn) return;
    push.register(t => Live.registerPush(t.token, t.platform).catch(() => {}));
    const open = e => { sync().then(() => aRef.current.openLink(e.detail)); };   // the newest actions, with the synced state
    addEventListener('pgbx-open-link', open); return () => removeEventListener('pgbx-open-link', open);
  }, [signedIn]);
  // A failed request shows its plain-language message; an expired session goes back to login.
  const liveFail = e => { if (Live.signedOut(e)) sessionEnded(endedNote(e)); else if (!Live.isLocked(e)) toast(e.message); };
  // Production: the server locked the session (a few minutes without use): show the lock screen, keep the place
  const lockApp = note => {
    if (phaseRef.current !== 'app' || !stRef.current.loggedIn || stRef.current.guest) return;
    set({ lockNote: note || 'Enter your PIN to continue', dialog: null }); setPhase('pin');
  };
  // Whenever the lock screen shows, the server session is locked too, so the session can't be used without the PIN
  useEffect(() => { if (LIVE && phase === 'pin') Live.lockNow(); }, [phase]);
  useEffect(() => {
    if (!LIVE) return;
    const locked = () => lockApp();
    let away = 0, limit = 30000;
    // Paying in the in-app browser pauses the app on Android: allow up to 10 minutes for that before locking
    const pause = () => { away = Date.now(); limit = window.PGBXNative?.browserOpen ? 600000 : 30000; };
    const resume = () => { if (away && Date.now() - away > limit) { Live.lockNow(); lockApp('Locked while PGBX was in the background'); } away = 0; };
    const closed = () => { if (phaseRef.current === 'app') sync(); };    // back from a payment page
    addEventListener('pgbx-locked', locked); addEventListener('pgbx-pause', pause); addEventListener('pgbx-resume', resume); addEventListener('pgbx-browser-closed', closed);
    return () => { removeEventListener('pgbx-locked', locked); removeEventListener('pgbx-pause', pause); removeEventListener('pgbx-resume', resume); removeEventListener('pgbx-browser-closed', closed); };
  }, []);

  // Stale when the server stops answering (30 s) or answers with prices that are themselves old (90 s)
  // Production: no live prices yet counts as stale, so nothing can be bought on a guess
  const stale = (LIVE && st.rates.mode !== 'live') || (st.rates.mode !== 'connecting' && (now - (st.rates.polledAt || st.rates.updatedAt) > STALE_MS || now - st.rates.updatedAt > DATA_STALE_MS));
  const top = st.stack[st.stack.length - 1];

  // action: { label, fn } adds a button such as Undo to the toast
  function toast(msg, action) { set({ toast: { msg, id: Math.random(), action } }); }
  // FR-N1: every notice lands in the inbox. A push banner shows only for things that happen in the background
  // (dealer updates, alerts, operations); `quiet` is for actions the customer just took and can already see confirmed.
  // link: the screen the notification opens (a collection, a receipt, a rate chart), so no notification is a dead end.
  function notify(kind, title, body, quiet, link) {
    const n = { id: uid() + uid(), ts: Date.now(), kind, title, body, read: false, link };
    if (LIVE) { if (!quiet) set(s => ({ banner: s.notifPrefs.push ? n : s.banner })); return; }
    set(s => ({ notifications: [n, ...s.notifications].slice(0, 60), banner: s.notifPrefs.push && !quiet && !(kind === 'alert' && s.notifPrefs.alerts === false) ? n : s.banner }));
  }

  // ---------- demo rate chat: a sample PGBX support reply and confirmation (production: real staff in the admin panel) ----------
  const demoAsked = useRef(new Set());
  function demoMsg(id, msg) {
    const ts = Date.now();
    set(s => ({ chats: s.chats.map(c => {
      if (c.id !== id) return c;
      const top = s.stack[s.stack.length - 1], watching = top && top.name === 'chat' && top.id === id;
      const m = { id: c.messages.reduce((a, x) => Math.max(a, x.id), 0) + 1, ts, body: '', ...msg };
      return { ...c, messages: [...c.messages, m], lastAt: ts, lastBody: m.body || (m.attachment ? m.attachment.name : ''), unread: msg.sender === 'staff' && !watching ? (c.unread || 0) + 1 : c.unread || 0 };
    }) }));
    if (msg.sender === 'customer') setTimeout(() => {
      const c = (stRef.current.chats || []).find(x => x.id === id);
      if (c && c.status !== 'closed') demoMsg(id, { sender: 'staff', staffName: 'Sana', body: msg.attachment ? 'Thanks, we’ve received your file.' : 'Thanks, noted. Anything else I can help with on this request?' });
    }, 1500);
  }
  function demoConfirm(id) {
    const s = stRef.current, c = (s.chats || []).find(x => x.id === id);
    const live = c && c.confirmation && c.confirmation.status === 'valid' && c.confirmation.expiresAt > Date.now();
    if (!c || !['open', 'confirmed'].includes(c.status) || live) return;          // a new rate only when there's none in force
    const d = c.details; let prices, total;
    if (c.kind === 'buy_bars' || c.kind === 'sell_bars') {
      const unit = Object.fromEntries(d.lines.map(l => { const p = P[l.product_id]; return [l.product_id, c.kind === 'buy_bars' ? priceOf(p, s.rates) : Math.round(rateOf(s.rates, p.metal).sellGram * p.grams)]; }));
      prices = { unit }; total = d.lines.reduce((a, l) => a + unit[l.product_id] * l.units, 0);
    } else if (c.kind === 'buy_micro') { const q = microQuote(s); prices = { unit_pkr: q.unitPkr, price_gram: q.buyGram, usd_pkr: q.usdPkr }; total = q.unitPkr * d.units; }
    else if (c.kind === 'sell_micro') { const q = microQuote(s); prices = { price_gram: q.sellGram }; total = Math.max(1, Math.floor(d.grams * q.sellGram)); }
    else { const pr = s.svc && giftPrice(d, s.svc, s.rates); if (!pr) return; prices = { metal_pkr: pr.metal, making_pkr: pr.making, packaging_pkr: pr.packaging, delivery_pkr: pr.delivery }; total = pr.total; }
    const conf = { id: 'RC-' + uid() + uid(), kind: c.kind, details: d, prices, total, note: '', status: 'valid', expiresAt: Date.now() + 15 * 60e3, lockId: 'LK-' + uid() };
    set(x => ({ chats: x.chats.map(y => (y.id === id ? { ...y, status: 'confirmed', confirmation: conf } : y)) }));
    demoMsg(id, { sender: 'staff', staffName: 'Sana', body: `Final rate confirmed: ${fmt(total)}. It’s valid for 15 minutes; tap the button below to go ahead.`, confirmationId: conf.id });
    const t = s.stack[s.stack.length - 1];
    notify('chat', 'Final rate confirmed', `${c.summary}: ${fmt(total)}. Valid for 15 minutes.`, !!(t && t.name === 'chat' && t.id === id), { name: 'chat', id });
  }
  function demoSupport(id) {
    const c = (stRef.current.chats || []).find(x => x.id === id);
    const askKey = id + ':' + (c && c.confirmation ? c.confirmation.id : '');   // once per request, and once more after each rate runs out
    if (LIVE || demoAsked.current.has(askKey)) return;
    demoAsked.current.add(askKey);
    const again = c && c.confirmation;
    setTimeout(() => demoMsg(id, { sender: 'staff', staffName: 'Sana', body: again ? 'That rate has run out. I’m checking today’s rate again for you.' : 'Assalam o alaikum! This is Sana from PGBX support. I’m checking today’s rate for your request now.' }), 1800);
    setTimeout(() => demoConfirm(id), 4200);
  }
  // A confirmed rate is used once: the chat is done and says what it was used for
  function demoUsed(conf, ref) {
    set(s => ({ chats: s.chats.map(c => (!c.confirmation || c.confirmation.id !== conf.id ? c : { ...c, status: 'completed', lastAt: Date.now(), confirmation: { ...c.confirmation, status: 'used', usedRef: ref },
      messages: [...c.messages, { id: c.messages.reduce((a, x) => Math.max(a, x.id), 0) + 1, sender: 'system', body: `Done at the confirmed rate · ${ref}`, ts: Date.now() }] })) }));
  }

  // FR-B2: refresh locked prices at zero while on product, cart or pay
  useEffect(() => {
    if (st.lock && !st.lock.confirmed && top && ['product', 'cart', 'pay'].includes(top.name) && now >= st.lock.expiresAt) {
      if (RATE_CHAT) { set(s => (s.lock && !s.lock.confirmed ? { lock: lockFor(s, Object.keys(s.lock.prices)) } : {})); return; }   // indicative: no toast, no server lock
      if (LIVE) { if (!st.lock.renewing && now >= (st.lock.retryAt || 0)) { set(s => ({ lock: { ...s.lock, renewing: true } })); serverLock(Object.keys(st.lock.prices), true); } return; }
      set(s => ({ lock: { prices: Object.fromEntries(Object.keys(s.lock.prices).map(pid => [pid, priceOf(P[pid], s.rates)])), expiresAt: Date.now() + LOCK_S * 1000 } }));
      toast('Prices updated to the latest rate');
    }
  }, [now]);

  // Every price on product, cart and payment must come from the current lock. Going back from the cart to a product
  // (or any other path) that leaves a needed price out of the lock gets a new lock instead of showing no price.
  const needPids = !top ? [] : top.name === 'product' ? [top.pid] : top.name === 'cart' ? st.cart.map(l => l.pid) : top.name === 'pay' ? st.checkout.map(l => l.pid) : [];
  const needKey = needPids.join(',');
  useEffect(() => {
    // a rate confirmed in chat is only for its checkout: anywhere else gets the ordinary indicative price
    if (!needPids.length || (st.lock && !(st.lock.confirmed && top.name !== 'pay') && needPids.every(pid => Number.isFinite(st.lock.prices[pid])))) return;
    if (LIVE) { set(s => ({ lock: lockFor(s, needPids) })); serverLock(needPids); }
    else set(s => ({ lock: lockFor(s, needPids) }));
  }, [needKey, top && top.name, st.lock && Object.keys(st.lock.prices).join(','), st.rates && st.rates.mode]);   // prices back: a fresh lock

  // $1 gold: refresh the server's quote every 20 s while its screens are open
  const microOpen = !!top && ['micro', 'micro-sell'].includes(top.name);
  useEffect(() => {
    if (!LIVE || !microOpen) return;
    const get = () => Live.microQuote().then(q => set({ microQuote: q }), () => {});
    get(); const t = setInterval(() => { if (document.visibilityState !== 'hidden') get(); }, MICRO_QUOTE_MS); return () => clearInterval(t);
  }, [microOpen]);

  // FR-A4: auto-lock after 2 minutes of inactivity
  useEffect(() => {
    if (phase === 'app' && !st.guest && !(top && ['processing', 'kyc'].includes(top.name)) && now - lastActive.current > AUTOLOCK_MS) {
      if (LIVE) Live.lockNow();
      set({ lockNote: 'Locked after 2 minutes of inactivity' }); setPhase('pin');
    }
  }, [now]);

  // FR-R6: check price alerts on every rate update
  useEffect(() => {
    if (st.rates.mode === 'connecting' || LIVE) return;    // production: the server checks alerts on every rate update
    const fired = st.alerts.filter(a => a.active && (a.dir === 'above' ? st.rates[a.metal].buy >= a.target : st.rates[a.metal].buy <= a.target));
    if (!fired.length) return;
    set(s => ({ alerts: s.alerts.map(a => (fired.some(f => f.id === a.id) ? { ...a, active: false, firedAt: Date.now() } : a)) }));
    fired.forEach(a => notify('alert', `${metalName(a.metal)} is ${a.dir} ${fmt(a.target)}`, `Buy rate is now ${fmt(st.rates[a.metal].buy)} per tola.`, false, { name: 'history', metal: a.metal }));
  }, [st.rates.tick, st.rates.updatedAt, st.alerts.length]);

  // Saving serialises everything kept on the phone (in the demo, every record), so it never runs inside a tap or a
  // screen change: it waits for an idle moment, and is flushed at once if the app is closed or hidden.
  const saveLater = useRef(null);
  useEffect(() => {
    saveLater.current && saveLater.current.cancel();
    const go = () => { saveLater.current = null; saveState(st); };
    const idle = window.requestIdleCallback ? requestIdleCallback(go, { timeout: 1000 }) : setTimeout(go, 300);
    saveLater.current = { go, cancel: () => (window.cancelIdleCallback && window.requestIdleCallback ? cancelIdleCallback(idle) : clearTimeout(idle)) };
  }, KEEP.map(k => st[k]));
  useEffect(() => {
    const flush = () => { const w = saveLater.current; if (w) { w.cancel(); w.go(); } };
    const hide = () => { if (document.visibilityState === 'hidden') flush(); };
    addEventListener('pagehide', flush); document.addEventListener('visibilitychange', hide);
    return () => { removeEventListener('pagehide', flush); document.removeEventListener('visibilitychange', hide); };
  }, []);

  useEffect(() => { if (!st.toast) return; const t = setTimeout(() => set({ toast: null }), st.toast.action ? 5000 : 2800); return () => clearTimeout(t); }, [st.toast]);
  useEffect(() => { if (!st.banner) return; const t = setTimeout(() => set({ banner: null }), 3800); return () => clearTimeout(t); }, [st.banner]);

  // Derived wallet state from the ledger (FR-W3)
  const holdings = useMemo(() => { const h = {}; st.ledger.forEach(e => { h[e.pid] = (h[e.pid] || 0) + e.delta; }); return h; }, [st.ledger]);
  const statusOf = r => ((r.status === 'requested' || r.status === 'ready') && now > r.expiresAt ? 'expired' : r.status);
  const reserved = {}; st.redemptions.forEach(r => { const s = statusOf(r); if (s === 'requested' || s === 'ready') reserved[r.pid] = (reserved[r.pid] || 0) + r.units; });
  // Units a dealer can still promise: stock minus active reservations there (FR-D2). Production gets this from the server.
  const dealerFree = (did, pid) => {
    const stock = (st.dealerStock[did] && st.dealerStock[did][pid]) || 0;
    if (LIVE) return stock;
    const held = st.redemptions.reduce((a, r) => { const s = statusOf(r); return a + (r.dealerId === did && r.pid === pid && (s === 'requested' || s === 'ready') ? r.units : 0); }, 0);
    return Math.max(0, stock - held);
  };
  const walletValue = (() => { let gold = 0, silver = 0, goldG = 0, silverG = 0; PRODUCTS.forEach(p => { const n = holdings[p.id] || 0; if (!n) return; const v = n * p.grams * rateOf(st.rates, p.metal).sellGram;
    if (p.metal === 'gold') { gold += v; goldG += n * p.grams; } else { silver += v; silverG += n * p.grams; } });
    const mg = st.guest ? 0 : st.micro.grams, mv = Math.floor(mg * rateOf(st.rates, 'gold').sellGram);   // $1 gold counts as gold
    return { gold: gold + mv, silver, goldG: goldG + mg, silverG, total: gold + silver + mv, microG: mg, micro: mv }; })();
  // Same rule as the server: today's orders that are paid or still payable, plus gift orders (failed, expired and refunded ones don't count)
  const spentToday = st.orders.filter(o => sameDay(o.ts, now) && (!LIVE || ['pending', 'credited', 'flagged'].includes(o.status))).reduce((a, o) => a + (Number(o.total) || 0), 0)
    + st.giftOrders.filter(g => sameDay(g.createdAt, now) && !['cancelled', 'expired'].includes(g.status)).reduce((a, g) => a + (Number(g.total) || 0), 0)
    + st.micro.txns.filter(t => t.side === 'buy' && sameDay(t.ts, now) && ['credited', 'pending_payment'].includes(t.status)).reduce((a, t) => a + (Number(t.amount) || 0), 0);
  const unread = st.notifications.filter(n => !n.read).length;

  const tabIndex = t => TABS.findIndex(x => x[0] === t);
  const tabScroll = useRef({});
  const rememberTabScroll = () => {
    const scroll = document.querySelector('.view .scroll');
    if (scroll) tabScroll.current[st.tab] = scroll.scrollTop;
  };
  const lockFor = (s, pids) => ({ expiresAt: Date.now() + LOCK_S * 1000, prices: Object.fromEntries(pids.map(pid => [pid, priceOf(P[pid], s.rates)])), pending: LIVE && !RATE_CHAT });
  // Production: the price shown on product, cart and payment is the server's lock; nothing can be paid until it arrives.
  // Only the newest request's answer is used, so a slow lock for another product can't replace this one.
  // A server price lock is only needed when prices are paid as shown; with the rate chat the only payable lock is the one
  // support confirms. A late answer never replaces a confirmed lock.
  const serverLock = (pids, renewed) => {
    if (!LIVE || RATE_CHAT || !pids.length) return;
    const n = ++lockSeq.current;
    Live.lock(pids).then(l => { if (n !== lockSeq.current) return; set(s => (s.lock && s.lock.confirmed ? {} : { lock: l })); if (renewed) toast('Prices updated to the latest rate'); },
      e => { if (n !== lockSeq.current) return; set(s => (s.lock && !s.lock.confirmed ? { lock: { ...s.lock, pending: true, renewing: false, retryAt: Date.now() + 15000, error: e.message } } : {})); liveFail(e); });
  };
  const credit = (s, o) => [...s.ledger, ...o.lines.map(l => ({ id: 'L-' + uid(), ts: Date.now(), pid: l.pid, delta: l.units, reason: 'purchase', ref: o.receipt, price: l.unit }))];
  const A = {
    set, toast,
    // Confirmation sheet for consequential actions: { title, body, confirm, cancel, danger, onConfirm }
    confirm: d => set({ dialog: d }),
    closeDialog: () => set({ dialog: null }),
    // Leaving a screen with unsaved work asks first (see `guard`); everything else navigates immediately.
    leave: fn => (guardRef.current ? guardRef.current(fn) : fn()),
    guard: fn => { guardRef.current = fn; },
    tab: t => {
      if (st.guest && !OPEN_TABS.includes(t)) { A.login(GUEST_REASON[t], { tab: t }); return; }
      A.leave(() => {
        rememberTabScroll();
        set(s => ({ tab: t, stack: [], navDir: s.stack.length ? 'back' : tabIndex(t) > tabIndex(s.tab) ? 'fwd' : tabIndex(t) < tabIndex(s.tab) ? 'back' : 'fade' }));
      });
    },
    push: r => { if (st.guest && !GUEST_PUSH.includes(r.name)) { A.login(r.name === 'collect' ? 'Log in to collect your bars at a dealer.' : 'Log in to continue.', { push: r }); return; } set(s => ({ stack: [...s.stack, r], navDir: 'fwd' })); },
    back: () => A.leave(() => set(s => ({ stack: s.stack.slice(0, -1), navDir: 'back' }))),
    // Open whatever a notification points to; receipts opened this way get a back button.
    openLink: link => {
      // Links come from notifications (saved or from the server): only known screens with valid ids are opened.
      if (!link || typeof link !== 'object' || !LINK_NAMES.includes(link.name)) return;
      if (link.name === 'wallet') { rememberTabScroll(); set({ banner: null, tab: 'wallet', stack: [], navDir: 'fade' }); return; }   // a tab, not a pushed screen
      if (link.name === 'product' && !P[link.pid]) return;
      if (link.name === 'history' && link.metal !== 'gold' && link.metal !== 'silver') return; if (link.name === 'receipt' && link.from === undefined) link = { ...link, from: 'inbox' }; if (link.name === 'receipt' && !st.orders.some(o => o.id === link.oid)) return; if (link.name === 'code' && !st.redemptions.some(r => r.id === link.rid)) return; if (link.name === 'appraisal' && !st.appraisals.some(a => a.id === link.id)) return; if (link.name === 'gift' && !st.giftOrders.some(g => g.id === link.id)) return;
      if (link.name === 'chat' && (typeof link.id !== 'string' || (!LIVE && !st.chats.some(c => c.id === link.id)))) return;
      if (link.name === 'chat') { const t = st.stack[st.stack.length - 1]; if (t && t.name === 'chat' && t.id === link.id) { set({ banner: null }); return; } }
      set(s => ({ banner: null, navDir: 'fwd', stack: [...s.stack, link] })); },
    // Guests are told why they need to log in, and taken where they were going afterwards.
    login: (note, go) => { set({ stack: [], loginNote: '', loginIntent: note ? { note, go } : null }); setPhase('login'); },
    logout: () => {
      if (LIVE) { Live.logout(); knownNotes.current = null; syncSeq.current++; }
      set({ ...ACCOUNT_BLANK, ...(LIVE ? { pinSet: false, pin: null, biometric: false, pinFails: 0, pinLockUntil: 0, cart: [] } : {}), stack: [], guest: false, tab: 'rates', loginNote: '', loginIntent: { note: 'You’ve logged out. Your holdings are safe.' }, loggedIn: false });
      setPhase('login');
    },
    forgotPin: () => { if (LIVE && st.biometric) Live.disableBio().catch(() => { });
      set({ biometric: false, pinReset: true, lockNote: '', loginNote: '', loginIntent: { note: 'Log in again to choose a new PIN.' } }); setPhase('login'); },
    dismissTip: k => set(s => ({ tips: { ...s.tips, [k]: true } })),
    removeLine: pid => {
      const line = st.cart.find(l => l.pid === pid); if (!line) return;
      set(s => ({ cart: s.cart.filter(l => l.pid !== pid) }));
      toast(`Removed ${pname(P[pid])}`, { label: 'Undo', fn: () => set(s => (s.cart.some(l => l.pid === pid) ? {} : { cart: [...s.cart, line] })) });
    },
    // Closing the account: in a real app the server closes it; here the demo data on this phone is erased.
    closeAccount: () => {
      if (LIVE) {
        Live.closeAccount().then(r => {
          if (!r.closed) { toast('Your account can’t be closed yet. Check the items listed.'); sync(); return; }
          clearSaved();
          try { sessionStorage.setItem('pgbx-note', 'Your PGBX account has been closed and your details were removed from this phone.'); } catch (e) { }
          Live.forget().catch(() => { }).then(() => location.reload());    // the saved login is removed before the reload
        }, liveFail);
        return;
      }
      clearSaved(); try { sessionStorage.setItem('pgbx-note', 'Your PGBX account has been closed and your details were removed from this phone.'); } catch (e) { } location.href = location.pathname + '?start=login'; },
    resetDemo: () => { clearSaved(); location.href = location.pathname; },
    report: (ref, text) => {
      const done = () => { A.guard(null); A.toast('Report sent. PGBX support will reply in your notifications.'); A.back(); };
      if (!LIVE) { A.guard(null); A.toast('Report sent to PGBX support (demo)'); A.back(); return; }
      const about = ref.startsWith('o:') ? 'Order ' + ((st.orders.find(o => o.id === ref.slice(2)) || {}).receipt || '') : ref.startsWith('r:') ? (r => (r ? `Collection ${r.code} (${r.units} × ${pname(P[r.pid])}, ${r.dealerName || (DEALERS.find(x => x.id === r.dealerId) || {}).name || 'dealer'})` : 'Collection'))(st.redemptions.find(r => r.id === ref.slice(2))) : 'General';
      if (st.sending) return;                                    // one report per tap
      set({ sending: true });
      Live.report(ref.startsWith('o:') ? 'order' : ref.startsWith('r:') ? 'collection' : 'general', `${about}\n\n${text.trim()}`).then(() => { set({ sending: false }); done(); }, e => { set({ sending: false }); liveFail(e); });
    },
    // ---------- rate chat ----------
    // Opens the chat for this request, or the open one already asking about exactly the same thing
    rateChat: (kind, details, indicative) => {
      if (st.guest) { A.login('Log in to get the final rate from PGBX support.'); return; }
      const d = normDetails(kind, details), sig = kind + JSON.stringify(d);
      const same = st.chats.find(c => ['open', 'confirmed'].includes(c.status) && c.kind + JSON.stringify(normDetails(c.kind, c.details)) === sig);
      if (same) { A.push({ name: 'chat', id: same.id }); return; }
      if (LIVE) {
        if (st.sending) return;
        set({ sending: true });
        Live.openChat(kind, d).then(c => set(s => ({ sending: false, chats: [c, ...s.chats.filter(x => x.id !== c.id)], navDir: 'fwd', stack: [...s.stack, { name: 'chat', id: c.id }] })),
          e => { set({ sending: false }); liveFail(e); });
        return;
      }
      const now = Date.now(), id = 'CH-' + uid() + uid(), summary = chatSummary(kind, d, st.svc);
      const c = { id, ref: `PGBX-C-${ymd(now).slice(2).replace(/-/g, '')}-${uid().toUpperCase().slice(0, 6)}`, kind, details: d, summary, indicative: Math.round(indicative) || null, status: 'open',
        createdAt: now, lastAt: now, unread: 0, confirmation: null,
        messages: [{ id: 1, sender: 'system', body: `${summary}${indicative ? ` · app price ${fmt(indicative)} (indicative)` : ''}. PGBX support will confirm the final rate here.`, ts: now }] };
      set(s => ({ chats: [c, ...s.chats], navDir: 'fwd', stack: [...s.stack, { name: 'chat', id }] }));
    },
    chatSend: (id, body, add) => {
      if (LIVE) return Live.chatSend(id, body).then(m => { add && add(m); set(s => ({ chats: s.chats.map(c => (c.id === id ? { ...c, lastAt: m.ts, lastBody: body } : c)) })); });
      demoMsg(id, { sender: 'customer', body });
      return Promise.resolve();
    },
    chatAttach: (id, up, caption, add) => {
      // the customer's own file is shown from the phone, not downloaded back
      if (LIVE) return Live.chatAttach(id, { name: up.name, mime: up.mime, data: up.data, caption }).then(m => { if (m.attachment) keepFile(m.attachment.id, up.blob); add && add(m); });
      const aid = uid() + uid();
      demoMsg(id, { sender: 'customer', body: caption, attachment: { id: aid, name: up.name, mime: up.mime, url: keepFile(aid, up.blob) } });
      return Promise.resolve();
    },
    chatClose: (id, refresh) => {
      if (LIVE) { Live.chatClose(id).then(() => { sync(); refresh && refresh(); toast('Request closed'); }, liveFail); return; }
      set(s => ({ chats: s.chats.map(c => (c.id !== id ? c : { ...c, status: 'closed', lastAt: Date.now(), confirmation: c.confirmation && c.confirmation.status === 'valid' ? { ...c.confirmation, status: 'withdrawn' } : c.confirmation,
        messages: [...c.messages, { id: c.messages.length + 1, sender: 'system', body: 'You closed this request.', ts: Date.now() }] })) }));
      toast('Request closed');
    },
    // Uses the confirmed rate: checkout for bars, or the purchase / sale itself
    useRate: (chat, conf, iban) => {
      if (st.paying || st.offline) return;
      if (conf.expiresAt <= Date.now()) { toast('The confirmed rate has expired. Ask in the chat for a new one.'); return; }
      const d = conf.details;
      if (chat.kind === 'buy_bars') {
        const lines = d.lines.map(l => ({ pid: l.product_id, units: l.units }));
        const fromCart = JSON.stringify(normDetails('buy_bars', { lines: st.cart.map(l => ({ product_id: l.pid, units: l.units })) })) === JSON.stringify(normDetails('buy_bars', d));
        const orderKey = 'K' + conf.id;
        lockSeq.current++;                                     // any price lock still on its way is now out of date
        set(s => ({ checkout: lines, checkoutFrom: fromCart ? 'cart' : 'chat', paying: false, navDir: 'fwd',
          lock: { id: conf.lockId, prices: conf.prices.unit, expiresAt: conf.expiresAt, confirmed: chat.ref, chatId: chat.id, confId: conf.id },
          stack: [...s.stack, s.kyc.status === 'verified' ? { name: 'pay', orderKey } : { name: 'kyc', next: 'pay', orderKey }] }));
        return;
      }
      if (chat.kind === 'buy_micro') { A.microBuy(d.units, 'K' + conf.id, conf); return; }
      if (chat.kind === 'sell_micro') { set({ lastIban: iban }); A.microSell(Number(d.grams), iban, 'S' + conf.id, conf.total, conf); return; }
      if (chat.kind === 'gift') { A.placeGift(conf); return; }
      if (chat.kind === 'sell_bars') { set({ lastIban: iban }); A.sellBars(conf, iban); }
    },
    sellBars: (conf, iban) => {
      if (st.kyc.status !== 'verified') { A.push({ name: 'kyc' }); return; }
      if (LIVE) {
        set({ paying: true });
        Live.sellBars(conf.id, iban, 'B' + conf.id).then(async b => { await sync(); set({ paying: false }); toast(`Sold · ${fmt(b.total)} on its way to your bank`); }, e => { set({ paying: false }); liveFail(e); });
        return;
      }
      const lines = conf.details.lines, ref = `PGBX-BS-${ymd(Date.now()).slice(2).replace(/-/g, '')}-${uid().toUpperCase()}`;
      if (lines.some(l => (holdings[l.product_id] || 0) - (reserved[l.product_id] || 0) < l.units)) { toast('You no longer have those bars to sell.'); return; }
      set(s => ({ ledger: [...s.ledger, ...lines.map(l => ({ id: 'L-' + uid(), ts: Date.now(), pid: l.product_id, delta: -l.units, reason: 'sale', ref, price: conf.prices.unit[l.product_id] }))],
        barSales: [{ id: uid(), ref, lines: lines.map(l => ({ pid: l.product_id, units: l.units, unit: conf.prices.unit[l.product_id] })), total: conf.total, status: 'pending_payout', payoutTo: '•••• ' + iban.slice(-4), ts: Date.now() }, ...(s.barSales || [])] }));
      demoUsed(conf, ref);
      notify('purchase', 'Bars sold to PGBX', `${fmt(conf.total)} · ${ref}. PGBX will pay it to your bank account ending ${iban.slice(-4)}.`, true, { name: 'wallet' });
      toast(`Sold · ${fmt(conf.total)} on its way to your bank`);
    },
    liveFail: e => liveFail(e),
    demoSupport: id => demoSupport(id),
    // ---------- $1 gold ----------
    openMicro: () => { A.push({ name: 'micro' }); if (LIVE) Live.microQuote().then(q => set({ microQuote: q }), () => {}); },
    microQuote: () => Live.microQuote().then(q => set({ microQuote: q }), liveFail),
    microBuy: (units, key, conf) => {
      if (st.guest) { A.login('Log in to buy $1 gold.', { push: { name: 'micro' } }); return; }
      if (st.kyc.status !== 'verified') { A.push({ name: 'kyc' }); return; }
      const q0 = microQuote(st);
      // a confirmed rate replaces today's indicative $1 price
      const q = conf ? { ...q0, unitPkr: conf.prices.unit_pkr, buyGram: conf.prices.price_gram, gramsPerUnit: Math.round(conf.prices.unit_pkr / conf.prices.price_gram * 1e6) / 1e6 } : q0;
      const total = (q.unitPkr || 0) * units;
      if (st.paying || st.offline || !q.unitPkr) return;
      if (spentToday + total > DAY_LIMIT) { toast(`You can buy up to ${fmt(Math.max(0, DAY_LIMIT - spentToday))} more today.`); return; }
      const done = g => toast(`Gold added: $${units} · ${fmtG(g)}`);
      set(s => ({ paying: true, navDir: 'fade', stack: [...s.stack, { name: 'processing', kind: 'micro' }] }));
      const back = s => ({ paying: false, navDir: 'fade', stack: s.stack.filter(r => r.name !== 'processing') });
      if (LIVE) {
        // The toast says what the server says: gold added, or still waiting for the payment (a provider's page)
        Live.microBuy(units, key, conf && conf.id).then(async o => {
          await sync(); set(back);
          const txns = (lastSync.current && lastSync.current.micro && lastSync.current.micro.txns || []).filter(t => t.orderRef === o.ref);
          if (txns.length && txns.every(t => t.status === 'credited')) done(txns.reduce((a, t) => a + t.grams, 0));
          else toast(WA_PAY ? 'Complete the payment with PGBX staff on WhatsApp. Your gold is added once they confirm it.' : 'Waiting for your payment. Your gold is added as soon as PGBX receives it.');
          Live.microQuote().then(x => set({ microQuote: x }), () => {});
        }, e => { set(back); liveFail(e); });
        return;
      }
      setTimeout(() => set(s => {
        const ts = Date.now(), d = ymd(ts).slice(2).replace(/-/g, ''), orderRef = `PGBX-MO-${d}-${uid()}${uid().slice(0, 2)}`;
        const lots = { ...s.micro.lots, buy: { ...s.micro.lots.buy } }; const txns = [];
        for (let i = 0; i < units; i++) {
          let left = q.gramsPerUnit; const parts = [];
          while (left > 1e-9) {                                   // fill the open lot; the transaction that completes it is split
            const take = Math.min(left, TOLA - lots.buy.filled);
            lots.buy.filled = Math.round((lots.buy.filled + take) * 1e6) / 1e6; left = Math.round((left - take) * 1e6) / 1e6;
            parts.push({ ref: 'PGBX-T-' + String(lots.buy.no).padStart(6, '0'), grams: Math.round(take * 1e6) / 1e6, status: lots.buy.filled >= TOLA ? 'full' : 'filling' });
            if (lots.buy.filled >= TOLA) lots.buy = { no: lots.buy.no + 1, filled: 0 };
          }
          txns.push({ ref: `PGBX-M-${d}-${uid()}${uid().slice(0, 2)}`, side: 'buy', grams: q.gramsPerUnit, amount: q.unitPkr, price: q.buyGram, usd: 1, status: 'credited', ts: ts + i, orderRef, lots: parts });
        }
        return { ...back(s), micro: { grams: Math.round((s.micro.grams + q.gramsPerUnit * units) * 1e6) / 1e6, lots, txns: [...txns.reverse(), ...s.micro.txns].slice(0, 500) } };
      }), 1500);
      if (conf) setTimeout(() => demoUsed(conf, (stRef.current.micro.txns[0] || {}).orderRef || 'PGBX-MO'), 1520);
      setTimeout(() => { done(q.gramsPerUnit * units); notify('purchase', 'Gold added', `$${units} of gold (${fmtG(q.gramsPerUnit * units)}) for ${fmt(total)}`, true, { name: 'micro' }); }, 1550);
    },
    microSell: (grams, iban, key, expected, conf) => {
      if (st.paying || st.offline) return;
      const q = conf ? { ...microQuote(st), sellGram: conf.prices.price_gram } : microQuote(st);
      if (LIVE) {
        set({ paying: true });
        Live.microSell(grams, iban, key, expected, conf && conf.id).then(async t => {
          await sync(); set(s => ({ paying: false, lastIban: iban, navDir: 'fwd', stack: [...s.stack.filter(r => r.name !== 'micro-sell'), { name: 'micro-txn', ref: t.ref }] }));
          toast(`Sold ${fmtG(grams)} · ${fmt(t.amount)} on its way to your bank`);
        }, e => {
          set({ paying: false });
          // The price moved since the customer confirmed: show the new price and let them decide again
          if (e.code === 'PRICE_CHANGED') Live.microQuote().then(x => set({ microQuote: x }), () => {});
          liveFail(e);
        });
        return;
      }
      if (grams > st.micro.grams + 1e-9) { toast('That’s more than you have.'); return; }
      const amount = conf ? conf.total : Math.floor(grams * q.sellGram), ts = Date.now(), ref = `PGBX-MS-${ymd(ts).slice(2).replace(/-/g, '')}-${uid()}${uid().slice(0, 2)}`;
      set(s => {
        const lots = { ...s.micro.lots, sell: { ...s.micro.lots.sell } }; const parts = []; let left = grams;
        while (left > 1e-9) {
          const take = Math.min(left, TOLA - lots.sell.filled);
          lots.sell.filled = Math.round((lots.sell.filled + take) * 1e6) / 1e6; left = Math.round((left - take) * 1e6) / 1e6;
          parts.push({ ref: 'PGBX-TS-' + String(lots.sell.no).padStart(6, '0'), grams: Math.round(take * 1e6) / 1e6, status: lots.sell.filled >= TOLA ? 'full' : 'filling' });
          if (lots.sell.filled >= TOLA) lots.sell = { no: lots.sell.no + 1, filled: 0 };
        }
        const t = { ref, side: 'sell', grams, amount, price: q.sellGram, status: 'pending_payout', ts, payoutTo: '•••• ' + iban.slice(-4), lots: parts };
        return { lastIban: iban, micro: { grams: Math.max(0, Math.round((s.micro.grams - grams) * 1e6) / 1e6), lots, txns: [t, ...s.micro.txns].slice(0, 500) },
          navDir: 'fwd', stack: [...s.stack.filter(r => r.name !== 'micro-sell'), { name: 'micro-txn', ref }] };
      });
      if (conf) demoUsed(conf, ref);
      notify('purchase', 'Gold sold', `${fmtG(grams)} for ${fmt(amount)} · ${ref}. PGBX will pay it to your bank account ending ${iban.slice(-4)}.`, true, { name: 'micro' });
      toast(`Sold ${fmtG(grams)} · ${fmt(amount)} on its way to your bank`);
    },
    // ---------- services ----------
    startAppraisal: items => {
      if (st.guest) { A.login('Log in to book a doorstep appraisal.', { push: { name: 'appraisal-book' } }); if (items) set(s => ({ apprDraft: { ...apprDefaults(s), items } })); return; }
      set(s => ({ apprDraft: items ? { ...apprDefaults(s), ...(s.apprDraft || {}), items } : s.apprDraft || apprDefaults(s), navDir: 'fwd', stack: [...s.stack.filter(r => r.name !== 'appraisal-book'), { name: 'appraisal-book' }] }));
    },
    bookAppraisal: () => {
      const d0 = st.apprDraft, svc = st.svc;
      if (!d0 || !svc || st.paying || st.offline) return;
      const d = { ...d0, items: d0.items.map(i => ({ ...i, approx_g: Math.max(0, Number(i.approx_g) || 0) })) };   // typed as text so "2.5" can be entered
      const phone = d.phone.replace(/\D/g, '').replace(/^92/, '').replace(/^0/, '');
      if (LIVE) {
        set(s => ({ paying: true, navDir: 'fade', stack: [...s.stack, { name: 'processing', kind: 'appraisal' }] }));
        Live.bookAppraisal({ ...d, phone, key: draftKey('A', d0) }).then(async a => { await sync(); set(s => ({ paying: false, apprDraft: null, navDir: 'fade', stack: [...s.stack.filter(r => !['processing', 'appraisal-book'].includes(r.name)), { name: 'appraisal', id: a.id }] })); },
          e => { set(s => ({ paying: false, navDir: 'back', stack: s.stack.filter(r => r.name !== 'processing') })); liveFail(e); });
        return;
      }
      const a = { id: 'AP-' + uid(), ref: `PGBX-A-${ymd(Date.now()).slice(2).replace(/-/g, '')}-${uid().slice(0, 5)}`, createdAt: Date.now(), date: d.date, slot: d.slot, city: d.city, area: d.area.trim(),
        address: d.address.trim(), phone, items: d.items, notes: d.notes.trim(), fee: svc.appraisal.feePkr, visitCode: String(Math.floor(1000 + Math.random() * 9000)), status: 'booked', goldsmith: null, result: null, refundDue: false };
      set(s => ({ paying: true, navDir: 'fade', stack: [...s.stack, { name: 'processing', kind: 'appraisal' }] }));
      setTimeout(() => {
        set(s => ({ paying: false, apprDraft: null, appraisals: [a, ...s.appraisals], navDir: 'fade', stack: [...s.stack.filter(r => !['processing', 'appraisal-book'].includes(r.name)), { name: 'appraisal', id: a.id }] }));
        notify('service', 'Appraisal booked', `${a.ref} · ${dayName(a.date)}, ${slotName(a.slot)}. We’ll confirm your goldsmith before the visit.`, true, { name: 'appraisal', id: a.id });
      }, 1600);
    },
    cancelAppraisal: id => {
      if (LIVE) { Live.cancelAppraisal(id).then(() => { sync(); toast('Visit cancelled'); }, liveFail); return; }
      const a = st.appraisals.find(x => x.id === id); if (!a) return;
      const refund = pkTime(a.date, a.slot.split('-')[0]) - Date.now() >= st.svc.appraisal.freeCancelHours * 3600e3;
      set(s => ({ appraisals: s.appraisals.map(x => (x.id === id ? { ...x, status: 'cancelled', refundDue: refund } : x)) }));
      notify('service', 'Appraisal cancelled', refund ? `${a.ref}. Your visit fee will be refunded.` : `${a.ref}. The fee isn’t refunded this close to the visit.`, true, { name: 'appraisal', id });
      toast('Visit cancelled');
    },
    demoAppraisal: (id, step) => {
      const a = st.appraisals.find(x => x.id === id); if (!a || LIVE) return;
      if (step === 'assign') {
        set(s => ({ appraisals: s.appraisals.map(x => (x.id === id ? { ...x, status: 'confirmed', goldsmith: { name: 'Usman Zargar (sample)', phone: '+92 300 0000000' } } : x)) }));
        notify('service', 'Appraisal confirmed', `Usman Zargar will visit on ${dayName(a.date)}, ${slotName(a.slot)}. Ask for your visit code before opening the door.`, false, { name: 'appraisal', id });
      } else {
        const g = a.items.reduce((t, i) => t + (Number(i.approx_g) || 0), 0) || 10, k = (a.items.find(i => i.karat) || {}).karat || '21K', metal = a.items[0].metal;
        const net = Math.round(g * 0.97 * 10) / 10, pur = (st.svc.purity[metal] || {})[k] || 0.875;
        const value = Math.round(net * pur * rateOf(st.rates, metal).sellGram / 0.999 * (1 - st.svc.buybackDeductionPct[metal] / 100));
        set(s => ({ appraisals: s.appraisals.map(x => (x.id === id ? { ...x, status: 'completed', result: { karat: k, net_g: net, value_pkr: value, summary: `Sample report: tested with a karat meter and calibrated scale. ${k} confirmed; ${fmtW(g - net)} of solder and stones deducted.` } } : x)) }));
        notify('service', 'Appraisal report ready', 'Your assay results are in the app.', false, { name: 'appraisal', id });
      }
    },
    startGift: () => {
      if (st.guest) { A.login('Log in to send gold or silver as a gift.', { push: { name: 'gift-new' } }); return; }
      set(s => ({ giftDraft: s.giftDraft || giftDefaults(s), navDir: 'fwd', stack: [...s.stack, { name: 'gift-new' }] }));
    },
    placeGift: conf => {
      // The recipient's details stay on screen only (not saved on the phone). If the app was closed since the rate was
      // confirmed, the gift is set up again from the chat and the customer adds the delivery details.
      if (conf && !st.giftDraft && st.svc) {
        set(s => ({ giftDraft: { ...giftDefaults(s), ...normDetails('gift', conf.details), metal: ((s.svc.gift.items.find(i => i.id === conf.details.item) || giftDefaults(s)).metal) }, navDir: 'fwd', stack: [...s.stack, { name: 'gift-new' }] }));
        toast('Add the delivery details, then tap Get final rate to pay at your confirmed rate.');
        return;
      }
      const d = st.giftDraft, svc = st.svc;
      if (!svc) { toast('Gift details are still loading. Try again in a moment.'); return; }
      if (!d || st.paying || st.offline || (stale && !conf)) return;
      if (conf && JSON.stringify(normDetails('gift', d)) !== JSON.stringify(normDetails('gift', conf.details))) { toast('The gift was changed after the rate was confirmed. Ask in the chat for a new rate.'); return; }
      if (st.kyc.status !== 'verified') { A.push({ name: 'kyc', next: 'gift' }); return; }
      const phone = d.phone.replace(/\D/g, '').replace(/^92/, '').replace(/^0/, '');
      if (LIVE) {
        set(s => ({ paying: true, navDir: 'fade', stack: [...s.stack, { name: 'processing', kind: 'gift' }] }));
        Live.placeGift({ ...d, phone, key: draftKey('G', d) + (conf ? conf.id.slice(0, 8) : ''), confirmationId: conf ? conf.id : undefined }).then(async g => { await sync(); set(s => ({ paying: false, giftDraft: null, navDir: 'fade', stack: [...s.stack.filter(r => !['processing', 'gift-new'].includes(r.name)), { name: 'gift', id: g.id }] })); },
          e => { set(s => ({ paying: false, navDir: 'back', stack: s.stack.filter(r => r.name !== 'processing') })); liveFail(e); });
        return;
      }
      const pr = conf ? { metal: conf.prices.metal_pkr, making: conf.prices.making_pkr, packaging: conf.prices.packaging_pkr, delivery: conf.prices.delivery_pkr, total: conf.total } : giftPrice(d, svc, st.rates);
      if (spentToday + pr.total > DAY_LIMIT) { toast(`You can spend up to ${fmt(Math.max(0, DAY_LIMIT - spentToday))} more today.`); return; }
      const g = { id: 'GF-' + uid(), ref: `PGBX-G-${ymd(Date.now()).slice(2).replace(/-/g, '')}-${uid().slice(0, 5)}`, createdAt: Date.now(), item: d.item, shape: d.shape, design: d.design,
        engraving: d.engraving.trim(), message: d.message.trim(), packaging: d.packaging, recipient: { name: d.name.trim(), phone, city: d.city, address: d.address.trim() }, deliverBy: d.deliverBy,
        metal_pkr: pr.metal, making_pkr: pr.making, packaging_pkr: pr.packaging, delivery_pkr: pr.delivery, total: pr.total, status: 'placed', tracking: null, refundDue: false };
      set(s => ({ paying: true, navDir: 'fade', stack: [...s.stack, { name: 'processing', kind: 'gift' }] }));
      if (conf) demoUsed(conf, g.ref);
      setTimeout(() => {
        set(s => ({ paying: false, giftDraft: null, giftOrders: [g, ...s.giftOrders], navDir: 'fade', stack: [...s.stack.filter(r => !['processing', 'gift-new'].includes(r.name)), { name: 'gift', id: g.id }] }));
        notify('service', 'Gift order placed', `${g.ref} · ${fmt(g.total)}. Delivery by ${dayName(g.deliverBy)}.`, true, { name: 'gift', id: g.id });
      }, 1800);
    },
    cancelGift: id => {
      if (LIVE) { Live.cancelGift(id).then(() => { sync(); toast('Gift order cancelled'); }, liveFail); return; }
      set(s => ({ giftOrders: s.giftOrders.map(x => (x.id === id && x.status === 'placed' ? { ...x, status: 'cancelled', refundDue: true } : x)) }));
      notify('service', 'Gift order cancelled', 'Your payment will be refunded to your payment method.', true, { name: 'gift', id });
      toast('Gift order cancelled');
    },
    demoGift: id => {
      const g = st.giftOrders.find(x => x.id === id); if (!g || LIVE) return;
      const next = { placed: 'in_production', in_production: 'dispatched', dispatched: 'delivered' }[g.status]; if (!next) return;
      const tracking = next === 'dispatched' ? 'TCS' + Math.floor(100000000 + Math.random() * 900000000) : g.tracking;
      set(s => ({ giftOrders: s.giftOrders.map(x => (x.id === id ? { ...x, status: next, tracking } : x)) }));
      const msg = { in_production: ['Your gift is being made', `${g.ref} is in production at the PGBX refinery.`], dispatched: ['Your gift is on its way', `Insured courier, tracking ${tracking}. The recipient will need their CNIC.`],
        delivered: ['Gift delivered', `${g.ref} was delivered to ${g.recipient.name}.`] }[next];
      notify('service', msg[0], msg[1], false, { name: 'gift', id });
    },
    lockNow: () => { if (LIVE) Live.lockNow(); set({ lockNote: 'App locked', stack: [] }); setPhase('pin'); },
    // Demo: a new PIN is kept on this phone. Production: saved on the server with the current PIN; answers true or the error.
    setPin: (p, current) => {
      if (!LIVE) { set({ pin: pinStore(p) }); notify('security', 'PIN changed', 'Your app PIN was changed on this device.', true); toast('PIN changed'); return; }
      return Live.setPin(p, current).then(() => { toast('PIN changed'); return true; }, e => { if (Live.signedOut(e)) { sessionEnded(endedNote(e)); return { message: e.message }; } return e; });
    },
    pinWrong: () => pinFail(),
    // Production: push and price-alert choices are saved on the server, which applies them when sending
    setNotif: (k, v) => {
      const before = st.notifPrefs;
      set(s => ({ notifPrefs: { ...s.notifPrefs, [k]: v } }));
      if (LIVE && (k === 'push' || k === 'alerts')) Live.saveNotifPrefs({ [k]: v }).catch(e => { set({ notifPrefs: before }); liveFail(e); });
    },
    sync: () => { sync().then(okd => { if (!okd) toast('Your account didn’t fully load. Check your connection and try again.'); }); },
    reloadPublic: () => loadPublic(),
    setBio: on => {
      if (!LIVE) { set({ biometric: on }); return; }
      if (!on) { set({ biometric: false }); Live.disableBio(); return; }
      const b = window.PGBXNative && window.PGBXNative.biometric;
      if (!b) return;
      b.verify('Turn on ' + bioName()).then(okd => okd && Live.enableBio().then(r => { if (r) { set({ biometric: true }); toast(bioName() + ' is on'); } }, liveFail));
    },
    openHistory: metal => set(s => ({ stack: [...s.stack, { name: 'history', metal }], navDir: 'fwd' })),
    openProduct: pid => {
      if (st.guest) { A.login(`Log in to buy ${pname(P[pid])}.`, { pid }); return; }
      const p = P[pid];
      set(s => ({ buyMetal: p.metal, qty: 1, navDir: 'fwd', stack: [...s.stack, { name: 'product', pid }], lock: lockFor(s, [pid]) }));
      serverLock([pid]);
    },
    openCart: () => { set(s => ({ navDir: 'fwd', stack: [...s.stack, { name: 'cart' }], lock: lockFor(s, s.cart.map(l => l.pid)) })); serverLock(st.cart.map(l => l.pid)); },
    addToCart: (pid, units) => {
      const total = linesUnits(st.cart) + units;
      if (total > MAX_UNITS) { toast(`You can buy up to ${MAX_UNITS} bars per order. Your cart already has ${linesUnits(st.cart)}.`); return; }
      set(s => { const ex = s.cart.find(l => l.pid === pid); return { cart: ex ? s.cart.map(l => (l.pid === pid ? { ...l, units: l.units + units } : l)) : [...s.cart, { pid, units }] }; });
      toast(`Added ${units} × ${pname(P[pid])} to your cart`);
    },
    cartUnits: (pid, units) => set(s => ({ cart: units <= 0 ? s.cart.filter(l => l.pid !== pid) : s.cart.map(l => (l.pid === pid ? { ...l, units } : l)) })),
    checkout: from => {
      if (stale) return;
      if (RATE_CHAT) {                                 // the final rate comes from PGBX support, so the next step is the chat
        const lines = from === 'cart' ? st.cart : [{ pid: top.pid, units: st.qty }];
        if (!lines.length) return;
        if (linesUnits(lines) > MAX_UNITS) { toast(`You can buy up to ${MAX_UNITS} bars per order.`); return; }
        const total = linesTotal(lines, Object.fromEntries(lines.map(l => [l.pid, (st.lock && st.lock.prices[l.pid]) || priceOf(P[l.pid], st.rates)])));
        if (spentToday + total > DAY_LIMIT) { toast(`You can buy up to ${fmt(Math.max(0, DAY_LIMIT - spentToday))} more today.`); return; }
        if (MIN_PURCHASE && total < MIN_PURCHASE) { toast(`The minimum order is ${fmt(MIN_PURCHASE)}.`); return; }
        A.rateChat('buy_bars', { lines: lines.map(l => ({ product_id: l.pid, units: l.units })) }, total);
        return;
      }
      if (LIVE && (!st.lock || st.lock.pending)) { toast('Getting the latest price. Try again in a moment.'); return; }
      if (LIVE && MIN_PURCHASE && linesTotal(from === 'cart' ? st.cart : [{ pid: top.pid, units: st.qty }], st.lock.prices) < MIN_PURCHASE) { toast(`The minimum order is ${fmt(MIN_PURCHASE)}.`); return; }
      const lines = from === 'cart' ? st.cart : [{ pid: top.pid, units: st.qty }];
      if (!lines.length) return;
      if (!st.lock || !lines.every(l => Number.isFinite(st.lock.prices[l.pid]))) { toast('Getting the latest price. Try again in a moment.'); return; }
      const total = linesTotal(lines, st.lock.prices);
      if (linesUnits(lines) > MAX_UNITS) { toast(`You can buy up to ${MAX_UNITS} bars per order.`); return; }
      if (spentToday + total > DAY_LIMIT) { toast(`You can buy up to ${fmt(Math.max(0, DAY_LIMIT - spentToday))} more today.`); return; }
      const orderKey = 'K' + uid() + uid();
      set(s => ({ checkout: lines, checkoutFrom: from, paying: false, navDir: 'fwd', stack: [...s.stack, s.kyc.status === 'verified' ? { name: 'pay', orderKey } : { name: 'kyc', next: 'pay', orderKey }] }));
    },
    pay: () => {
      if ((stale && !(st.lock && st.lock.confirmed)) || st.paying || st.offline) return;
      if (st.lock && st.lock.confirmed && st.lock.expiresAt <= Date.now()) { toast('The confirmed rate has expired. Ask in the chat for a new one.'); return; }
      if (LIVE) {
        if (!st.lock || st.lock.pending || !st.checkout.every(l => Number.isFinite(st.lock.prices[l.pid]))) return;
        const key = top.orderKey;
        set(s => ({ paying: true, navDir: 'fade', stack: [...s.stack, { name: 'processing' }] }));
        Live.placeOrder({ lockId: st.lock.id, lines: st.checkout, method: st.method, key }).then(async o => {
          await sync();
          set(s => ({ paying: false, navDir: 'fade', cart: s.checkoutFrom === 'cart' ? [] : s.cart, stack: [{ name: 'receipt', oid: o.id }], lock: null }));
        }, e => {
          // Back to the payment screen with the reason; the same key makes a retry safe (no double order)
          set(s => ({ paying: false, navDir: 'back', stack: s.stack.filter(r => r.name !== 'processing') }));
          if (!st.lock.confirmed && (e.code === 'LOCK_EXPIRED' || e.code === 'RATES_STALE')) serverLock(st.checkout.map(l => l.pid), true);
          liveFail(e);
        });
        return;
      }
      const key = top.orderKey; const fail = st.simCreditFail;
      if (!st.lock || !st.checkout.length || !st.checkout.every(l => Number.isFinite(st.lock.prices[l.pid]))) { toast('Getting the latest price. Try again in a moment.'); return; }
      const conf = st.lock.confirmed ? { id: st.lock.confId } : null;
      const lines = st.checkout.map(l => ({ ...l, unit: st.lock.prices[l.pid] }));
      const total = lines.reduce((a, l) => a + l.unit * l.units, 0);
      if (spentToday + total > DAY_LIMIT) return;
      set(s => ({ paying: true, navDir: 'fade', stack: [...s.stack, { name: 'processing', fail }] }));
      setTimeout(() => {
        if (committed.current.has(key)) return;      // process exactly once (Rule 2)
        committed.current.add(key);
        const d = new Date(); let rno;
        do { rno = `PGBX-R-${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${uid()}`; } while (receipts.current.has(rno));
        receipts.current.add(rno);
        if (conf) demoUsed(conf, rno);
        const order = { id: key, receipt: rno, lines, total, method: st.method, ts: Date.now(), status: fail ? 'flagged' : 'credited' };
        set(s => ({
          paying: false, orders: [...s.orders, order], navDir: 'fade', simCreditFail: false,
          ledger: fail ? s.ledger : credit(s, order),
          cart: s.checkoutFrom === 'cart' ? [] : s.cart,
          stack: [{ name: 'receipt', oid: key }], lock: null,
        }));
        if (fail) notify('purchase', 'Payment received, credit pending', `${rno} · ${fmt(total)}. PGBX operations is completing your order.`, true, { name: 'receipt', oid: key, from: 'inbox' });
        else notify('purchase', 'Purchase confirmed', `${linesText(lines)} · ${fmt(total)} · ${rno}`, true, { name: 'receipt', oid: key, from: 'inbox' });
      }, fail ? 5200 : 1800);
    },
    resolveOrder: id => {
      if (LIVE) return;                                  // production: PGBX operations does this in the admin panel
      const o = st.orders.find(x => x.id === id); if (!o || o.status !== 'flagged') return;
      set(s => ({ orders: s.orders.map(x => (x.id === id ? { ...x, status: 'credited' } : x)), ledger: credit(s, o) }));
      notify('purchase', 'Order completed', `${linesText(o.lines)} is now in your wallet · ${o.receipt}`, false, { name: 'receipt', oid: o.id, from: 'inbox' });
    },
    submitKycLive: async f => { const r = await Live.submitKyc(f); await sync(); return r; },
    submitKyc: f => { set(s => ({ kyc: { ...s.kyc, status: 'pending', expiry: f.expiry }, profile: { ...s.profile, name: f.name.trim(), cnic: f.cnic, dob: f.dob } })); notify('account', 'Identity check submitted', 'We are checking your CNIC and selfie.', true); },
    kycVerified: () => { set(s => ({ kyc: { ...s.kyc, status: 'verified', at: Date.now() } })); notify('account', 'Identity verified', 'You can now buy gold and silver.', true); },
    kycFinish: next => set(s => {
      const k = s.stack[s.stack.length - 1];
      if (next === 'pay' && k && k.name === 'kyc') return { navDir: 'fwd', stack: [...s.stack.slice(0, -1), { name: 'pay', orderKey: k.orderKey }] };
      return { navDir: 'back', stack: s.stack.slice(0, -1) };
    }),
    saveProfile: f => {
      if (LIVE) {
        if (st.sending) return;
        set({ sending: true });
        Live.saveProfile(f).then(r => { sync(); set(s => ({ sending: false, navDir: 'back', stack: s.stack.slice(0, -1) })); toast(r.reverify ? 'Saved. Verify your identity again before your next purchase.' : 'Changes saved'); }, e => { set({ sending: false }); liveFail(e); });
        return;
      }
      const idChanged = ['name', 'cnic', 'dob'].some(k => (f[k] || '') !== (st.profile[k] || ''));
      const reverify = idChanged && st.kyc.status === 'verified';
      const { phone, ...profile } = f;
      set(s => ({ phone, profile: { ...profile, name: f.name.trim() }, kyc: reverify ? { ...s.kyc, status: 'reverify' } : s.kyc, navDir: 'back', stack: s.stack.slice(0, -1) }));
      notify('account', reverify ? 'Identity details changed' : 'Profile updated', reverify ? 'Verify your identity again before your next purchase.' : 'Your contact details were saved.', true);
      toast(reverify ? 'Saved. Verify your identity again before your next purchase.' : 'Changes saved');
    },
    markAllRead: () => { readAt.current = Date.now(); set(s => ({ notifications: s.notifications.map(n => ({ ...n, read: true })) })); if (LIVE) Live.markRead().catch(liveFail); },
    addAlert: (metal, dir, target) => { if (st.guest) { A.login('Log in to get price alerts.', { tab: 'rates' }); return; } if (LIVE) { Live.addAlert(metal, dir, target).then(a => { set(s => ({ alerts: [a, ...s.alerts] })); toast(`We’ll notify you when ${metalName(metal).toLowerCase()} goes ${dir} ${fmt(target)}`); }, liveFail); return; } set(s => ({ alerts: [...s.alerts, { id: uid(), metal, dir, target, active: true }] })); toast(`We’ll notify you when ${metalName(metal).toLowerCase()} goes ${dir} ${fmt(target)}`); },
    removeAlert: id => {
      if (st.guest) return;
      const a = st.alerts.find(x => x.id === id); if (!a) return;
      set(s => ({ alerts: s.alerts.filter(x => x.id !== id) }));
      if (LIVE) { Live.removeAlert(id).then(() => toast('Alert deleted', { label: 'Undo', fn: () => A.addAlert(a.metal, a.dir, a.target) }), liveFail); return; }
      toast('Alert deleted', { label: 'Undo', fn: () => set(s => (s.alerts.some(x => x.id === id) ? {} : { alerts: [...s.alerts, a] })) });
    },
    // force: "Try again" skips the 2-minute cache
    loadHistory: async (metal, range, force = false) => {
      const key = metal + ':' + range; const h = st.history[key];
      if ((!force && h && h.points && Date.now() - h.at < 120e3) || histLoading.current[key]) return;
      histLoading.current[key] = true;
      set(s => ({ history: { ...s.history, [key]: { ...(s.history[key] || {}), error: false } } }));
      let got = null;
      for (const b of API_BASES) {
        try { const r = await fetchT(`${b}/api/history?metal=${metal}&range=${range}`, {}, 10000); if (!r.ok) continue; const d = await r.json(); if (d.ok && d.points && d.points.length > 1) { got = d; break; } } catch (e) { if (e.name === 'AbortError') break; }
      }
      histLoading.current[key] = false;
      set(s => ({ history: { ...s.history, [key]: got ? { points: got.points, source: got.source, usdPkr: got.usdPkr, marketClosed: !!got.marketClosed, lastAt: got.lastAt || null, at: Date.now() } : { error: true } } }));
    },
    redeem: (pid, units, dealerId) => {
      if (LIVE) {
        if (st.paying) return;
        set({ paying: true });
        Live.reserve(pid, units, dealerId).then(async r => { set(s => ({ redemptions: s.redemptions.some(x => x.id === r.id) ? s.redemptions : [r, ...s.redemptions] })); await sync(); loadDealers(); set(s => ({ paying: false, navDir: 'fwd', stack: [...s.stack, { name: 'code', rid: r.id }] })); },
          e => { set({ paying: false }); loadDealers(); liveFail(e); });
        return;
      }
      if (units < 1 || units > (holdings[pid] || 0) - (reserved[pid] || 0) || dealerFree(dealerId, pid) < units) { toast('That dealer no longer has enough stock. Choose another dealer.'); return; }
      const used = new Set(st.redemptions.map(r => r.code)); let code;
      do { code = String(Math.floor(100000 + Math.random() * 900000)); } while (used.has(code));
      const r = { id: 'RD-' + uid(), pid, units, dealerId, code, createdAt: Date.now(), expiresAt: Date.now() + RESERVE_MS, status: 'requested' };
      const d = DEALERS.find(x => x.id === dealerId);
      set(s => ({ redemptions: [...s.redemptions, r], navDir: 'fwd', stack: [...s.stack, { name: 'code', rid: r.id }] }));
      notify('redemption', 'Reserved for collection', `${units} × ${pname(P[pid])} at ${d.name}. Code ${code}, valid for ${Math.round(RESERVE_MS / 3600e3)} hours.`, true, { name: 'code', rid: r.id });
    },
    cancelRedemption: id => { if (LIVE) { Live.cancelRedemption(id).then(() => { sync(); loadDealers(); toast('Collection cancelled'); }, liveFail); return; } const r = st.redemptions.find(x => x.id === id); set(s => ({ redemptions: s.redemptions.map(x => (x.id === id ? { ...x, status: 'cancelled' } : x)) })); notify('redemption', 'Collection cancelled', `${r.units} × ${pname(P[r.pid])} is back in your wallet.`, true, { name: 'code', rid: id }); toast('Collection cancelled'); },
    markReady: id => { if (LIVE) return; const r = st.redemptions.find(x => x.id === id); set(s => ({ redemptions: s.redemptions.map(x => (x.id === id && x.status === 'requested' ? { ...x, status: 'ready' } : x)) })); notify('redemption', 'Ready for collection', `${pname(P[r.pid])} is ready at ${DEALERS.find(d => d.id === r.dealerId).name}. Bring your CNIC.`, false, { name: 'code', rid: id }); },
    handOver: id => {
      if (LIVE) return;                                    // production: the dealer does this in the dealer app
      const r = st.redemptions.find(x => x.id === id);
      if (!r || r.status !== 'ready') return;            // a code works once (Rule 5)
      const p = P[r.pid]; const d = DEALERS.find(x => x.id === r.dealerId);
      const serials = Array.from({ length: r.units }, () => `PGBX-${p.metal === 'gold' ? 'AU' : 'AG'}-${Math.floor(100000 + Math.random() * 900000)}`);
      set(s => ({
        redemptions: s.redemptions.map(x => (x.id === id ? { ...x, status: 'completed', completedAt: Date.now(), serials } : x)),
        ledger: [...s.ledger, { id: 'L-' + uid(), ts: Date.now(), pid: r.pid, delta: -r.units, reason: 'redemption', ref: r.id, dealer: d.name, serials }],
        dealerStock: { ...s.dealerStock, [d.id]: { ...s.dealerStock[d.id], [r.pid]: Math.max(0, s.dealerStock[d.id][r.pid] - r.units) } },
      }));
      notify('redemption', 'Collected', `${r.units} × ${pname(p)} collected at ${d.name}. Serial ${serials.join(', ')}.`, false, { name: 'code', rid: id });
    },
  };

  // A guest (including someone who chose "Browse as guest" on the lock screen) sees none of the account's data.
  aRef.current = A; setAct(A);
  const S = { ...st, ...(st.guest ? GUEST_VIEW : {}), now, stale, holdings: st.guest ? {} : holdings, reserved, dealerFree, walletValue, statusOf, spentToday, unread: st.guest ? 0 : unread };
  const framed = !Live.NATIVE && !matchMedia('(max-width:500px), (hover:none) and (pointer:coarse) and (max-height:600px)').matches;   // same rule as the CSS
  const enterApp = () => {
    lastActive.current = Date.now();
    set(s => { const go = s.loginIntent && s.loginIntent.go;
      return { guest: false, lockNote: '', loginNote: '', loginIntent: null, navDir: 'fade', pinFails: 0, pinLockUntil: 0, loggedIn: true,
        ...(go && go.tab ? { tab: go.tab, stack: [] } : {}),
        ...(go && go.push ? { tab: 'services', stack: [go.push] } : {}),
        ...(go && go.push && go.push.name === 'appraisal-book' ? { apprDraft: s.apprDraft || apprDefaults(s) } : {}),
        ...(go && go.push && go.push.name === 'gift-new' ? { giftDraft: s.giftDraft || giftDefaults(s) } : {}),
        ...(go && go.pid && P[go.pid] ? { buyMetal: P[go.pid].metal, qty: 1, stack: [{ name: 'product', pid: go.pid }], lock: lockFor(s, [go.pid]) } : {}) }; });
    const go = st.loginIntent && st.loginIntent.go;
    if (go && go.pid && P[go.pid]) serverLock([go.pid]);
    setPhase('app');
  };
  // After the code is verified: a phone without a chosen PIN (first login, or "Forgot PIN") creates one first.
  // Production: the PIN belongs to the server session, so every login chooses one.
  const afterLogin = () => { if (LIVE || !st.pinSet || st.pinReset) setPhase('createpin'); else enterApp(); };
  // Production lock screen: the server checks the PIN. Answers true when unlocked.
  const liveCheck = async p => {
    try {
      const r = await Live.unlock(p);
      if (r.noPin) {
        // A session from before PINs were checked by the server: the PIN saved on this phone moves to the server once
        if (st.pin && pinOk(p, st.pin)) { try { await Live.setPin(p); set({ pin: null }); return true; } catch (e) { setPhase('createpin'); return false; } }
        if (!st.pin) { setPhase('createpin'); return false; }
        pinFail(); return false;
      }
      set({ pinFails: 0, pinLockUntil: 0 }); return true;
    } catch (e) {
      if (e.code === 'WRONG_PIN') { set({ pinFails: e.fails || 1, pinLockUntil: e.waitSeconds ? Date.now() + e.waitSeconds * 1000 : 0, lockNote: '' }); return false; }
      if (e.code === 'PIN_WAIT') { set({ pinLockUntil: Date.now() + (e.retryIn || 30) * 1000 }); return false; }
      if (Live.signedOut(e)) { sessionEnded(endedNote(e)); if (e.code === 'PIN_LOCKED_OUT') set({ pinReset: true }); return false; }
      set({ lockNote: e.message }); return false;
    }
  };
  const liveBio = async () => {
    try { if (await Live.bioUnlock()) return true; set({ biometric: false, lockNote: 'Enter your PIN. Switch ' + bioName() + ' on again in Account.' }); return false; }
    catch (e) {
      if (Live.signedOut(e)) sessionEnded(endedNote(e));
      else if (e.code === 'WRONG_PIN') { set({ biometric: false, lockNote: 'Enter your PIN. Switch ' + bioName() + ' on again in Account.' }); Live.disableBio().catch(() => { }); }
      else set({ lockNote: e.message });
      return false;
    }
  };
  // The PIN chosen after login. Production saves it on the server; a refusal is shown on the PIN screen.
  const pinChosen = async p => {
    const reset = st.pinReset;
    if (LIVE) {
      try { await Live.setPin(p); } catch (e) { if (Live.signedOut(e)) { sessionEnded(endedNote(e)); return e.message; } return e.message; }
    }
    set({ pin: LIVE ? null : pinStore(p), pinSet: true, pinReset: false });
    setTimeout(() => {
      enterApp(); toast(reset ? 'New PIN saved. Use it to unlock PGBX on this phone.' : 'PIN created. Use it to unlock PGBX on this phone.');
      const b = LIVE && window.PGBXNative && window.PGBXNative.biometric;
      if (b && b.ready) set({ dialog: { title: `Unlock with ${bioName()}?`, body: `Use ${bioName()} instead of your PIN to unlock PGBX on this phone. You can change this in Account.`, confirm: `Use ${bioName()}`, cancel: 'Not now', onConfirm: () => aRef.current.setBio(true) } });
    }, 500);
    return true;
  };
  const browse = () => { set({ guest: true, tab: 'rates', stack: [], lockNote: '', loginIntent: null, navDir: 'fade' }); setPhase('app'); };
  const pinFail = () => {
    const f = st.pinFails + 1;
    if (f >= PIN_MAX_FAILS) {
      // The PIN is forgotten on this phone (so a reload can't offer it again) and the server session is ended.
      if (LIVE) Live.logout();
      set({ ...ACCOUNT_BLANK, pin: null, pinSet: false, pinFails: 0, pinLockUntil: 0, stack: [], loggedIn: false, guest: false, pinReset: true, loginNote: `${PIN_MAX_FAILS} wrong PINs. For your security, log in again, then choose a new PIN.` });
      notify('security', 'Session ended after wrong PINs', `${PIN_MAX_FAILS} wrong PIN attempts on this device. If this wasn’t you, contact PGBX.`);
      setPhase('login'); return;
    }
    set({ pinFails: f, pinLockUntil: f === PIN_COOLDOWN_AT ? Date.now() + 30000 : st.pinLockUntil });
    if (f === PIN_COOLDOWN_AT) notify('security', 'PIN entry paused', `${PIN_COOLDOWN_AT} wrong PIN attempts. Try again in 30 seconds.`);
  };

  let content;
  if (top) {
    const n = top.name;
    if (n === 'product') content = html`<${ProductScreen} S=${S} A=${A} pid=${top.pid}/>`;
    else if (n === 'cart') content = html`<${CartScreen} S=${S} A=${A}/>`;
    else if (n === 'pay') content = html`<${PayScreen} S=${S} A=${A}/>`;
    else if (n === 'processing') content = html`<${Processing} fail=${top.fail} kind=${top.kind}/>`;
    else if (n === 'receipt') content = html`<${Receipt} S=${S} A=${A} oid=${top.oid} showBack=${top.from === 'inbox'}/>`;
    else if (n === 'code') content = html`<${CodeScreen} S=${S} A=${A} rid=${top.rid}/>`;
    else if (n === 'collect') content = html`<${RedeemScreen} S=${S} A=${A} pushed=${true}/>`;
    else if (n === 'worth') content = html`<${WorthScreen} S=${S} A=${A}/>`;
    else if (n === 'micro') content = html`<${MicroScreen} S=${S} A=${A}/>`;
    else if (n === 'micro-sell') content = html`<${MicroSell} S=${S} A=${A}/>`;
    else if (n === 'micro-txn') content = html`<${MicroTxn} S=${S} A=${A} ref_=${top.ref}/>`;
    else if (n === 'chat') content = html`<${ChatScreen} S=${S} A=${A} id=${top.id} key=${top.id}/>`;
    else if (n === 'chats') content = html`<${ChatsScreen} S=${S} A=${A}/>`;
    else if (n === 'sell-bars') content = html`<${SellBarsScreen} S=${S} A=${A}/>`;
    else if (n === 'appraisal-book') content = html`<${AppraisalBook} S=${S} A=${A}/>`;
    else if (n === 'appraisal') content = html`<${AppraisalDetail} S=${S} A=${A} id=${top.id}/>`;
    else if (n === 'gift-new') content = html`<${GiftNew} S=${S} A=${A}/>`;
    else if (n === 'gift') content = html`<${GiftDetail} S=${S} A=${A} id=${top.id}/>`;
    else if (n === 'info') content = html`<${InfoScreen} S=${S} A=${A} kind=${top.kind}/>`;
    else if (n === 'changepin') content = html`<${ChangePin} S=${S} A=${A}/>`;
    else if (n === 'history') content = html`<${HistoryScreen} S=${S} A=${A} metal=${top.metal}/>`;
    else if (n === 'kyc') content = html`<${KycScreen} S=${S} A=${A} next=${top.next}/>`;
    else if (n === 'profile') content = html`<${ProfileScreen} S=${S} A=${A}/>`;
    else if (n === 'inbox') content = html`<${InboxScreen} S=${S} A=${A}/>`;
    else if (n === 'notifsettings') content = html`<${NotifSettings} S=${S} A=${A}/>`;
    else if (n === 'statement') content = html`<${StatementScreen} S=${S} A=${A}/>`;
    else if (n === 'closeaccount') content = html`<${CloseAccount} S=${S} A=${A}/>`;
  } else {
    const M = { rates: RatesHome, buy: BuyList, services: ServicesScreen, wallet: WalletScreen, account: AccountScreen }[st.tab] || RatesHome;
    content = html`<${M} S=${S} A=${A}/>`;
  }
  const routeKey = st.tab + '/' + (top ? top.name + (top.pid || top.rid || top.kind || top.oid || top.orderKey || '') : '') + '/' + st.stack.length;
  const darkTop = phase !== 'app' || (!top && st.tab === 'rates') || (top && top.name === 'changepin');
  useEffect(() => {
    if (st.stack.length) return;
    const frame = requestAnimationFrame(() => {
      const scroll = document.querySelector('.view .scroll');
      if (scroll) scroll.scrollTop = tabScroll.current[st.tab] || 0;
    });
    return () => cancelAnimationFrame(frame);
  }, [st.tab, st.stack.length]);
  // Tell the browser which colour sits behind the system status bar (Safari on iOS 26 fades the page into it),
  // so the top of the screen stays crisp: dark green on green screens, cream on cream screens.
  useEffect(() => {
    const c = darkTop ? '#0B4A2C' : matchMedia('(prefers-color-scheme: dark)').matches ? '#111B15' : '#F7F4EC';   // cream, or the dark theme's background
    document.documentElement.style.backgroundColor = c;
    const m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', c);
  }, [darkTop]);
  // Checkout and verification are focused tasks: the tab bar steps aside for their sticky actions.
  const hideTabs = top && ['product', 'cart', 'pay', 'processing', 'receipt', 'kyc', 'changepin', 'worth', 'appraisal-book', 'gift-new', 'micro', 'micro-sell', 'micro-txn', 'chat', 'sell-bars'].includes(top.name);
  const enterCls = st.navDir === 'fwd' ? 'enter-fwd' : st.navDir === 'back' ? 'enter-back' : 'enter';

  // System back (Android back button, iOS edge swipe, browser back) walks back through the app's screens.
  // Each pushed screen gets a history entry; going back in the app removes it again.
  stRef.current = st;
  useEffect(() => {
    const want = phase === 'app' ? st.stack.length : 0, d = want - histDepth.current;
    if (d > 0) { for (let i = 0; i < d; i++) history.pushState({ pgbx: histDepth.current + i + 1 }, ''); }
    // Browsers report a multi-step history.go(d) as one popstate at the target entry; the target depth (not a count)
    // is remembered so this stays correct even if a browser reported each intermediate step.
    else if (d < 0) { ignorePop.current = want; history.go(d); }
    histDepth.current = want;
  }, [st.stack.length, phase]);
  useEffect(() => {
    // A reload keeps the browser's history entries and their old depths: the page the app starts on is depth 0.
    try { history.replaceState({ pgbx: 0 }, ''); } catch (e) { }
    const onPop = e => {
      if (ignorePop.current !== null) {
        const at = e.state && typeof e.state.pgbx === 'number' ? e.state.pgbx : 0;
        if (at > ignorePop.current) return;                                  // an intermediate step of our own jump
        const ours = at === ignorePop.current; ignorePop.current = null;
        if (ours) return;                                                    // arrived where the app sent it
      }
      histDepth.current = Math.max(0, histDepth.current - 1);
      const s = stRef.current, top = s.stack[s.stack.length - 1];
      const stay = () => { history.pushState({ pgbx: histDepth.current + 1 }, ''); histDepth.current++; };
      if (s.dialog) { stay(); set({ dialog: null }); return; }              // back closes an open dialog first
      if (!top) return;
      if (top.name === 'processing') { stay(); return; }                     // never leave a payment half way
      const pop = () => set(x => ({ stack: x.stack.slice(0, -1), navDir: 'back' }));
      if (guardRef.current) { stay(); guardRef.current(pop); return; }       // unsaved work: ask first
      pop();
    };
    addEventListener('popstate', onPop); return () => removeEventListener('popstate', onPop);
  }, []);
  // Android's back button on a first-level screen (mobile/bridge.js asks before sending the app to the background):
  // it closes an open dialog, then returns to Rates, the first tab. Answers true when it did something.
  useEffect(() => {
    window.PGBXBackRoot = () => {
      const s = stRef.current;
      if (phaseRef.current !== 'app' || s.stack.length) return false;
      if (s.dialog) { if (!s.dialog.required) set({ dialog: null }); return true; }
      if (s.tab !== 'rates') { aRef.current.tab('rates'); return true; }
      return false;
    };
    return () => { delete window.PGBXBackRoot; };
  }, []);

  // Activity (for auto-lock) is noted with passive listeners: a non-passive touchmove or wheel listener on the app's
  // root would make every scroll wait for JavaScript before it can move.
  const deviceRef = useRef(null);
  // Pull to refresh on Rates and Wallet: pulled down at the top of the list, an indicator follows the finger with
  // resistance (the list stays put); past the line the phone ticks, and on release the rates and the account are fetched
  // again. Passive listeners: scrolling never waits for this code. The indicator is moved directly, not redrawn.
  const ptrRef = useRef(null);
  syncNow.current = sync;
  useEffect(() => {
    const dev = deviceRef.current; if (!dev) return;
    const MAX = 100, ARM = 64;
    let y0 = null, dist = 0, armed = false, busy = false, scroller = null;
    const show = (d, cls) => { const el = ptrRef.current; if (!el) return;
      el.className = 'ptr' + (cls ? ' ' + cls : ''); el.style.transform = `translateY(${d}px)`; el.style.opacity = String(cls === 'busy' ? 1 : Math.min(1, d / ARM));
      el.firstChild.style.transform = cls === 'busy' ? '' : `rotate(${Math.round(d * 3.6)}deg)`; };
    const can = () => { const s = stRef.current;
      return phaseRef.current === 'app' && !s.stack.length && !s.dialog && (s.tab === 'rates' || (s.tab === 'wallet' && !s.guest)); };
    const start = e => {
      if (busy || e.touches.length !== 1 || !can()) return;
      scroller = dev.querySelector('.view .scroll');
      if (!scroller || scroller.scrollTop > 0 || !scroller.contains(e.target)) return;
      y0 = e.touches[0].clientY; dist = 0; armed = false;
    };
    const move = e => {
      if (y0 === null) return;
      const dy = e.touches[0].clientY - y0;
      if (dy <= 0 || scroller.scrollTop > 0) { if (dist) show(0); dist = 0; armed = false; if (scroller.scrollTop > 0) y0 = null; return; }
      dist = MAX * (1 - Math.exp(-dy / (MAX * 1.6)));
      if (!armed && dist >= ARM) { armed = true; buzz(); } else if (armed && dist < ARM) armed = false;
      show(dist, armed ? 'armed' : 'pull');
    };
    const end = async () => {
      if (y0 === null) return; y0 = null;
      if (!armed) { if (dist) show(0, 'back'); dist = 0; return; }
      busy = true; armed = false; dist = 0; show(ARM * 0.75, 'busy');
      const quiet = p => Promise.resolve(p).catch(() => {});
      await Promise.all([quiet(pollNow.current && pollNow.current()), quiet(syncNow.current && syncNow.current()), new Promise(r => setTimeout(r, 600))]);
      busy = false; show(0, 'back');
    };
    const o = { passive: true };
    const evs = [['touchstart', start], ['touchmove', move], ['touchend', end], ['touchcancel', end]];
    evs.forEach(([n, f]) => dev.addEventListener(n, f, o));
    return () => evs.forEach(([n, f]) => dev.removeEventListener(n, f, o));
  }, []);
  useEffect(() => {
    const el = deviceRef.current; if (!el) return;
    const active = () => { lastActive.current = Date.now(); };
    const opts = { passive: true, capture: true };
    // (a touchstart listener also makes iOS show :active pressed states the moment a finger lands)
    const evs = ['pointerdown', 'touchstart', 'keydown', 'wheel', 'touchmove', 'scroll', 'input'];
    evs.forEach(e => el.addEventListener(e, active, opts));
    return () => evs.forEach(e => el.removeEventListener(e, active, opts));
  }, []);
  return html`<div class="device" ref=${deviceRef}>
    <div class="device-inner">
      <${StatusBar} light=${darkTop} />
      ${phase === 'splash' && html`<${Splash} rates=${st.rates} quick=${returning} onDone=${() => {  setPhase(returning ? 'pin' : 'login'); }} />`}
      ${phase === 'login' && html`<${Login} S=${S} note=${st.loginNote} intent=${st.loginIntent && st.loginIntent.note} hasPin=${st.pinSet && !st.pinReset} reauth=${st.pinReset || !!st.loginNote || !!SAVED} onRetry=${checkAuth} onDone=${email => {
        // Another customer on this phone: nothing of the previous one's carries over (data, cart, PIN, biometrics)
        const other = email !== st.loginEmail;
        // (what this person just started as a guest, such as an appraisal from the calculator, comes along)
        const mine = st.loginIntent && st.loginIntent.go && st.loginIntent.go.push ? { apprDraft: st.apprDraft, giftDraft: st.giftDraft, worth: st.worth } : { worth: [] };
        if (other) set({ ...ACCOUNT_BLANK, ...(LIVE ? {} : { pin: null, pinSet: false, phone: '' }), cart: [], ...mine, biometric: !LIVE && st.biometric, pinFails: 0, pinLockUntil: 0 });
        set({ loginEmail: email });
        if (other && !LIVE) setPhase('createpin'); else afterLogin();
        if (LIVE) { knownNotes.current = null; sync(); return; }
        notify('security', 'New login on this device', `Logged in with ${email}. If this wasn’t you, contact PGBX.`, true);
      }} onBrowse=${browse} onPin=${() => setPhase('pin')} />`}
      ${phase === 'pin' && html`<${LockScreen} pin=${st.pin} fails=${st.pinFails} lockUntil=${st.pinLockUntil} now=${now} biometric=${st.biometric} note=${st.lockNote}
          liveCheck=${liveCheck} liveBio=${liveBio}
          onUnlock=${enterApp} onFail=${pinFail} onBrowse=${browse} onForgot=${A.forgotPin} onLogin=${() => { if (LIVE) A.logout(); else { set({ lockNote: '', loginNote: '', loginIntent: null }); setPhase('login'); } }} />`}
      ${phase === 'createpin' && html`<${CreatePin} reset=${st.pinReset} onDone=${pinChosen} />`}
      ${phase === 'app' && html`<div class=${'app' + (framed ? ' framed' : '') + (hideTabs ? ' no-tabs' : '')}>
        <div class="view"><div class=${enterCls} key=${routeKey} style="position:absolute;inset:0">${content}</div></div>
        ${!hideTabs && html`<nav class="tabbar" aria-label="Main"><div class="tabs">
          <span class="tab-ind" style=${{ transform: `translateX(${Math.max(0, tabIndex(st.tab)) * 100}%)` }} aria-hidden="true"><i></i></span>
          ${TABS.map(([k, l]) => html`<button class=${'tab' + (st.tab === k ? ' on' : '')} onClick=${() => A.tab(k)} aria-current=${st.tab === k ? 'page' : null}>
            <span class="tab-icon"><${Icon} n=${k}/>${st.guest && !OPEN_TABS.includes(k) ? html`<span class="lk" aria-label="Log in required"><${Icon} n="lock" c="xs"/></span>` : ''}</span><span class="tab-label">${l}</span></button>`)}
        </div></nav>`}
        <div class="ptr" ref=${ptrRef} aria-hidden="true"><span><${Icon} n="refresh" c="sm"/></span></div>
        ${st.offline && html`<div class="offline" role="status"><${Icon} n="wifiOff" c="sm"/> Offline. Prices update when you reconnect.</div>`}
        ${st.banner && html`<${PushBanner} n=${st.banner} onOpen=${() => (st.banner.link ? A.openLink(st.banner.link) : set(s => ({ banner: null, stack: [...s.stack, { name: 'inbox' }], navDir: 'fwd' })))} />`}
        ${st.toast && html`<div class="toast" key=${st.toast.id} role="status"><${Icon} n="check" c="sm"/><span class="grow">${st.toast.msg}</span>
          ${st.toast.action && html`<button class="toast-act" onClick=${() => { st.toast.action.fn(); set({ toast: null }); }}>${st.toast.action.label}</button>`}</div>`}
        <${DialogHost} d=${st.dialog} onClose=${A.closeDialog} />
      </div>`}
    </div>
  </div>`;
}

// Confirmation sheet. Focus moves to the safe choice; Escape or tapping outside cancels.
// A dialog slides back down when it closes instead of vanishing: the one that just closed stays on screen for the
// length of the exit (inert, so nothing in it can be pressed), then goes. A new dialog replaces it at once.
const DIALOG_EXIT_MS = 200;
function DialogHost({ d, onClose }) {
  const last = useRef(null), key = useRef(0), [, redraw] = useState(0);
  if (d && d !== last.current) { last.current = d; key.current++; }
  const leaving = !d && !!last.current;
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => { last.current = null; redraw(x => x + 1); }, DIALOG_EXIT_MS);
    return () => clearTimeout(t);
  }, [leaving]);
  return last.current ? html`<${Dialog} key=${key.current} d=${last.current} onClose=${onClose} leaving=${leaving} />` : null;
}
function Dialog({ d, onClose, leaving }) {
  const ref = useRef(null);
  useEffect(() => {
    const prev = document.activeElement;
    const b = ref.current && ref.current.querySelector('[data-cancel]'); if (b) b.focus({ preventScroll: true });
    const esc = e => { if (e.key === 'Escape' && !d.required && !(ref.current && ref.current.closest('.leaving'))) onClose(); };     // a required question can't be dismissed
    addEventListener('keydown', esc);
    return () => { removeEventListener('keydown', esc); try { prev && prev.focus && prev.focus({ preventScroll: true }); } catch (e) { } };
  }, []);
  const ok = () => { onClose(); d.onConfirm && d.onConfirm(); };
  return html`<div class=${'scrim' + (leaving ? ' leaving' : '')} inert=${leaving || undefined} onClick=${e => { if (e.target === e.currentTarget && !d.required && !leaving) onClose(); }}>
    <div class="dialog" ref=${ref} role="alertdialog" aria-modal="true" aria-labelledby="dlg-t" aria-describedby="dlg-b">
      <h2 id="dlg-t">${d.title}</h2>${d.body && html`<p id="dlg-b">${d.body}</p>`}
      <div class="stack-btns">
        <button class=${'btn ' + (d.danger ? 'btn-danger-solid' : 'btn-primary')} onClick=${ok}>${d.confirm || 'Confirm'}</button>
        <button class="btn btn-secondary" data-cancel onClick=${() => { onClose(); d.onCancel && d.onCancel(); }}>${d.cancel || 'Cancel'}</button>
      </div>
    </div>
  </div>`;
}

function StatusBar({ light }) {
  const [t, setT] = useState(() => new Date());
  useEffect(() => { const i = setInterval(() => setT(new Date()), 15000); return () => clearInterval(i); }, []);
  return html`<div class=${'statusbar ' + (light ? 'light' : 'dark')} aria-hidden="true">
    <span>${t.getHours()}:${String(t.getMinutes()).padStart(2, '0')}</span><span class="notch"></span>
    <span class="sb-icons">
      <svg width="18" height="12" viewBox="0 0 18 12" fill="currentColor"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5.5" width="3" height="6.5" rx="1"/><rect x="10" y="3" width="3" height="9" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/></svg>
      <svg width="16" height="12" viewBox="0 0 16 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M1.5 4.5a9.5 9.5 0 0 1 13 0M4 7.3a6 6 0 0 1 8 0"/><circle cx="8" cy="10.2" r="1.1" fill="currentColor" stroke="none"/></svg>
      <svg width="26" height="12" viewBox="0 0 26 12" fill="none"><rect x=".5" y=".5" width="22" height="11" rx="3.2" stroke="currentColor" opacity=".45"/><rect x="2.5" y="2.5" width="16" height="7" rx="1.6" fill="currentColor"/><rect x="24" y="4" width="1.6" height="4" rx=".8" fill="currentColor" opacity=".5"/></svg>
    </span>
  </div>`;
}

export { App };
