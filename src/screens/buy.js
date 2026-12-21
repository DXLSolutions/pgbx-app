// Buying bars: the product list, product, cart, payment, processing and receipt.
import { html, useEffect, useRef, useState } from '../../vendor/htm-preact-standalone-3.1.1.module.js';
import { DAY_LIMIT, LOCK_S, MAX_UNITS, RATE_CHAT, WA_PAY, payLabel } from '../config.js';
import { P, PRODUCTS, metalName, pname } from '../data/catalog.js';
import { priceOf, rateOf } from '../data/rates.js';
import { LIVE } from '../env.js';
import { buzz, dt, fmt, fmtW } from '../lib/format.js';
import { RateNotice } from './chat.js';
import { fmtG, microQuote } from './micro.js';
import { KycCta } from './rates.js';
import { Ingot, Odo, dotClass } from '../ui/brand.js';
import { ActionBar, CartButton, Demo, Empty, LimitBar, Notice, Radio, Seg, StaleBanner, Switch, TabHead, Tbc, Thumb, TopBar, linesText, linesTotal, linesUnits } from '../ui/components.js';
import { Icon, PATHS } from '../ui/icons.js';

/* ============================================================
   Buy
   ============================================================ */
function BuyList({ S, A }) {
  const metal = S.buyMetal;
  const list = PRODUCTS.filter(p => p.metal === metal);
  const r = rateOf(S.rates, metal);
  return html`<div class="scroll">
    <${TabHead} title="Buy" sub="Whole bars only, 999.0 purity" right=${!S.guest && html`<${CartButton} S=${S} A=${A} />`} />
    <div class="pad" style="margin-top:16px"><${Seg} label="Metal" items=${[['gold', 'Gold'], ['silver', 'Silver']]} value=${metal} onChange=${v => A.set({ buyMetal: v })} /></div>
    <div class="pad small muted" style="margin-top:12px;display:flex;align-items:center;gap:8px"><span class=${dotClass(S.rates, S.stale)}></span>${metalName(metal)} ${fmt(r.buyTola)} per tola · ${fmt(r.buyGram)} per gram</div>
    ${S.stale && html`<${StaleBanner} S=${S}/>`}
    <${KycCta} S=${S} A=${A} />
    <${RateNotice} S=${S} A=${A} />
    ${metal === 'gold' && (q => html`<button class="card micro-cta" onClick=${() => A.openMicro()}>
      <span class="ri gold"><${Icon} n="gem" c="sm"/></span>
      <div class="rt"><b>Buy gold one dollar at a time</b><span>${q.unitPkr ? `$1 = ${fmt(q.unitPkr)} · ${fmtG(q.gramsPerUnit)} of gold today` : 'Start with $1. Sell any amount, any time.'}</span></div>
      <${Icon} n="chev" c="sm chev"/></button>`)(microQuote(S))}
    <div class="group inset-thumb" style="margin-top:16px" key=${metal}>
      ${list.map((p, i) => html`<button class="row" onClick=${() => A.openProduct(p.id)}>
        <${Thumb} p=${p} shine=${0.9 + i * 0.22} />
        <div class="rt"><b>${p.label}</b><span>${metalName(p.metal)} · ${p.metal === 'silver' ? fmtW(p.grams) : '999.0'}</span></div>
        <div class="rv"><b>${fmt(priceOf(p, S.rates))}</b><${Icon} n="chev" c="sm chev"/></div>
      </button>`)}
    </div>
    <p class="foot">Prices include the PGBX premium${LIVE ? '' : ' (sample values)'}. You can mix gold and silver in one order. Larger bars are sold at PGBX offline only.</p>
  </div>`;
}

// Price lock shown on product, cart and payment (60 s, then refreshed to the latest rate)
const LockLine = ({ S }) => {
  const remain = S.lock ? Math.min(LOCK_S, Math.max(0, Math.ceil((S.lock.expiresAt - S.now) / 1000))) : LOCK_S;
  // Production: until the server has locked the price, say so instead of counting down
  if (LIVE && (!S.lock || S.lock.pending)) return html`<div><div class="lockline" role="status"><span class="spin dark" aria-hidden="true"></span><span>Locking today’s price…</span></div></div>`;
  return html`<div>
    <div class="lockline" role="timer" aria-live="off"><${Icon} n="lock" c="xs"/><span>Price locked for <b style="color:var(--text)">${remain}s</b>, then updated to the latest rate</span></div>
    <div class=${'lockbar' + (remain <= 10 ? ' low' : '')}><i style=${{ transform: `scaleX(${remain / LOCK_S})` }}></i></div>
  </div>`;
};

