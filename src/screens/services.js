// Services: jewellery worth, doorstep appraisal, gift bullion and coins.
import { html, useRef, useState } from '../../vendor/htm-preact-standalone-3.1.1.module.js';
import { RATE_CHAT, TOLA, WA_PAY, payLabel } from '../config.js';
import { metalName } from '../data/catalog.js';
import { rateOf } from '../data/rates.js';
import { LIVE } from '../env.js';
import { PK_MOBILE } from '../lib/auth.js';
import { F, fmt, fmtW, uid } from '../lib/format.js';
import { PayMethods } from './buy.js';
import { RateNotice } from './chat.js';
import { fmtG, microQuote } from './micro.js';
import { Odo } from '../ui/brand.js';
import { ActionBar, Demo, Empty, Notice, Options, Radio, Sample, Seg, StaleBanner, TabHead, TopBar } from '../ui/components.js';
import { Icon } from '../ui/icons.js';

/* ============================================================
   Services: jewellery worth, doorstep appraisal, gift bullion and coins
   ============================================================ */
// SAMPLE values for the demo; the production build reads PGBX's settings from /api/v1/services/config.
const SVC_SAMPLE = {
  purity: { gold: { '24K': 0.999, '22K': 0.916, '21K': 0.875, '20K': 0.833, '18K': 0.750, '14K': 0.585 }, silver: { '999': 0.999, '925': 0.925, '900': 0.900, '800': 0.800 } },
  buybackDeductionPct: { gold: 4, silver: 6 },
  appraisal: { feePkr: 2500, cities: ['Karachi'], slots: ['10:00-12:00', '12:00-14:00', '14:00-16:00', '16:00-18:00', '18:00-20:00'], freeCancelHours: 24 },
  gift: {
    making: { plain: 1500, themed: 2500, engraving: 1000 }, packaging: { standard: 0, premium: 1500 }, deliveryPkr: 1500, leadDays: 5,
    cities: ['Karachi', 'Lahore', 'Islamabad', 'Rawalpindi', 'Faisalabad', 'Multan', 'Peshawar', 'Quetta', 'Hyderabad', 'Sialkot'],
    items: [
      { id: 'gg-1g', metal: 'gold', label: '1 gram', grams: 1, shapes: ['bar', 'coin'] }, { id: 'gg-2g', metal: 'gold', label: '2 gram', grams: 2, shapes: ['bar', 'coin'] },
      { id: 'gg-5g', metal: 'gold', label: '5 gram', grams: 5, shapes: ['bar', 'coin'] }, { id: 'gg-1t', metal: 'gold', label: '1 tola', grams: TOLA, shapes: ['bar', 'coin'] },
      { id: 'gg-10g', metal: 'gold', label: '10 gram', grams: 10, shapes: ['bar'] },
      { id: 'gs-1t', metal: 'silver', label: '1 tola', grams: TOLA, shapes: ['bar', 'coin'] }, { id: 'gs-5t', metal: 'silver', label: '5 tola', grams: 5 * TOLA, shapes: ['bar', 'coin'] },
      { id: 'gs-10t', metal: 'silver', label: '10 tola', grams: 10 * TOLA, shapes: ['bar'] },
    ],
  },
};
// Screens a notification link may open
const LINK_NAMES = ['receipt', 'code', 'appraisal', 'gift', 'history', 'product', 'wallet', 'statement', 'micro', 'chat'];
const KARATS_ALL = { gold: ['24K', '22K', '21K', '20K', '18K', '14K'], silver: ['999', '925', '900', '800'] };
const KARAT_NAME = { '999': '999 fine', '925': '925 sterling', '900': '900', '800': '800' };
const DESIGNS = [['plain', 'Plain', ''], ['eid', 'Eid Mubarak', 'EID MUBARAK'], ['wedding', 'Wedding', 'SHAADI MUBARAK'], ['birthday', 'Birthday', 'HAPPY BIRTHDAY'],
  ['newborn', 'New baby', 'WELCOME LITTLE ONE'], ['graduation', 'Graduation', 'CONGRATULATIONS']];
