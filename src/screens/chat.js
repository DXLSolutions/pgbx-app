// Rate chat: the final rate for each purchase or sale is confirmed by PGBX support.
import * as Live from '../../live.js';
import { html, useEffect, useRef, useState } from '../../vendor/htm-preact-standalone-3.1.1.module.js';
import { RATE_CHAT, payLabel } from '../config.js';
import { P, PRODUCTS, metalName, pname } from '../data/catalog.js';
import { rateOf } from '../data/rates.js';
import { LIVE } from '../env.js';
import { F, fmt, ibanValid, rel } from '../lib/format.js';
import { ActionBar, Demo, Empty, Radio, Thumb, TopBar } from '../ui/components.js';
import { Icon } from '../ui/icons.js';
import { ACT } from '../ui/render.js';
/* ============================================================
   Rate chat: app prices are indicative. The final rate for each purchase or sale is confirmed by PGBX support in a
   private chat about that request; the order is placed at that rate, once, before it expires.
   ============================================================ */
const RATE_TEXT = 'The prices shown on this app are for informational purposes only. Final buying and selling rates will be confirmed by our support team through live chat. Please open the chat to get the final rate before proceeding.';
const CHAT_KIND = { buy_bars: 'Buy bars', sell_bars: 'Sell bars back', buy_micro: 'Buy $1 gold', sell_micro: 'Sell $1 gold', gift: 'Gift order' };
const CHAT_STATUS = { open: ['warning', 'Waiting for rate'], confirmed: ['success', 'Rate confirmed'], completed: ['neutral', 'Done'], closed: ['neutral', 'Closed'] };
// The same request always has the same details, so a second tap opens the chat already asking about it
function normDetails(kind, d) {
  d = d || {};
  if (kind === 'buy_bars' || kind === 'sell_bars') return { lines: (d.lines || []).map(l => ({ product_id: String(l.product_id), units: Math.floor(Number(l.units)) })).sort((a, b) => (a.product_id < b.product_id ? -1 : a.product_id > b.product_id ? 1 : 0)) };
  if (kind === 'buy_micro') return { units: Math.floor(Number(d.units)) };
  if (kind === 'sell_micro') return { grams: Math.round(Number(d.grams) * 1e6) / 1e6 };
  return { item: d.item, shape: d.shape, design: d.design, engraving: String(d.engraving || '').trim(), packaging: d.packaging };
}
function chatSummary(kind, d, svc) {
  const lines = () => d.lines.map(l => `${l.units} × ${P[l.product_id] ? pname(P[l.product_id]) : l.product_id}`).join(', ');
  if (kind === 'buy_bars') return 'Buy ' + lines();
  if (kind === 'sell_bars') return 'Sell back ' + lines();
  if (kind === 'buy_micro') return `Buy $${d.units} of gold ($1 gold)`;
  if (kind === 'sell_micro') return `Sell ${d.grams.toFixed(4)} g of $1 gold`;
  const it = svc && svc.gift.items.find(i => i.id === d.item);
  return `Gift: ${it ? `${it.label} ${metalName(it.metal).toLowerCase()}` : d.item} ${d.shape}`;
}
// The notice on every buying and selling screen. action: { label, fn } opens the chat for what's on the screen.
function RateNotice({ S, A, action, confirmed }) {
  if (!RATE_CHAT) return null;
  if (confirmed) return html`<div class="rate-note ok" role="note"><span class="ri"><${Icon} n="check" c="sm"/></span>
    <div class="grow"><b>Final rate confirmed by PGBX support</b><span>App prices are indicative; this uses the rate agreed in your chat ${confirmed}.</span></div></div>`;
  const open = (S.chats || []).filter(c => c.status === 'open' || c.status === 'confirmed').length;
  return html`<div class="rate-note" role="note"><span class="ri"><${Icon} n="chat" c="sm"/></span>
    <div class="grow"><b>Prices are indicative</b><span>${RATE_TEXT}</span>
      <div class="rate-note-btns">
        ${action && html`<button class="btn btn-primary btn-sm" onClick=${action.fn} disabled=${action.disabled}><${Icon} n="chat" c="sm"/> ${action.label || 'Get final rate via chat'}</button>`}
        ${!S.guest && open > 0 && html`<button class="btn btn-secondary btn-sm" onClick=${() => A.push({ name: 'chats' })}>Your rate chats (${open})</button>`}
      </div></div></div>`;
}
// Photos are made smaller before sending (long side 1600 px, JPEG; iPhone HEIC photos are converted); PDFs go as they are.
// The server accepts up to FILE_MAX_BYTES of JPEG, PNG, WebP or PDF.
const FILE_PICK_MAX = 12e6, FILE_SHRINK_OVER = 600e3, FILE_MAX_BYTES = 2621440, PHOTO_SIDE = 1600, PHOTO_QUALITY = 0.85;
const FILE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const toB64 = blob => new Promise((ok, bad) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = bad; r.readAsDataURL(blob); });
async function fileForUpload(file) {
  if (file.size > FILE_PICK_MAX) throw new Error('That file is too large.');
  if (/^image\//.test(file.type) && (file.size > FILE_SHRINK_OVER || !FILE_TYPES.includes(file.type))) {
    const img = await createImageBitmap(file).catch(() => null);
    if (img) {
      const k = Math.min(1, PHOTO_SIDE / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      img.close();                                          // the full-size decoded photo can be tens of MB
      const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', PHOTO_QUALITY));
      c.width = c.height = 0;
      if (!blob || blob.size > FILE_MAX_BYTES) throw new Error('That photo is too large. Try a smaller one.');
      return { name: file.name.replace(/\.\w+$/, '') + '.jpg', mime: 'image/jpeg', data: await toB64(blob), blob };
    }
  }
  if (!FILE_TYPES.includes(file.type)) throw new Error('Send a photo (JPEG, PNG or WebP) or a PDF.');
  if (file.size > FILE_MAX_BYTES) throw new Error('Files can be up to 2.5 MB.');
  return { name: file.name, mime: file.type, data: await toB64(file), blob: file };
}
// Chat files: fetched when they scroll into view, kept for the session (an attachment never changes), at most 40 at once
const FILE_URLS = new Map();                 // attachment id -> object URL, oldest first
const FILE_KEEP = 40;
function keepFile(id, blob) {
  if (FILE_URLS.has(id)) { const u = FILE_URLS.get(id); FILE_URLS.delete(id); FILE_URLS.set(id, u); return u; }
  const url = URL.createObjectURL(blob); FILE_URLS.set(id, url);
  while (FILE_URLS.size > FILE_KEEP) { const [k, u] = FILE_URLS.entries().next().value; FILE_URLS.delete(k); URL.revokeObjectURL(u); }
  return url;
}
function b64Blob(data, mime) {               // a plain loop: several times faster than Uint8Array.from with a callback
  const bin = atob(data), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return new Blob([out], { type: mime });
}
function ChatFile({ chatId, a, onLoad }) {
  const [url, setUrl] = useState(a.url || (FILE_URLS.has(a.id) ? keepFile(a.id) : null));
  const [err, setErr] = useState(false);
  const [big, setBig] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (url || !LIVE) return;
    let live = true, io = null;
    const get = () => Live.chatFile(chatId, a.id).then(d => { if (live) setUrl(keepFile(a.id, b64Blob(d.data, d.mime))); }, () => live && setErr(true));
    if (typeof IntersectionObserver === 'function' && box.current) {
      io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); io = null; get(); } }, { rootMargin: '400px 0px' });
      io.observe(box.current);
    } else get();
    return () => { live = false; io && io.disconnect(); };
  }, [a.id]);
  if (err || (!url && !LIVE)) return html`<span class="small muted">${a.name} (no longer available)</span>`;
  if (!url) return html`<span class="chat-file-wait small muted" ref=${box}>Loading ${a.name}…</span>`;
  // The phone apps can't open a file in a new window: photos open full screen here, PDFs go to the share sheet
  const N = typeof window !== 'undefined' && window.PGBXNative;
  if (a.mime.startsWith('image/')) {
    const img = html`<img class="chat-img" src=${url} alt=${a.name} onLoad=${onLoad} />`;
    return N ? html`<button type="button" class="chat-img-btn" aria-label=${'View ' + a.name} onClick=${() => setBig(true)}>${img}</button>
      ${big && html`<${PhotoView} url=${url} name=${a.name} onClose=${() => setBig(false)} />`}`
      : html`<a href=${url} target="_blank" rel="noopener">${img}</a>`;
  }
  if (N && N.shareFile) return html`<button type="button" class="chat-pdf" onClick=${() => fetch(url).then(r => r.blob()).then(toB64).then(d => N.shareFile(a.name, d)).catch(() => { })}><${Icon} n="doc" c="sm"/> ${a.name}</button>`;
  return html`<a class="chat-pdf" href=${url} download=${a.name}><${Icon} n="doc" c="sm"/> ${a.name}</a>`;
}
function PhotoView({ url, name, onClose }) {
  const btn = useRef(null);
  useEffect(() => {
    btn.current && btn.current.focus();
    const k = e => { if (e.key === 'Escape') onClose(); };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  }, []);
  return html`<div class="photo-view" role="dialog" aria-modal="true" aria-label=${name} onClick=${onClose}>
    <img src=${url} alt=${name} />
    <button type="button" class="btn btn-secondary btn-sm" ref=${btn} onClick=${onClose}>Close</button></div>`;
}
// What a chat's tag says: a confirmed rate that has run out is "Rate expired", not "Rate confirmed"
const rateEnds = c => (c.confirmation && c.confirmation.status === 'valid' ? c.confirmation.expiresAt : c.rateExpiresAt || null);
const chatState = (c, expiresAt, now) => (c.status === 'confirmed' && expiresAt && expiresAt <= now ? ['neutral', 'Rate expired'] : CHAT_STATUS[c.status] || ['', c.status]);
const CHAT_POLL_MS = 3000, CHAT_POLL_DONE_MS = 15000;     // while a rate is being agreed; after the order (support may still write)
// Production: the chat's messages come from the server while it's on screen (one request at a time; an older answer
// never replaces a newer one). Demo: kept in S.chats.
function useChatThread(S, A, id) {
  const local = (S.chats || []).find(c => c.id === id);
  const [t, setT] = useState(null);
  const [err, setErr] = useState(null);
  const lastId = useRef(0), get = useRef(() => Promise.resolve());
  const tRef = useRef(null); tRef.current = t;
  useEffect(() => {
    if (!LIVE) return;
    let live = true, busy = false, seq = 0, applied = 0, timer = null;
    const merge = (d, n) => setT(prev => {
      if (n < applied) return prev;                       // an older answer that arrived late
      applied = n;
      const have = prev ? prev.messages : [];
      const fresh = d.messages.filter(m => !have.some(x => x.id === m.id));
      const same = prev && !fresh.length && prev.chat.status === d.chat.status && JSON.stringify(prev.confirmation) === JSON.stringify(d.confirmation);
      if (same) return prev;                              // nothing changed: no redraw
      const messages = fresh.length ? [...have, ...fresh].sort((a, b) => a.id - b.id) : have;
      if (messages.length) lastId.current = messages[messages.length - 1].id;
      return { chat: d.chat, messages, confirmation: d.confirmation };
    });
    const pull = () => {
      if (busy) return Promise.resolve();
      busy = true; const n = ++seq;
      return Live.chatThread(id, lastId.current).then(d => { if (live) { merge(d, n); setErr(null); } }, e => { if (live) { if (Live.signedOut(e)) ACT.liveFail(e); else setErr(e); } })
        .finally(() => { busy = false; });
    };
    get.current = pull;
    // the next check is planned after each answer: often while the rate is being agreed, rarely once it's done, never once closed
    const next = () => { timer = setTimeout(() => {
      const st = tRef.current && tRef.current.chat && tRef.current.chat.status;
      if (st === 'closed') return;
      (document.visibilityState === 'visible' ? pull() : Promise.resolve()).then(() => live && next());
    }, tRef.current && tRef.current.chat && tRef.current.chat.status === 'completed' ? CHAT_POLL_DONE_MS : CHAT_POLL_MS); };
    pull().then(() => live && next());
    const vis = () => document.visibilityState === 'visible' && pull();
    document.addEventListener('visibilitychange', vis);
    return () => { live = false; clearTimeout(timer); document.removeEventListener('visibilitychange', vis); };
  }, [id]);
  useEffect(() => { if (local && local.unread) A.set(s => ({ chats: s.chats.map(c => (c.id === id ? { ...c, unread: 0 } : c)) })); }, [id, local && local.unread]);
  // what the thread says (e.g. support closed it) reaches the chats list, so "Get final rate" doesn't reopen a closed chat
  const seen = t && t.chat && t.chat.status;
  useEffect(() => { if (seen && local && local.status !== seen) A.set(s => ({ chats: s.chats.map(c => (c.id === id ? { ...c, status: seen } : c)) })); }, [id, seen]);
  if (!LIVE) return { chat: local, messages: local ? local.messages : [], confirmation: local ? local.confirmation : null, loading: false };
  const add = m => setT(prev => (prev && !prev.messages.some(x => x.id === m.id) ? { ...prev, messages: [...prev.messages, m].sort((a, b) => a.id - b.id) } : prev));
  return { chat: t ? t.chat : local, messages: t ? t.messages : [], confirmation: t ? t.confirmation : null, loading: !t && !err, error: err, add, refresh: () => get.current() };
}
function ChatScreen({ S, A, id }) {
  const th = useChatThread(S, A, id);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const scroller = useRef(null), fileRef = useRef(null), box = useRef(null);
  // Follow new messages (and photos as they load) only while the customer is at the bottom; reading older ones isn't interrupted
  const stick = useRef(true);
  const toEnd = () => { const el = scroller.current; if (el && stick.current) el.scrollTop = el.scrollHeight; };
  useEffect(toEnd, [th.messages.length, !!th.confirmation]);
  const c = th.chat, conf = th.confirmation;
  // demo: a sample reply and rate; again if the last one ran out
  const confDead = conf && (conf.status !== 'valid' || conf.expiresAt <= S.now);
  useEffect(() => { if (!LIVE && c && ['open', 'confirmed'].includes(c.status) && (!conf || confDead)) A.demoSupport(c.id); }, [c && c.id, conf && conf.id, !!confDead]);
  if (!c && th.loading) return html`<div class="page"><${TopBar} title="Final rate" onBack=${A.back} /><div class="scroll"><div class="pad"><span class="sk" style="height:200px"></span></div></div></div>`;
  if (!c) return html`<div class="page"><${TopBar} title="Final rate" onBack=${A.back} /><div class="scroll"><${Empty} icon="chat" title="Chat not found" body=${th.error ? th.error.message : 'It may have been removed from this phone.'} /></div></div>`;
  const closed = c.status === 'closed';
  const fit = () => {                       // the message box grows to 120px; the chat keeps its last message above it
    const el = box.current; if (!el) return;
    el.style.height = 'auto'; const h = Math.min(120, el.scrollHeight); el.style.height = h + 'px';
    const page = el.closest('.chat-page'); if (page) page.style.setProperty('--compose-h', h + 'px');
    toEnd();
  };
  const sent = body => { setText(v => (v.trim() === body ? '' : v)); requestAnimationFrame(fit); stick.current = true; };   // text typed meanwhile is kept
  const send = async () => {
    const body = text.trim(); if (!body || busy) return;
    setBusy(true);
    try { await A.chatSend(c.id, body, th.add); sent(body); } catch (e) { A.toast(e.message); } finally { setBusy(false); }
  };
  const attach = async e => {
    const f = e.target.files && e.target.files[0]; e.target.value = ''; if (!f) return;
    setBusy(true);
    const caption = text.trim();
    try { const up = await fileForUpload(f); await A.chatAttach(c.id, up, caption, th.add); sent(caption); } catch (x) { A.toast(x.message); } finally { setBusy(false); }
  };
  const close = () => A.confirm({ title: 'Close this request?', body: 'You can still read it, but its rate can’t be used. You can start a new request any time.', confirm: 'Close request', cancel: 'Keep it', danger: true, onConfirm: () => A.chatClose(c.id, th.refresh) });
  const [tone, label] = chatState(c, conf && conf.status === 'valid' ? conf.expiresAt : null, S.now);
  return html`<div class="page has-actions chat-page">
    <${TopBar} title="Final rate" onBack=${A.back} right=${!closed && html`<button class="linkbtn sm" onClick=${close}>Close</button>`} />
    <div class="scroll" ref=${scroller} onScroll=${e => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
      <div class="card chat-req">
        <div class="between"><span class="small muted">${CHAT_KIND[c.kind]} · <span class="mono">${c.ref}</span></span><span class=${'tag ' + tone}>${label}</span></div>
        <b style="display:block;margin-top:6px">${c.summary}</b>
        ${c.indicative ? html`<div class="small muted" style="margin-top:2px">App price when you asked: ${fmt(c.indicative)} (indicative)</div>` : ''}
      </div>
      <div class="chat-msgs" aria-live="polite">
        ${th.messages.map(m => html`<div class=${'msg ' + m.sender + (m.confirmationId ? ' rate' : '')} key=${m.id}>
          ${m.sender === 'system' ? html`<span>${m.body}</span>` : html`<div class="bubble">
            ${m.attachment && html`<${ChatFile} chatId=${c.id} a=${m.attachment} onLoad=${toEnd} />`}
            ${m.body && html`<div style="white-space:pre-wrap">${m.body}</div>`}
            <div class="meta">${m.sender === 'staff' ? (m.staffName ? m.staffName + ' · PGBX' : 'PGBX support') : 'You'} · ${F.hm.format(new Date(m.ts))}</div></div>`}
        </div>`)}
        ${c.status === 'open' && !conf && html`<div class="msg system"><span>PGBX support usually replies within a few minutes during working hours.</span></div>`}
      </div>
      ${conf && html`<${ConfirmedRate} S=${S} A=${A} chat=${c} conf=${conf} />`}
      ${!LIVE && html`<${Demo} title="Support" body="In the real app a PGBX team member replies and confirms the rate. Here a sample reply arrives automatically."></${Demo}>`}
    </div>
    ${closed ? html`<div class="actionbar"><div class="small muted" style="text-align:center">This request is closed. Start a new one from the product or checkout.</div></div>`
      : html`<div class="actionbar chat-compose">
        <input type="file" ref=${fileRef} accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" style="display:none" onChange=${attach} />
        <button class="iconbtn" onClick=${() => fileRef.current.click()} disabled=${busy || S.offline} aria-label="Attach a photo or PDF"><${Icon} n="clip"/></button>
        <textarea class="inp" rows="1" ref=${box} placeholder="Message" value=${text} maxlength="2000" aria-label="Message to PGBX support"
          onInput=${e => { setText(e.target.value); fit(); }}
          onKeyDown=${e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(hover:hover) and (pointer:fine)').matches) { e.preventDefault(); send(); } }}></textarea>
        <button class="iconbtn send" onClick=${send} disabled=${busy || !text.trim() || S.offline} aria-label="Send"><${Icon} n="send"/></button>
      </div>`}
  </div>`;
}
// The agreed rate, with its time left and the one button that uses it
function ConfirmedRate({ S, A, chat, conf }) {
  const [iban, setIban] = useState(S.lastIban || '');
  const left = Math.max(0, Math.ceil((conf.expiresAt - S.now) / 1000));
  const cleanIban = iban.replace(/\s/g, '').toUpperCase();
  const needsIban = chat.kind === 'sell_micro' || chat.kind === 'sell_bars';
  if (conf.status === 'used') return html`<div class="conf-card used"><${Icon} n="check" c="sm"/><span>Done at the confirmed rate${conf.usedRef ? html` · <span class="mono">${conf.usedRef}</span>` : ''}.</span></div>`;
  if (conf.status !== 'valid') return null;
  if (!left) return html`<div class="conf-card expired"><${Icon} n="clock" c="sm"/><span>The confirmed rate (${fmt(conf.total)}) has expired. Ask here for a new one.</span></div>`;
  const label = { buy_bars: payLabel(fmt(conf.total)), buy_micro: payLabel(fmt(conf.total)), gift: payLabel(fmt(conf.total)), sell_micro: `Sell for ${fmt(conf.total)}`, sell_bars: `Sell for ${fmt(conf.total)}` }[chat.kind];
  const go = () => A.useRate(chat, conf, cleanIban);
  return html`<div class="conf-card" role="region" aria-label="Confirmed rate">
    <div class="between"><span class="small"><b>Final rate confirmed</b>${conf.note ? ' · ' + conf.note : ''}</span><span class="tag success" role="timer">${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')} left</span></div>
    <div class="conf-total">${fmt(conf.total)}</div>
    ${needsIban && html`<label class="field" style="margin-top:8px"><span class="lbl">Pay to (your bank IBAN)</span>
      <input class=${'inp mono' + (iban && !ibanValid(cleanIban) ? ' bad' : '')} autocapitalize="characters" autocorrect="off" autocomplete="off" spellcheck=${false} placeholder="PK36 SCBL 0000 0011 2345 6702" value=${iban} onInput=${e => setIban(e.target.value.slice(0, 34))} /></label>`}
    <button class="btn btn-primary" style="margin-top:10px" disabled=${S.paying || S.offline || (needsIban && !ibanValid(cleanIban))} onClick=${go}>${S.paying ? html`<span class="spin"></span> Working` : label}</button>
  </div>`;
}
function ChatsScreen({ S, A }) {
  const chats = [...(S.chats || [])].sort((a, b) => b.lastAt - a.lastAt);
  return html`<div class="page">
    <${TopBar} title="Rate chats" onBack=${A.back} />
    <div class="scroll">
      <div class="pad"><p class="muted chat-intro">Your requests for a final rate. Each chat is private between you and PGBX support.</p></div>
      ${chats.length === 0 ? html`<${Empty} icon="chat" title="No rate chats yet" body="When you buy or sell, open a chat from the product, cart or checkout to get the final rate." />`
        : html`<div class="group chat-list">${chats.map(c => { const [tone, label] = chatState(c, rateEnds(c), S.now); return html`<button class="row" onClick=${() => A.push({ name: 'chat', id: c.id })}>
          <span class="ri gold"><${Icon} n="chat" c="sm"/></span>
          <div class="rt"><b>${c.summary}</b>
            <span class="chat-prev">${c.lastBody || CHAT_KIND[c.kind]}</span>
            <span class="chat-when"><span class=${'tag ' + tone}>${label}</span> ${rel(c.lastAt, S.now)}</span></div>
          ${c.unread > 0 && html`<span class="badge-dot" aria-label=${c.unread + ' new'}>${c.unread}</span>`}</button>`; })}</div>`}
    </div>
  </div>`;
}
// Selling bars back to PGBX: choose what to sell, then agree the rate in chat
function SellBarsScreen({ S, A }) {
  const free = PRODUCTS.map(p => ({ p, n: (S.holdings[p.id] || 0) - (S.reserved[p.id] || 0) })).filter(x => x.n > 0);
  const [pid, setPid] = useState(free[0] ? free[0].p.id : null);
  const [units, setUnits] = useState(1);
  const max = (free.find(x => x.p.id === pid) || { n: 0 }).n;
  const p = P[pid];
  const value = p ? Math.round(rateOf(S.rates, p.metal).sellGram * p.grams) * units : 0;
  return html`<div class="page has-actions">
    <${TopBar} title="Sell bars to PGBX" onBack=${A.back} />
    <div class="scroll">
      <${RateNotice} S=${S} A=${A} />
      ${free.length === 0 ? html`<${Empty} icon="wallet" title="No bars to sell" body="Bars you hold (and haven’t reserved for collection) can be sold back to PGBX here." />` : html`
        <section class="sec"><div class="sec-h"><h3>What to sell</h3></div>
          <div class="group inset-thumb" role="radiogroup" aria-label="Product to sell">
            ${free.map(({ p: q, n }) => html`<button class="row" onClick=${() => { setPid(q.id); setUnits(1); }} role="radio" aria-checked=${pid === q.id}>
              <${Thumb} p=${q} /><div class="rt"><b>${pname(q)}</b><span>${n} you can sell</span></div><${Radio} on=${pid === q.id} /></button>`)}
          </div>
          <div class="group" style="margin-top:8px"><div class="row"><div class="rt"><b>Quantity</b></div>
            <div class="stepper" role="group" aria-label="Quantity to sell">
              <button disabled=${units <= 1} onClick=${() => setUnits(u => u - 1)} aria-label="Decrease quantity"><${Icon} n="minus" c="sm"/></button>
              <output aria-live="polite"><span key=${units}>${units}</span></output>
              <button disabled=${units >= max} onClick=${() => setUnits(u => u + 1)} aria-label="Increase quantity"><${Icon} n="plus" c="sm"/></button>
            </div></div></div>
        </section>
        <p class="foot">PGBX pays the agreed amount to your bank account by transfer, usually the same working day. The bars leave your wallet when you confirm the sale.</p>`}
    </div>
    ${free.length > 0 && html`<${ActionBar} label="Indicative value" amount=${fmt(value)}>
      <button class="btn btn-primary" disabled=${!pid || S.offline} onClick=${() => A.rateChat('sell_bars', { lines: [{ product_id: pid, units }] }, value)}><${Icon} n="chat" c="sm"/> Get final rate via chat</button>
    </${ActionBar}>`}
  </div>`;
}

export { CHAT_KIND, CHAT_STATUS, normDetails, chatSummary, RateNotice, keepFile, ChatScreen, ChatsScreen, SellBarsScreen };