function ProductScreen({ S, A, pid }) {
  const p = P[pid]; const unit = S.lock && S.lock.prices[pid];
  const total = (unit || 0) * S.qty;
  return html`<div class="page has-actions">
    <${TopBar} title=${pname(p)} onBack=${A.back} right=${html`<${CartButton} S=${S} A=${A} />`} />
    <div class="scroll">
      <div class=${'p-hero' + (p.metal === 'silver' ? ' silver' : '')}>
        <span class="shadow" aria-hidden="true"></span>
        <span class="bar"><span class="shine" style="border-radius:12px"><${Ingot} metal=${p.metal} w=${168} label=${p.short} /></span></span>
      </div>
      <div class="specs">
        <div><span>Metal</span><b>${metalName(p.metal)}</b></div>
        <div><span>Weight</span><b>${p.metal === 'silver' ? p.label : fmtW(p.grams)}</b></div>
        <div><span>Purity</span><b>999.0</b></div>
      </div>
      ${S.stale && html`<${StaleBanner} S=${S}/>`}
      <div class="card" style="margin-top:12px">
        <div class="between"><span class="muted">Price per bar</span><b style="font-size:17px">${unit ? html`<${Odo} value=${unit} flash=${S.lock.expiresAt} />` : '—'}</b></div>
        ${!RATE_CHAT && html`<div style="margin-top:12px"><${LockLine} S=${S} /></div>`}
        <div class="between" style="margin-top:16px;padding-top:16px;border-top:1px solid var(--border)">
          <div><b style="display:block">Quantity</b><span class="small muted">Up to ${MAX_UNITS} per order</span></div>
          <div class="stepper" role="group" aria-label="Quantity">
            <button disabled=${S.qty <= 1} onClick=${() => A.set({ qty: Math.max(1, S.qty - 1) })} aria-label="Decrease quantity"><${Icon} n="minus" c="sm"/></button>
            <output aria-live="polite"><span key=${S.qty}>${S.qty}</span></output>
            <button disabled=${S.qty >= MAX_UNITS} onClick=${() => A.set({ qty: Math.min(MAX_UNITS, S.qty + 1) })} aria-label="Increase quantity"><${Icon} n="plus" c="sm"/></button>
          </div>
        </div>
      </div>
      <${RateNotice} S=${S} A=${A} />
      <p class="foot">Each bar is backed one-to-one by metal held by PGBX. Collect it at a dealer whenever you like.</p>
    </div>
    <${ActionBar} label=${`Total for ${S.qty} bar${S.qty > 1 ? 's' : ''}${RATE_CHAT ? ' (indicative)' : ''}`} amount=${html`<${Odo} value=${total} />`}>
      <div class="ab-btns">
        <button class="btn btn-secondary" disabled=${S.stale} onClick=${() => A.addToCart(pid, S.qty)}>Add to cart</button>
        <button class="btn btn-primary" disabled=${S.stale} onClick=${() => A.checkout('now')}>${RATE_CHAT ? 'Get final rate' : 'Buy now'}</button>
      </div>
    </${ActionBar}>
  </div>`;
}