const MASHA = TOLA / 12, RATTI = TOLA / 96;            // 1 tola = 12 masha = 96 ratti
const num = v => { const n = Number(String(v || '').replace(/[^\d.]/g, '')); return Number.isFinite(n) ? n : 0; };
const ymd = d => { const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const dayName = s => F.wdDayMonUtc.format(new Date(s + 'T12:00:00Z'));
// Visits and deliveries are in Pakistan (UTC+5, no daylight saving), like the server, wherever the phone's clock is set
// After a form is checked, bring its first message into view (it may be above or below the screen)
const showFirstError = () => setTimeout(() => { const e = document.querySelector('.page .hint.err'); if (e) e.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, 50);
const pkDay = ms => new Date(ms + 5 * 3600e3).toISOString().slice(0, 10);
const pkTime = (day, hhmm) => Date.parse(`${day}T${hhmm}:00+05:00`);
const slotName = s => s.replace('-', '–');
const newPiece = (metal = 'gold') => ({ id: uid(), metal, karat: metal === 'gold' ? '22K' : '925', unit: 'g', g: '', tola: '', t: '', m: '', r: '', stones: '' });
const pieceGrams = p => Math.max(0, (p.unit === 'tola' ? num(p.tola) * TOLA : p.unit === 'tmr' ? num(p.t) * TOLA + num(p.m) * MASHA + num(p.r) * RATTI : num(p.g)) - num(p.stones));
function pieceValue(p, svc, rates) {
  const purity = (svc.purity[p.metal] || {})[p.karat] || 0, net = pieceGrams(p);
  const fine = net * purity, perFineGram = rateOf(rates, p.metal).sellGram / 0.999;
  const gross = fine * perFineGram, ded = (svc.buybackDeductionPct[p.metal] || 0) / 100;
  return { net, fine, gross: Math.round(gross), estimate: Math.round(gross * (1 - ded)), dedPct: ded * 100 };
}
const giftItemPrice = (it, rates) => Math.round(it.grams * rateOf(rates, it.metal).buyGram);
function giftPrice(d, svc, rates) {
  const it = svc.gift.items.find(i => i.id === d.item); if (!it) return null;
  const metal = giftItemPrice(it, rates), m = svc.gift.making;
  const making = (d.design === 'plain' ? m.plain : m.themed) + (d.engraving.trim() ? m.engraving : 0);
  const packaging = svc.gift.packaging[d.packaging] || 0, delivery = svc.gift.deliveryPkr;
  return { it, metal, making, packaging, delivery, total: metal + making + packaging + delivery };
}
const APPR_LABEL = { pending_payment: 'Awaiting payment', booked: 'Booked', confirmed: 'Goldsmith assigned', completed: 'Report ready', cancelled: 'Cancelled' };
const APPR_TAG = { pending_payment: 'warning', booked: 'gold', confirmed: 'success', completed: 'neutral', cancelled: 'neutral' };
const GIFT_LABEL = { pending_payment: 'Awaiting payment', placed: 'Order placed', in_production: 'Being made', dispatched: 'On its way', delivered: 'Delivered', cancelled: 'Cancelled' };
const GIFT_TAG = { pending_payment: 'warning', placed: 'gold', in_production: 'gold', dispatched: 'success', delivered: 'neutral', cancelled: 'neutral' };
const giftTitle = (g, svc) => { const it = svc.gift.items.find(i => i.id === g.item); return it ? `${it.label} ${metalName(it.metal).toLowerCase()} ${g.shape}` : 'Gift'; };

// Live preview of a made-to-order coin or bar
function GiftPreview({ d, svc, size = 168 }) {
  const it = svc.gift.items.find(i => i.id === d.item) || svc.gift.items[0];
  const silver = it.metal === 'silver', coin = d.shape === 'coin';
  const motif = (DESIGNS.find(x => x[0] === d.design) || DESIGNS[0])[2];
  const eng = d.engraving.trim();
  const c = silver ? ['#F5F7F8', '#B9C2C8', '#7E8A92'] : ['#F7DE9A', '#C8962B', '#8A6414'];
  const ink = silver ? '#4C5860' : '#6A4B0C', id = 'gp' + (silver ? 's' : 'g') + (coin ? 'c' : 'b');
  // Text that would run off the piece is squeezed to fit inside its frame (coin face or bar)
  const room = coin ? 128 : 92;
  const text = (y, s, w, t, extra = {}) => {
    const est = String(t).length * (s * 0.62 + (Number(extra['letter-spacing']) || 0));
    const fit = est > room ? { textLength: room, lengthAdjust: 'spacingAndGlyphs' } : {};
    return html`<text x="100" y=${y} text-anchor="middle" font-size=${s} font-weight=${w} fill=${ink} font-family="ui-serif, 'New York', Georgia, serif" ...${extra} ...${fit}>${t}</text>`;
  };
  return html`<svg viewBox="0 0 200 200" width=${size} height=${size} role="img" aria-label=${`Preview: ${it.label} ${it.metal} ${d.shape}${motif ? ', ' + motif.toLowerCase() : ''}${eng ? ', engraved ' + eng : ''}`}>
    <defs><linearGradient id=${id} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color=${c[0]}/><stop offset=".55" stop-color=${c[1]}/><stop offset="1" stop-color=${c[2]}/></linearGradient></defs>
    ${coin ? html`<circle cx="100" cy="100" r="92" fill=${`url(#${id})`}/><circle cx="100" cy="100" r="82" fill="none" stroke=${ink} stroke-opacity=".35" stroke-width="1.5" stroke-dasharray="2 3"/>`
      : html`<rect x="42" y="14" width="116" height="172" rx="14" fill=${`url(#${id})`}/><rect x="50" y="22" width="100" height="156" rx="9" fill="none" stroke=${ink} stroke-opacity=".35" stroke-width="1.2"/>`}
    ${text(coin ? 52 : 46, 10, 700, 'PGBX', { 'letter-spacing': 3 })}
    ${motif && text(coin ? 76 : 76, motif.length > 14 ? 8.5 : 10, 700, motif, { 'letter-spacing': 1.2 })}
    ${eng ? text(coin ? 108 : 110, eng.length > 14 ? 11 : 15, 600, eng) : text(coin ? 108 : 110, 13, 600, '✦', { 'fill-opacity': .6 })}
    ${text(coin ? 140 : 150, 11, 700, it.label.toUpperCase())}
    ${text(coin ? 156 : 166, 9, 600, '999.0 ' + (silver ? 'SILVER' : 'GOLD'), { 'letter-spacing': 1.5 })}
  </svg>`;
}

function ServicesScreen({ S, A }) {
  const svc = S.svc;
  // Bookings and gift orders still waiting for their payment are in progress too (and can be cancelled)
  const activeA = S.appraisals.filter(a => ['pending_payment', 'booked', 'confirmed'].includes(a.status));
  const activeG = S.giftOrders.filter(g => ['pending_payment', 'placed', 'in_production', 'dispatched'].includes(g.status));
  const readyN = S.redemptions.filter(r => S.statusOf(r) === 'ready').length, heldN = S.redemptions.filter(r => S.statusOf(r) === 'requested').length;
  const Svc = ({ icon, title, sub, onClick, badge }) => html`<button class="row" onClick=${onClick}>
    <span class="ri gold"><${Icon} n=${icon} c="sm"/></span><div class="rt"><b>${title}</b><span>${sub}</span></div>
    ${badge ? html`<span class="tag gold">${badge}</span>` : ''}<${Icon} n="chev" c="sm chev"/></button>`;
  return html`<div class="scroll">
    <${TabHead} title="Services" sub="Everything for your gold and silver, in one place" />
    <button class="brand-card on-dark svc-hero" onClick=${() => A.push({ name: 'worth' })}>
      <div class="between"><span class="bc-label">Free · no login needed</span><${Icon} n="chev" c="sm"/></div>
      <div class="svc-hero-t">What is your jewellery worth today?</div>
      <div class="bc-sub">Enter the karat and weight. Get PGBX’s buy-back estimate at today’s price, without leaving home.</div>
    </button>
    <section class="sec">
      <div class="sec-h"><h3>PGBX services</h3></div>
      <div class="group">
        ${Svc({ icon: 'gem', title: '$1 gold', sub: (q => (q.unitPkr ? `Buy gold one dollar at a time · $1 = ${fmt(q.unitPkr)}` : 'Buy gold one dollar at a time'))(microQuote(S)), onClick: () => A.openMicro(), badge: S.micro.grams > 0 ? fmtG(S.micro.grams) : '' })}
        ${Svc({ icon: 'calc', title: 'Jewellery worth', sub: 'Buy-back estimate by karat and weight', onClick: () => A.push({ name: 'worth' }) })}
        ${Svc({ icon: 'home', title: 'Doorstep appraisal', sub: `A PGBX goldsmith tests your pieces at home · ${svc ? fmt(svc.appraisal.feePkr) : '…'}`, onClick: () => A.startAppraisal(), badge: activeA.length ? `${activeA.length} active` : '' })}
        ${Svc({ icon: 'gift', title: 'Gift gold and silver', sub: 'Bars and coins made to order, delivered to loved ones', onClick: () => A.startGift(), badge: activeG.length ? `${activeG.length} on the way` : '' })}
        ${Svc({ icon: 'store', title: 'Collect your bars', sub: 'Swap your holdings for the bar at a PGBX dealer', onClick: () => A.push({ name: 'collect' }), badge: readyN ? `${readyN} ready` : heldN ? `${heldN} reserved` : '' })}
      </div>
    </section>
    ${(activeA.length > 0 || activeG.length > 0) && html`<section class="sec"><div class="sec-h"><h3>In progress</h3></div><div class="group">
      ${activeA.map(a => html`<button class="row" onClick=${() => A.push({ name: 'appraisal', id: a.id })}><span class="ri"><${Icon} n="home" c="sm"/></span>
        <div class="rt"><b>Appraisal · ${dayName(a.date)}, ${slotName(a.slot)}</b><span>${a.area}, ${a.city}</span></div><span class=${'tag ' + APPR_TAG[a.status]}>${APPR_LABEL[a.status]}</span></button>`)}
      ${activeG.map(g => html`<button class="row" onClick=${() => A.push({ name: 'gift', id: g.id })}><span class="ri"><${Icon} n="gift" c="sm"/></span>
        <div class="rt"><b>${svc ? giftTitle(g, svc) : 'Gift'} for ${g.recipient.name.split(' ')[0]}</b><span>By ${dayName(g.deliverBy)} · ${g.recipient.city}</span></div><span class=${'tag ' + GIFT_TAG[g.status]}>${GIFT_LABEL[g.status]}</span></button>`)}
    </div></section>`}
    ${(S.appraisals.length > activeA.length || S.giftOrders.length > activeG.length) && html`<section class="sec"><div class="sec-h"><h3>Past</h3></div><div class="group">
      ${S.appraisals.filter(a => !activeA.includes(a)).map(a => html`<button class="row" onClick=${() => A.push({ name: 'appraisal', id: a.id })}><span class="ri"><${Icon} n="home" c="sm"/></span>
        <div class="rt"><b>Appraisal · ${dayName(a.date)}</b><span>${a.ref}</span></div><span class=${'tag ' + APPR_TAG[a.status]}>${APPR_LABEL[a.status]}</span></button>`)}
      ${S.giftOrders.filter(g => !activeG.includes(g)).map(g => html`<button class="row" onClick=${() => A.push({ name: 'gift', id: g.id })}><span class="ri"><${Icon} n="gift" c="sm"/></span>
        <div class="rt"><b>${svc ? giftTitle(g, svc) : 'Gift'}</b><span>${g.ref}</span></div><span class=${'tag ' + GIFT_TAG[g.status]}>${GIFT_LABEL[g.status]}</span></button>`)}
    </div></section>`}
    <p class="foot">Estimates use PGBX’s live sell price. Fees, deductions and service cities are ${LIVE ? 'set by PGBX' : 'sample values until PGBX confirms them'}.</p>
  </div>`;
}

// ---------- jewellery worth (free, for everyone) ----------
function WorthScreen({ S, A }) {
  const svc = S.svc;
  // One default piece for the life of the screen: a new one on every redraw (the app redraws every second for the
  // live prices) would get a new key each time, rebuilding the card and making it flicker.
  const blank = useRef(null);
  if (!blank.current) blank.current = newPiece();
  const pieces = S.worth && S.worth.length ? S.worth : [blank.current];
  const set = list => A.set({ worth: list });
  const upd = (i, patch) => set(pieces.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  if (!svc || S.rates.mode === 'connecting') return html`<div class="page"><${TopBar} title="Jewellery worth" onBack=${A.back} /><div class="scroll"><div class="pad"><span class="sk" style="height:240px"></span></div></div></div>`;
  const vals = pieces.map(p => pieceValue(p, svc, S.rates));
  const total = vals.reduce((a, v) => a + v.estimate, 0), any = vals.some(v => v.net > 0);
  const num4 = (v, f, label) => html`<input class="inp" inputmode="decimal" placeholder="0" aria-label=${label} value=${v} onInput=${e => f(e.target.value.replace(/,/g, '.').replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').slice(0, 9))} />`;   // "12,5" is 12.5; one decimal point
  return html`<div class="page has-actions">
    <${TopBar} title="Jewellery worth" onBack=${A.back} />
    <div class="scroll">
      <div class="pad"><p class="muted">Enter each piece’s karat and weight. We work out its gold or silver content and what PGBX would pay for it at today’s price.</p></div>
      ${S.stale && html`<${StaleBanner} S=${S}/>`}
      ${pieces.map((p, i) => { const v = vals[i]; const karats = Object.keys(svc.purity[p.metal] || {}); return html`<section class="card worth-piece" key=${p.id}>
        <div class="between"><b>Piece ${i + 1}</b>${pieces.length > 1 && html`<button class="linkbtn sm" onClick=${() => set(pieces.filter((_, j) => j !== i))} aria-label=${`Remove piece ${i + 1}`}>Remove</button>`}</div>
        <div style="margin-top:12px"><${Seg} label="Metal" items=${[['gold', 'Gold'], ['silver', 'Silver']]} value=${p.metal} onChange=${m => upd(i, { metal: m, karat: m === 'gold' ? '22K' : '925' })} /></div>
        <div class="field"><span class="lbl">${p.metal === 'gold' ? 'Karat' : 'Silver standard'}</span>
          <div class="chips" role="radiogroup" aria-label="Karat">${karats.map(k => html`<button class=${'chipb' + (p.karat === k ? ' on' : '')} role="radio" aria-checked=${p.karat === k} onClick=${() => upd(i, { karat: k })}>${p.metal === 'gold' ? k : KARAT_NAME[k] || k}</button>`)}</div>
          <div class="hint">${p.metal === 'gold' ? `${svc.purity.gold[p.karat] ? `${p.karat} is ${(svc.purity.gold[p.karat] * 100).toFixed(1)}% gold.` : 'Choose the karat.'} Most jewellery in Pakistan is 21K or 22K; the stamp is usually inside the band or clasp.` : 'Silver jewellery is usually 925 (sterling).'}</div></div>
        <div class="field"><span class="lbl">Weight</span>
          <${Seg} label="Weight unit" items=${[['g', 'Grams'], ['tola', 'Tola'], ['tmr', 'T · M · R']]} value=${p.unit} onChange=${u => upd(i, { unit: u })} />
          <div style="margin-top:8px">${p.unit === 'tmr' ? html`<div class="grid3">
              <label><span class="tiny muted">Tola</span>${num4(p.t, v => upd(i, { t: v }))}</label><label><span class="tiny muted">Masha</span>${num4(p.m, v => upd(i, { m: v }))}</label><label><span class="tiny muted">Ratti</span>${num4(p.r, v => upd(i, { r: v }))}</label></div>`
            : num4(p.unit === 'tola' ? p.tola : p.g, v => upd(i, p.unit === 'tola' ? { tola: v } : { g: v }), p.unit === 'tola' ? 'Weight in tola' : 'Weight in grams')}</div>
          ${p.unit === 'tmr' && html`<div class="hint">Tola, masha and ratti, as a sarafa receipt shows them: 1 tola = 12 masha = 96 ratti.</div>`}</div>
        <label class="field"><span class="lbl">Stones, beads or lac (grams, optional)</span>${num4(p.stones, v => upd(i, { stones: v }))}
          <div class="hint">Their weight isn’t gold or silver, so it’s taken off.</div></label>
        ${v.net > 0 && html`<div class="worth-res">
          <div class="kv"><span>Metal weight</span><b>${fmtW(v.net)}</b></div>
          <div class="kv"><span>Pure ${p.metal} content</span><b>${fmtW(v.fine)}</b></div>
          <div class="kv"><span>Value at today’s sell price</span><b>${fmt(v.gross)}</b></div>
          <div class="kv"><span>Buy-back deduction (${v.dedPct}%)${!LIVE ? html` <${Sample}/>` : ''}</span><b>− ${fmt(v.gross - v.estimate)}</b></div>
          <div class="kv total"><span>Estimate for this piece</span><b>${fmt(v.estimate)}</b></div></div>`}
      </section>`; })}
      <div class="pad"><button class="btn btn-secondary" onClick=${() => set([...pieces, newPiece(pieces[pieces.length - 1].metal)])}><${Icon} n="plus" c="sm"/> Add another piece</button></div>
      <${Notice} kind="plain" icon="scale"><b>This is an estimate</b>The final amount depends on testing the actual pieces: solder, hollow work, stones and wear all change the metal content. A PGBX goldsmith can test them at your home.</${Notice}>
    </div>
    <${ActionBar} label="Estimated buy-back value" amount=${any ? html`<${Odo} value=${total} />` : '—'}>
      <button class="btn btn-primary" disabled=${!any} onClick=${() => A.startAppraisal(pieces.filter((p, i) => vals[i].net > 0).map(p => ({ metal: p.metal, karat: p.karat, approx_g: Math.round(pieceGrams(p) * 10) / 10, note: '' })))}><${Icon} n="home" c="sm"/> Book doorstep appraisal</button>
    </${ActionBar}>
  </div>`;
}

// ---------- doorstep appraisal ----------
function AppraisalBook({ S, A }) {
  const svc = S.svc, d = S.apprDraft;
  const up = patch => A.set(s => ({ apprDraft: { ...s.apprDraft, ...patch } }));
  const [touched, setTouched] = useState(false);
  if (!svc || !d) return html`<div class="page"><${TopBar} title="Doorstep appraisal" onBack=${A.back} /><div class="scroll"><div class="pad"><span class="sk" style="height:240px"></span></div></div></div>`;
  const days = Array.from({ length: 8 }, (_, i) => pkDay(Date.now() + (i + 1) * 86400e3));
  const phone = d.phone.replace(/\D/g, '').replace(/^92/, '').replace(/^0/, '');
  const errs = {
    items: !d.items.length ? 'Add at least one piece.' : '',
    date: !d.date ? 'Choose a day.' : '', slot: !d.slot ? 'Choose a time.' : '',
    area: d.area.trim().length < 2 ? 'Enter your area, for example DHA Phase 6.' : '',
    address: d.address.trim().length < 10 ? 'Enter the full address, including house number and street.' : '',
    phone: !PK_MOBILE.test(phone) ? 'Enter a mobile number the goldsmith can call.' : '',
  };
  const ok = !Object.values(errs).some(Boolean);
  const E = k => touched && errs[k] && html`<div class="hint err">${errs[k]}</div>`;
  const updItem = (i, patch) => up({ items: d.items.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
  const karats = m => Object.keys(svc.purity[m] || {});
  const pay = () => { if (!ok) { setTouched(true); showFirstError(); return; } A.bookAppraisal(); };
  return html`<div class="page has-actions">
    <${TopBar} title="Doorstep appraisal" onBack=${A.back} />
    <div class="scroll">
      <div class="pad"><p class="muted">A PGBX goldsmith visits your home, tests each piece in front of you with a karat meter and scale, and tells you what it is. Nothing leaves your hands.</p></div>
      <section class="sec"><div class="sec-h"><h3>What should we check?</h3></div>
        <div class="group">${d.items.map((it, i) => html`<div class="row" style="flex-wrap:wrap;align-items:flex-start" key=${i}>
          <div class="rt" style="min-width:0">
            <div class="chips" role="radiogroup" aria-label=${`Piece ${i + 1} metal`}>${[['gold', 'Gold'], ['silver', 'Silver']].map(([m, l]) => html`<button class=${'chipb sm' + (it.metal === m ? ' on' : '')} role="radio" aria-checked=${it.metal === m} onClick=${() => updItem(i, { metal: m, karat: '' })}>${l}</button>`)}</div>
            <div class="grid2" style="margin-top:8px">
              <label><span class="tiny muted">Karat (if known)</span><select class="inp" value=${it.karat} onChange=${e => updItem(i, { karat: e.target.value })}><${Options} items=${[['', 'Not sure'], ...karats(it.metal).map(k => [k, it.metal === 'gold' ? k : KARAT_NAME[k]])]} /></select></label>
              <label><span class="tiny muted">Grams (about)</span><input class="inp" inputmode="decimal" value=${it.approx_g || ''} onInput=${e => updItem(i, { approx_g: e.target.value.replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').slice(0, 8) })} /></label>
            </div>
            <input class="inp" style="margin-top:8px" maxlength="80" aria-label="What the piece is" placeholder="What is it? e.g. 4 bangles, necklace set" value=${it.note || ''} onInput=${e => updItem(i, { note: e.target.value })} />
          </div>
          ${d.items.length > 1 && html`<button class="iconbtn" onClick=${() => up({ items: d.items.filter((_, j) => j !== i) })} aria-label=${`Remove piece ${i + 1}`}><${Icon} n="trash" c="sm"/></button>`}
        </div>`)}</div>
        ${E('items')}
        <div class="pad" style="margin-top:8px"><button class="btn btn-tertiary btn-sm" onClick=${() => up({ items: [...d.items, { metal: 'gold', karat: '', approx_g: 0, note: '' }] })}><${Icon} n="plus" c="sm"/> Add a piece</button></div>
      </section>
      <section class="sec"><div class="sec-h"><h3>When</h3></div>
        <div class="card">
          <div class="chips hchips" role="radiogroup" aria-label="Day">${days.map(x => html`<button class=${'chipb' + (d.date === x ? ' on' : '')} role="radio" aria-checked=${d.date === x} onClick=${() => up({ date: x })}>${dayName(x)}</button>`)}</div>${E('date')}
          <div class="chips" style="margin-top:12px" role="radiogroup" aria-label="Time">${svc.appraisal.slots.map(x => html`<button class=${'chipb' + (d.slot === x ? ' on' : '')} role="radio" aria-checked=${d.slot === x} onClick=${() => up({ slot: x })}>${slotName(x)}</button>`)}</div>${E('slot')}
        </div></section>
      <section class="sec"><div class="sec-h"><h3>Where</h3></div>
        <div class="card">
          <label class="field" style="margin-top:0"><span class="lbl">City</span><select class="inp" value=${d.city} onChange=${e => up({ city: e.target.value })}><${Options} items=${svc.appraisal.cities.map(c => [c, c])} /></select>
            <div class="hint">Doorstep visits are available in ${svc.appraisal.cities.join(', ')} for now.</div></label>
          <label class="field"><span class="lbl">Area</span><input class=${'inp' + (touched && errs.area ? ' bad' : '')} placeholder="e.g. DHA Phase 6" value=${d.area} onInput=${e => up({ area: e.target.value })} />${E('area')}</label>
          <label class="field"><span class="lbl">Full address</span><textarea class=${'inp' + (touched && errs.address ? ' bad' : '')} rows="2" autocomplete="street-address" placeholder="House, street, block" value=${d.address} onInput=${e => up({ address: e.target.value })}></textarea>${E('address')}</label>
          <label class="field"><span class="lbl">Mobile for the goldsmith</span><span class=${'phone' + (touched && errs.phone ? ' bad' : '')}><span class="cc">+92</span><input inputmode="numeric" autocomplete="tel-national" placeholder="300 1234567" value=${d.phone} onInput=${e => up({ phone: e.target.value.replace(/\D/g, '').slice(0, 11) })} /></span>${E('phone')}</label>
          <label class="field"><span class="lbl">Anything we should know? (optional)</span><input class="inp" maxlength="200" placeholder="e.g. Call when you reach the gate" value=${d.notes} onInput=${e => up({ notes: e.target.value })} /></label>
        </div></section>
      <${Notice} kind="plain" icon="shield"><b>Your safety</b>After booking you get a 4-digit visit code. The goldsmith says it at your door; don’t open for anyone who can’t. They wear a PGBX card and never take your jewellery away.</${Notice}>
      <section class="sec"><div class="sec-h"><h3>Pay the visit fee with</h3></div>
        <${PayMethods} S=${S} A=${A} />
        <p class="foot">Free cancellation up to ${svc.appraisal.freeCancelHours} hours before the visit.${LIVE ? '' : ' Fee and cancellation terms are samples.'}</p></section>
      ${S.offline && html`<${Notice} kind="warning" icon="wifiOff" title="You’re offline">Connect to the internet to book.</${Notice}>`}
    </div>
    <${ActionBar} label="Visit fee" amount=${fmt(svc.appraisal.feePkr)}>
      <button class="btn btn-primary" disabled=${S.paying || S.offline} onClick=${pay}>${S.paying ? html`<span class="spin"></span> Booking` : html`<${Icon} n="lock" c="sm"/> ${WA_PAY ? `Book and pay ${fmt(svc.appraisal.feePkr)} on WhatsApp` : `Pay ${fmt(svc.appraisal.feePkr)} and book`}`}</button>
    </${ActionBar}>
  </div>`;
}

function AppraisalDetail({ S, A, id }) {
  const a = S.appraisals.find(x => x.id === id);
  if (!a) return html`<div class="page"><${TopBar} title="Appraisal" onBack=${A.back} /><div class="scroll"><${Empty} icon="home" title="Booking not found" body="It may still be loading. Try again in a moment." /></div></div>`;
  const order = ['booked', 'confirmed', 'completed'], idx = order.indexOf(a.status);
  const live = ['pending_payment', 'booked', 'confirmed'].includes(a.status);
  const start = pkTime(a.date, a.slot.split('-')[0]);
  const freeCancel = start - S.now >= (S.svc ? S.svc.appraisal.freeCancelHours : 24) * 3600e3;
  const cancel = () => A.confirm({ title: 'Cancel this visit?', body: a.status === 'pending_payment' ? 'Nothing has been paid for this visit yet.' : freeCancel ? 'Your visit fee will be refunded to your payment method.' : `It’s less than ${S.svc ? S.svc.appraisal.freeCancelHours : 24} hours before the visit, so the fee isn’t refunded.`,
    confirm: 'Cancel visit', cancel: 'Keep it', danger: true, onConfirm: () => A.cancelAppraisal(a.id) });
  const labels = { booked: 'Booked', confirmed: 'Goldsmith assigned', completed: 'Report ready' };
  return html`<div class="page">
    <${TopBar} title="Doorstep appraisal" onBack=${A.back} />
    <div class="scroll">
      <div class="card" style="text-align:center;padding:24px 16px">
        <span class=${'tag ' + APPR_TAG[a.status]}>${APPR_LABEL[a.status]}</span>
        ${live && html`<div class="small muted" style="margin-top:12px">Visit code</div>
          <div class="code" aria-label=${`Visit code ${a.visitCode.split('').join(' ')}`}>${a.visitCode.split('').map(c => html`<span aria-hidden="true">${c}</span>`)}</div>
          <div class="small" style="margin-top:8px">The goldsmith must say this code at your door.</div>`}
        ${a.status !== 'cancelled' && html`<div class="steps">${order.map((k, i) => html`<div class=${'step' + (i < idx || a.status === 'completed' ? ' done' : i === idx ? ' cur' : '')}><div class="sd">${i < idx || a.status === 'completed' ? html`<${Icon} n="check"/>` : i + 1}</div>${labels[k]}</div>`)}</div>`}
        ${a.status === 'cancelled' && html`<p class="small muted" style="margin-top:12px">${a.refundDue ? 'Cancelled. Your visit fee will be refunded.' : 'Cancelled.'}</p>`}
      </div>
      ${a.status === 'completed' && a.result && html`<section class="sec"><div class="sec-h"><h3>Assay report</h3></div><div class="card">
        ${a.result.karat && html`<div class="kv"><span>Karat found</span><b>${a.result.karat}</b></div>`}
        ${a.result.net_g && html`<div class="kv"><span>Net metal weight</span><b>${fmtW(a.result.net_g)}</b></div>`}
        ${a.result.value_pkr && html`<div class="kv total"><span>PGBX offer</span><b>${fmt(a.result.value_pkr)}</b></div>`}
        <p class="small" style="margin-top:12px">${a.result.summary}</p></div></section>`}
      ${a.goldsmith && live && html`<section class="sec"><div class="sec-h"><h3>Your goldsmith</h3></div><div class="group">
        <a class="row" href=${'tel:' + a.goldsmith.phone.replace(/[^\d+]/g, '')}><span class="ri"><${Icon} n="user" c="sm"/></span><div class="rt"><b>${a.goldsmith.name}</b><span>${a.goldsmith.phone}</span></div><${Icon} n="call" c="sm chev"/></a></div></section>`}
      <section class="sec"><div class="sec-h"><h3>Booking</h3></div><div class="card">
        <div class="kv"><span>Reference</span><b class="mono">${a.ref}</b></div>
        <div class="kv"><span>When</span><b>${dayName(a.date)}, ${slotName(a.slot)}</b></div>
        <div class="kv"><span>Where</span><b style="text-align:right">${a.address}, ${a.area}, ${a.city}</b></div>
        <div class="kv"><span>Pieces</span><b style="text-align:right">${a.items.map(i => `${metalName(i.metal)}${i.karat ? ' ' + i.karat : ''}${i.approx_g ? ` ~${i.approx_g} g` : ''}${i.note ? ` (${i.note})` : ''}`).join(', ')}</b></div>
        <div class="kv"><span>Visit fee</span><b>${fmt(a.fee)}</b></div>
      </div></section>
      ${a.status === 'completed' && html`<div class="pad stack-btns" style="margin-top:16px"><button class="btn btn-secondary" onClick=${() => A.push({ name: 'worth' })}>Estimate other jewellery</button></div>`}
      ${live && html`<div class="pad" style="margin-top:24px"><button class="btn btn-danger" onClick=${cancel}>Cancel visit</button>
        <p class="hint" style="text-align:center">${freeCancel ? `Free until ${S.svc ? S.svc.appraisal.freeCancelHours : 24} hours before the visit.` : 'The fee isn’t refunded this close to the visit.'}</p></div>`}
      ${live && html`<${Demo} title="Operations" body="In the real system PGBX operations assigns the goldsmith and records the result in the admin panel.">
        <div class="stack-btns">
          <button class="btn btn-secondary btn-sm" style="width:100%" disabled=${a.status !== 'booked'} onClick=${() => A.demoAppraisal(a.id, 'assign')}>Assign a goldsmith</button>
          <button class="btn btn-secondary btn-sm" style="width:100%" disabled=${a.status !== 'confirmed'} onClick=${() => A.demoAppraisal(a.id, 'complete')}>Visit done: send the report</button>
        </div></${Demo}>`}
    </div>
  </div>`;
}

// ---------- gift bullion and coins ----------
function GiftNew({ S, A }) {
  const svc = S.svc, d = S.giftDraft;
  const up = patch => A.set(s => ({ giftDraft: { ...s.giftDraft, ...patch } }));
  const [touched, setTouched] = useState(false);
  if (!svc || !d || S.rates.mode === 'connecting') return html`<div class="page"><${TopBar} title="Gift gold and silver" onBack=${A.back} /><div class="scroll"><div class="pad"><span class="sk" style="height:320px"></span></div></div></div>`;
  const items = svc.gift.items.filter(i => i.metal === d.metal);
  const it = svc.gift.items.find(i => i.id === d.item) || items[0] || svc.gift.items[0];
  if (!it) return html`<div class="page"><${TopBar} title="Gift gold and silver" onBack=${A.back} /><div class="scroll"><${Empty} icon="gift" title="Gifts aren’t available right now" body="PGBX isn’t taking gift orders at the moment. Check back soon." /></div></div>`;
  const price = giftPrice({ ...d, item: it.id }, svc, S.rates);
  const minDate = pkDay(Date.now() + svc.gift.leadDays * 86400e3);
  const phone = d.phone.replace(/\D/g, '').replace(/^92/, '').replace(/^0/, '');
  const errs = {
    name: d.name.trim().length < 3 ? 'Enter the recipient’s full name.' : '',
    phone: !PK_MOBILE.test(phone) ? 'Enter the recipient’s mobile number. The courier calls before delivery.' : '',
    address: d.address.trim().length < 10 ? 'Enter the full address, including house number and street.' : '',
    deliverBy: !d.deliverBy || d.deliverBy < minDate ? `Choose ${dayName(minDate)} or later. Each piece is made to order.` : '',
  };
  const ok = !Object.values(errs).some(Boolean);
  const E = k => touched && errs[k] && html`<div class="hint err">${errs[k]}</div>`;
  const pickMetal = m => { const first = svc.gift.items.find(i => i.metal === m); if (!first) { A.toast(`${metalName(m)} gifts aren’t available right now.`); return; } up({ metal: m, item: first.id, shape: first.shapes.includes(d.shape) ? d.shape : first.shapes[0] }); };
  const pickItem = i => up({ item: i.id, shape: i.shapes.includes(d.shape) ? d.shape : i.shapes[0] });
  const pay = () => { if (!ok) { setTouched(true); showFirstError(); return; } if (RATE_CHAT) A.rateChat('gift', { item: it.id, shape: d.shape, design: d.design, engraving: d.engraving, packaging: d.packaging }, price.total); else A.placeGift(); };
  return html`<div class="page has-actions">
    <${TopBar} title="Gift gold and silver" onBack=${A.back} />
    <div class="scroll">
      <div class="gift-stage"><${GiftPreview} d=${{ ...d, item: it.id }} svc=${svc} /></div>
      <div class="pad"><p class="muted" style="text-align:center">Made to order in 999.0 ${d.metal}, packed in a gift box and delivered by insured courier, like sending flowers, but it keeps its value.</p></div>
      <section class="sec"><div class="sec-h"><h3>Choose the piece</h3></div><div class="card">
        <${Seg} label="Metal" items=${[['gold', 'Gold'], ['silver', 'Silver']]} value=${d.metal} onChange=${pickMetal} />
        <div class="chips" style="margin-top:12px" role="radiogroup" aria-label="Weight">${items.map(i => html`<button class=${'chipb' + (it.id === i.id ? ' on' : '')} role="radio" aria-checked=${it.id === i.id} onClick=${() => pickItem(i)}>${i.label}<span class="chip-sub">${fmt(giftItemPrice(i, S.rates))}</span></button>`)}</div>
        <div style="margin-top:12px"><${Seg} label="Shape" items=${[['coin', 'Coin'], ['bar', 'Bar']]} value=${d.shape} onChange=${v => (it.shapes.includes(v) ? up({ shape: v }) : A.toast(`${it.label} is made as a ${it.shapes[0]} only.`))} /></div>
      </div></section>
      <section class="sec"><div class="sec-h"><h3>Design</h3></div><div class="card">
        <div class="chips" role="radiogroup" aria-label="Design">${DESIGNS.map(([k, l]) => html`<button class=${'chipb' + (d.design === k ? ' on' : '')} role="radio" aria-checked=${d.design === k} onClick=${() => up({ design: k })}>${l}</button>`)}</div>
        <label class="field"><span class="lbl">Engraving (optional)</span><input class="inp" maxlength="24" placeholder="e.g. Ayesha · 12.10.2026" value=${d.engraving} onInput=${e => up({ engraving: e.target.value.slice(0, 24) })} />
          <div class="hint">${24 - d.engraving.length} characters left · adds ${fmt(svc.gift.making.engraving)}. Check the spelling; it can’t be changed once the piece is made.</div></label>
        <label class="field"><span class="lbl">Gift card message (optional)</span><textarea class="inp" rows="3" maxlength="200" placeholder="Write a few words for them" value=${d.message} onInput=${e => up({ message: e.target.value.slice(0, 200) })}></textarea></label>
        <div class="field"><span class="lbl">Packaging</span><div class="group" style="margin:0;box-shadow:inset 0 0 0 1px var(--border)" role="radiogroup" aria-label="Packaging">
          ${[['standard', 'Gift box', 'Included'], ['premium', 'Velvet box with ribbon', '+ ' + fmt(svc.gift.packaging.premium)]].map(([k, l, s]) => html`<button class="row" onClick=${() => up({ packaging: k })} role="radio" aria-checked=${d.packaging === k}><div class="rt"><b>${l}</b><span>${s}</span></div><${Radio} on=${d.packaging === k} /></button>`)}
        </div></div>
      </div></section>
      <section class="sec"><div class="sec-h"><h3>Deliver to</h3></div><div class="card">
        <label class="field" style="margin-top:0"><span class="lbl">Recipient’s name</span><input class=${'inp' + (touched && errs.name ? ' bad' : '')} value=${d.name} onInput=${e => up({ name: e.target.value })} />${E('name')}</label>
        <label class="field"><span class="lbl">Recipient’s mobile</span><span class=${'phone' + (touched && errs.phone ? ' bad' : '')}><span class="cc">+92</span><input inputmode="numeric" placeholder="300 1234567" value=${d.phone} onInput=${e => up({ phone: e.target.value.replace(/\D/g, '').slice(0, 11) })} /></span>${E('phone')}</label>
        <label class="field"><span class="lbl">City</span><select class="inp" value=${d.city} onChange=${e => up({ city: e.target.value })}><${Options} items=${svc.gift.cities.map(c => [c, c])} /></select></label>
        <label class="field"><span class="lbl">Full address</span><textarea class=${'inp' + (touched && errs.address ? ' bad' : '')} rows="2" placeholder="House, street, area" value=${d.address} onInput=${e => up({ address: e.target.value })}></textarea>${E('address')}</label>
        <label class="field"><span class="lbl">Deliver by</span><input class=${'inp' + (touched && errs.deliverBy ? ' bad' : '')} type="date" min=${minDate} value=${d.deliverBy} onInput=${e => up({ deliverBy: e.target.value })} />
          ${E('deliverBy') || html`<div class="hint">Earliest ${dayName(minDate)}: each piece is made to order.</div>`}</label>
        <p class="small muted" style="margin-top:12px">The recipient shows their CNIC to the courier. They don’t need the PGBX app.</p>
      </div></section>
      <section class="sec"><div class="sec-h"><h3>Price</h3>${!LIVE && html`<${Sample}/>`}</div><div class="card">
        <div class="kv"><span>${it.label} ${d.metal} at today’s buy price</span><b>${fmt(price.metal)}</b></div>
        <div class="kv"><span>Making${d.design !== 'plain' ? ', themed design' : ''}${d.engraving.trim() ? ' and engraving' : ''}</span><b>${fmt(price.making)}</b></div>
        ${price.packaging > 0 && html`<div class="kv"><span>Velvet box</span><b>${fmt(price.packaging)}</b></div>`}
        <div class="kv"><span>Insured delivery</span><b>${fmt(price.delivery)}</b></div>
        <div class="kv total"><span>Total</span><b><${Odo} value=${price.total} /></b></div>
        <p class="tiny muted" style="margin-top:8px">${RATE_CHAT ? 'Indicative: PGBX support confirms the final price in chat before you pay.' : 'The metal price follows the live rate and is fixed when you pay.'}</p>
      </div></section>
      <${RateNotice} S=${S} A=${A} />
      <section class="sec"><div class="sec-h"><h3>Pay with</h3></div>
        <${PayMethods} S=${S} A=${A} /></section>
      ${S.stale && html`<${StaleBanner} S=${S}/>`}
      ${S.offline && html`<${Notice} kind="warning" icon="wifiOff" title="You’re offline">Connect to the internet to order.</${Notice}>`}
    </div>
    <${ActionBar} label=${RATE_CHAT ? 'Total (indicative)' : 'Total'} amount=${fmt(price.total)}>
      <button class="btn btn-primary" disabled=${S.paying || S.offline || S.stale} onClick=${pay}>${S.paying ? html`<span class="spin"></span> Placing order` : RATE_CHAT ? html`<${Icon} n="chat" c="sm"/> Get final rate via chat` : html`<${Icon} n="lock" c="sm"/> ${payLabel(fmt(price.total))}`}</button>
    </${ActionBar}>
  </div>`;
}

function GiftDetail({ S, A, id }) {
  const g = S.giftOrders.find(x => x.id === id), svc = S.svc;
  if (!g || !svc) return html`<div class="page"><${TopBar} title="Gift order" onBack=${A.back} /><div class="scroll"><${Empty} icon="gift" title="Order not found" body="It may still be loading. Try again in a moment." /></div></div>`;
  const order = ['placed', 'in_production', 'dispatched', 'delivered'], idx = order.indexOf(g.status);
  const labels = { placed: 'Placed', in_production: 'Being made', dispatched: 'On its way', delivered: 'Delivered' };
  const it = svc.gift.items.find(i => i.id === g.item);
  const cancel = () => A.confirm({ title: 'Cancel this gift order?', body: g.status === 'pending_payment' ? 'Nothing has been paid for this order yet.' : 'Your payment will be refunded to your payment method.', confirm: 'Cancel order', cancel: 'Keep it', danger: true, onConfirm: () => A.cancelGift(g.id) });
  return html`<div class="page">
    <${TopBar} title="Gift order" onBack=${A.back} />
    <div class="scroll">
      <div class="gift-stage"><${GiftPreview} d=${{ item: g.item, shape: g.shape, design: g.design, engraving: g.engraving || '' }} svc=${svc} size=${132} /></div>
      <div class="card" style="text-align:center;padding:20px 16px">
        <span class=${'tag ' + GIFT_TAG[g.status]}>${GIFT_LABEL[g.status]}</span>
        <div style="font:600 20px/1.25 var(--serif);margin-top:10px">${giftTitle(g, svc)} for ${g.recipient.name}</div>
        ${g.status !== 'cancelled' && html`<div class="steps">${order.map((k, i) => html`<div class=${'step' + (i < idx || g.status === 'delivered' ? ' done' : i === idx ? ' cur' : '')}><div class="sd">${i < idx || g.status === 'delivered' ? html`<${Icon} n="check"/>` : i + 1}</div>${labels[k]}</div>`)}</div>`}
        ${g.status === 'cancelled' && html`<p class="small muted" style="margin-top:12px">${g.refundDue ? 'Cancelled. Your payment will be refunded.' : 'Cancelled.'}</p>`}
        ${g.tracking && html`<p class="small" style="margin-top:12px">Courier tracking <b class="mono">${g.tracking}</b></p>`}
      </div>
      <section class="sec"><div class="sec-h"><h3>Details</h3></div><div class="card">
        <div class="kv"><span>Reference</span><b class="mono">${g.ref}</b></div>
        <div class="kv"><span>Piece</span><b>${it ? `${it.label} ${it.metal}` : g.item}, ${g.shape}</b></div>
        <div class="kv"><span>Design</span><b>${(DESIGNS.find(x => x[0] === g.design) || DESIGNS[0])[1]}</b></div>
        ${g.engraving && html`<div class="kv"><span>Engraving</span><b>“${g.engraving}”</b></div>`}
        ${g.message && html`<div class="kv"><span>Card</span><b style="text-align:right;font-weight:500">${g.message}</b></div>`}
        <div class="kv"><span>Deliver to</span><b style="text-align:right">${g.recipient.name}, ${g.recipient.address}, ${g.recipient.city}</b></div>
        <div class="kv"><span>Deliver by</span><b>${dayName(g.deliverBy)}</b></div>
        <div class="kv"><span>Metal</span><b>${fmt(g.metal_pkr)}</b></div>
        <div class="kv"><span>Making</span><b>${fmt(g.making_pkr)}</b></div>
        ${g.packaging_pkr > 0 && html`<div class="kv"><span>Velvet box</span><b>${fmt(g.packaging_pkr)}</b></div>`}
        <div class="kv"><span>Insured delivery</span><b>${fmt(g.delivery_pkr)}</b></div>
        <div class="kv total"><span>Total paid</span><b>${fmt(g.total)}</b></div>
      </div></section>
      ${(g.status === 'placed' || g.status === 'pending_payment') && html`<div class="pad" style="margin-top:24px"><button class="btn btn-danger" onClick=${cancel}>Cancel order</button>
        <p class="hint" style="text-align:center">You can cancel until the refinery starts making it.</p></div>`}
      ${['placed', 'in_production', 'dispatched'].includes(g.status) && html`<${Demo} title="Refinery and courier" body="In the real system PGBX operations updates this in the admin panel.">
        <button class="btn btn-secondary btn-sm" style="width:100%" onClick=${() => A.demoGift(g.id)}>${{ placed: 'Start making it', in_production: 'Hand to the courier', dispatched: 'Mark delivered' }[g.status]}</button></${Demo}>`}
    </div>
  </div>`;
}

export { SVC_SAMPLE, LINK_NAMES, KARATS_ALL, ymd, dayName, pkDay, pkTime, slotName, giftPrice, ServicesScreen, WorthScreen, AppraisalBook, AppraisalDetail, GiftNew, GiftDetail };