/* ---------- FR-B8 cart: gold and silver in one order ---------- */
function CartScreen({ S, A }) {
  const lines = S.cart; const prices = (S.lock && S.lock.prices) || {};
  const total = linesTotal(lines, prices); const units = linesUnits(lines);
  const over = S.spentToday + total > DAY_LIMIT;
  if (lines.length === 0) return html`<div class="page">
    <${TopBar} title="Cart" onBack=${A.back} />
    <div class="scroll"><${Empty} icon="cart" title="Your cart is empty" body="Add gold and silver bars to buy them together in one payment." action="Browse products" onAction=${() => A.tab('buy')} /></div>
  </div>`;
  return html`<div class="page has-actions">
    <${TopBar} title="Cart" onBack=${A.back} />
    <div class="scroll">
      ${RATE_CHAT ? html`<${RateNotice} S=${S} A=${A} />` : html`<div class="pad"><${LockLine} S=${S} /></div>`}
      <div class="group" style="margin-top:16px">
        ${lines.map(l => { const p = P[l.pid]; return html`<div class="row" key=${l.pid} style="align-items:flex-start">
          <${Thumb} p=${p} />
          <div class="rt"><b>${pname(p)}</b><span>${fmt(prices[l.pid] || 0)} each</span>
            <div class="stepper" role="group" aria-label=${`Quantity of ${pname(p)}`} style="margin-top:8px">
              <button disabled=${l.units <= 1} onClick=${() => A.cartUnits(l.pid, l.units - 1)} aria-label="Decrease quantity"><${Icon} n="minus" c="sm"/></button>
              <output aria-live="polite"><span key=${l.units}>${l.units}</span></output>
              <button disabled=${units >= MAX_UNITS} onClick=${() => A.cartUnits(l.pid, l.units + 1)} aria-label="Increase quantity"><${Icon} n="plus" c="sm"/></button>
            </div></div>
          <div style="text-align:right"><b>${fmt((prices[l.pid] || 0) * l.units)}</b>
            <button class="iconbtn" style="margin:4px -10px 0 auto;color:var(--text-2)" onClick=${() => A.removeLine(l.pid)} aria-label=${`Remove ${pname(p)}`}><${Icon} n="trash" c="sm"/></button></div>
        </div>`; })}
      </div>
      <${LimitBar} S=${S} add=${total} />
      ${over && html`<${Notice} kind="warning" title="Over today’s limit">You can buy up to ${fmt(Math.max(0, DAY_LIMIT - S.spentToday))} more today. Remove a bar to continue.</${Notice}>`}
      ${S.stale && html`<${StaleBanner} S=${S}/>`}
    </div>
    <${ActionBar} label=${`${units} bar${units > 1 ? 's' : ''} · ${new Set(lines.map(l => P[l.pid].metal)).size > 1 ? 'gold and silver' : metalName(P[lines[0].pid].metal).toLowerCase()}`} amount=${html`<${Odo} value=${total} />`}>
      <button class="btn btn-primary" disabled=${S.stale || over || units > MAX_UNITS} onClick=${() => A.checkout('cart')}>${RATE_CHAT ? html`<${Icon} n="chat" c="sm"/> Get final rate via chat` : 'Continue to payment'}</button>
    </${ActionBar}>
  </div>`;
}

const METHODS = [
  { id: 'bank', icon: 'bank', name: 'Bank transfer', sub: 'Pay instantly from your bank app' },
  { id: 'card', icon: 'card', name: 'Debit or credit card', sub: 'Card details are never stored in the app' },
  { id: 'mwallet', icon: 'phone', name: 'Mobile wallet', sub: 'Pay from your mobile wallet' },
];
function PayMethods({ S, A }) {
  if (WA_PAY) return html`<${Notice} kind="plain" icon="wa" title="Pay PGBX staff on WhatsApp">Tapping Pay opens WhatsApp with your reference and amount. PGBX staff send you the bank or wallet details, and once your payment arrives they confirm it and it shows in your account.</${Notice}>`;
  return html`<div class="group inset" role="radiogroup" aria-label="Payment method">
    ${METHODS.map(m => html`<button class="row" onClick=${() => A.set({ method: m.id })} role="radio" aria-checked=${S.method === m.id}><span class="ri"><${Icon} n=${m.icon} c="sm"/></span><div class="rt"><b>${m.name}</b><span>${m.sub}</span></div><${Radio} on=${S.method === m.id} /></button>`)}
  </div>`;
}
function PayScreen({ S, A }) {
  const lines = S.checkout; const prices = S.lock.prices;
  const total = linesTotal(lines, prices);
  const over = S.spentToday + total > DAY_LIMIT;
  const conf = S.lock.confirmed, left = conf ? Math.max(0, Math.ceil((S.lock.expiresAt - S.now) / 1000)) : 1;
  return html`<div class="page has-actions">
    <${TopBar} title="Payment" onBack=${A.back} />
    <div class="scroll">
      <div class="sec-h"><h3>Order</h3></div>
      <div class="card">
        ${lines.map(l => { const p = P[l.pid]; return html`<div class="kv"><span>${l.units} × ${pname(p)}</span><b>${fmt(prices[l.pid] * l.units)}</b></div>`; })}
        <div class="kv total"><span>Total</span><b><${Odo} value=${total} /></b></div>
        <div style="margin-top:12px">${conf ? html`<div class="lockline" role="timer" aria-live="off"><${Icon} n="lock" c="xs"/><span>${left ? html`Confirmed rate valid for <b style="color:var(--text)">${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}</b>` : 'The confirmed rate has expired. Ask in the chat for a new one.'}</span></div>` : html`<${LockLine} S=${S} />`}</div>
      </div>
      ${conf && html`<${RateNotice} S=${S} A=${A} confirmed=${conf} />`}
      <section class="sec">
        <div class="sec-h"><h3>Pay with</h3></div>
        <${PayMethods} S=${S} A=${A} />
      </section>
      <${Notice} kind="plain" icon="shield">Metal is added to your wallet as soon as PGBX confirms your payment. If anything goes wrong, PGBX completes the order or refunds you.</${Notice}>
      ${S.offline && html`<${Notice} kind="warning" icon="wifiOff" title="You’re offline">Connect to the internet to pay. Your order is kept on this screen.</${Notice}>`}
      ${over && html`<${Notice} kind="warning" title="Over today’s limit">This order would take you over today’s limit of ${fmt(DAY_LIMIT)}.</${Notice}>`}
      ${S.stale && html`<${StaleBanner} S=${S}/>`}
      <${Demo} title="Simulate a problem">
        <button class="row" onClick=${() => A.set({ simCreditFail: !S.simCreditFail })} role="switch" aria-checked=${S.simCreditFail}>
          <div class="rt"><b>Payment succeeds, crediting fails</b><span>Shows retries and hand-off to PGBX operations</span></div><${Switch} on=${S.simCreditFail} />
        </button>
      </${Demo}>
    </div>
    <${ActionBar}>
      <button class="btn btn-primary" disabled=${(S.stale && !conf) || S.paying || over || S.offline || S.lock.pending || !left} onClick=${A.pay}>${S.paying ? html`<span class="spin"></span> Processing` : S.lock.pending ? html`<span class="spin"></span> Getting the latest price` : html`<${Icon} n="lock" c="sm"/> ${payLabel(fmt(total))}`}</button>
    </${ActionBar}>
  </div>`;
}

function Processing({ fail, kind }) {
  const steps = kind === 'appraisal' ? [['ok', 'Payment confirmed'], ['ok', 'Booking your visit'], ['ok', 'Sending your confirmation']]
    : kind === 'gift' ? [['ok', 'Payment confirmed'], ['ok', 'Sending your design to the refinery'], ['ok', 'Issuing your receipt']]
    : kind === 'micro' ? [['ok', 'Payment confirmed'], ['ok', 'Adding gold to your account'], ['ok', 'Placing it in a tola lot']]
    : fail
    ? [['ok', 'Payment received'], ['bad', 'Couldn’t add the metal to your wallet'], ['ok', 'Retrying (1 of 3)'], ['ok', 'Retrying (2 of 3)'], ['ok', 'Retrying (3 of 3)'], ['flag', 'Passed to PGBX operations']]
    : [['ok', 'Payment confirmed'], ['ok', 'Adding metal to your wallet'], ['ok', 'Issuing your receipt']];
  const [n, setN] = useState(0);
  useEffect(() => { if (LIVE) return; const t = setInterval(() => setN(v => Math.min(v + 1, steps.length - 1)), fail ? 800 : 550); return () => clearInterval(t); }, []);
  // Production: no made-up progress. The next screen shows what the server says happened.
  if (LIVE) return html`<div class="center-screen" role="status" aria-live="polite">
    <div class="spinner" aria-hidden="true"></div>
    <h2 style="margin-top:24px;font-size:22px">Processing your payment</h2>
    <p class="small muted" style="margin-top:4px">Please keep the app open.</p>
  </div>`;
  return html`<div class="center-screen" role="status" aria-live="polite">
    <div class="spinner" aria-hidden="true"></div>
    <h2 style="margin-top:24px;font-size:22px">${fail ? 'Processing your order' : 'Confirming your payment'}</h2>
    <p class="small muted" style="margin-top:4px">Please keep the app open.</p>
    <div class="proc-steps">
      ${steps.slice(0, n + 1).map(([k, t]) => html`<div><span style=${{ color: k === 'bad' ? 'var(--danger)' : k === 'flag' ? 'var(--warning)' : 'var(--success)', display: 'flex' }}><${Icon} n=${k === 'bad' ? 'x' : k === 'flag' ? 'flag' : 'check'} c="sm"/></span>${t}</div>`)}
    </div>
  </div>`;
}

function Receipt({ S, A, oid, showBack }) {
  const o = S.orders.find(x => x.id === oid);
  // straight after paying (not when opened from the inbox), the phone confirms the moment the metal is credited, once
  const felt = useRef(false), credited = !!o && o.status === 'credited';
  useEffect(() => { if (credited && !showBack && !felt.current) { felt.current = true; buzz('success'); } }, [credited]);
  if (!o) return html`<div class="page"><${TopBar} title="Receipt" onBack=${A.back} /><div class="scroll"><${Empty} icon="receipt" title="Receipt not found" body="It may still be loading. Pull to refresh your wallet or try again in a moment." /></div></div>`;
  // credited | flagged (with operations) | pending (waiting for the payment) | refunded | failed | expired
  const flagged = o.status === 'flagged' || o.status === 'pending';
  const ended = ['refunded', 'failed', 'expired'].includes(o.status);
  const paid = o.status === 'credited' || o.status === 'flagged';
  const HEAD = { pending: ['Waiting for your payment', WA_PAY ? 'Your order is reserved while you pay PGBX staff on WhatsApp. The metal is added as soon as they confirm your payment.' : 'Your order is reserved while you complete the payment. The metal is added as soon as PGBX receives it.'],
    refunded: ['Order refunded', 'PGBX refunded this order to your payment method.'], failed: ['Payment didn’t go through', 'No money was taken. You can try again from the product.'],
    expired: ['Order expired', 'The payment wasn’t completed in time, so the order was cancelled.'] };
  const share = async () => {
    const text = `PGBX receipt ${o.receipt}: ${linesText(o.lines)}, ${fmt(o.total)}, ${dt(o.ts)}`;
    try { if (navigator.share) await navigator.share({ title: 'PGBX receipt', text }); else { await navigator.clipboard.writeText(text); A.toast('Receipt details copied'); } } catch (e) { }
  };
  const body = html`
    <div class="result">
      <div class=${'mark' + (flagged || ended ? ' warning' : '')}>${flagged || ended
        ? html`<${Icon} n="clock"/>`
        : html`<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${PATHS.check} pathLength="1"/></svg>`}</div>
      <h1>${HEAD[o.status] ? HEAD[o.status][0] : flagged ? 'Payment received' : 'Payment confirmed'}</h1>
      <p>${HEAD[o.status] ? HEAD[o.status][1] : flagged ? 'We couldn’t add the metal to your wallet yet. PGBX operations will complete your order or refund you. Your money is safe.' : `${linesText(o.lines)} ${o.lines.length > 1 || o.lines[0].units > 1 ? 'are' : 'is'} now in your wallet.`}</p>
    </div>
    <div class="card" style="margin-top:24px">
      <div class="kv"><span>Receipt</span><b class="mono">${o.receipt}</b></div>
      ${o.lines.map(l => html`<div class="kv"><span>${l.units} × ${pname(P[l.pid])}</span><b>${fmt(l.unit * l.units)}</b></div>`)}
      <div class="kv"><span>Paid with</span><b>${(METHODS.find(m => m.id === o.method) || { name: o.method }).name}</b></div>
      <div class="kv"><span>Date</span><b>${dt(o.ts)}</b></div>
      <div class="kv"><span>Status</span><span class=${'tag ' + (ended ? 'neutral' : flagged ? 'warning' : 'success')}>${o.status === 'pending' ? 'Awaiting payment' : ended ? HEAD[o.status][0] : flagged ? 'With operations' : 'In your wallet'}</span></div>
      <div class="kv total"><span>${paid ? 'Total paid' : 'Total'}</span><b>${fmt(o.total)}</b></div>
      ${!LIVE && html`<div class="small muted" style="margin-top:8px">Tax and legal details: <${Tbc}/></div>`}
    </div>
    <div class="pad stack-btns" style="margin-top:24px">
      <button class="btn btn-primary" onClick=${() => A.tab('wallet')}>View wallet</button>
      ${paid && html`<button class="btn btn-secondary" onClick=${share}><${Icon} n="share" c="sm"/> Share receipt</button>`}
      ${!showBack && html`<button class="btn btn-tertiary" onClick=${() => A.tab('rates')}>Done</button>`}
    </div>`;
  return showBack ? html`<div class="page"><${TopBar} title="Receipt" onBack=${A.back} /><div class="scroll from-inbox">${body}</div></div>` : html`<div class="scroll">${body}</div>`;
}

export { BuyList, ProductScreen, CartScreen, METHODS, PayMethods, PayScreen, Processing, Receipt };
