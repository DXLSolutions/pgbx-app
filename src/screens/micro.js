// $1 gold: buy one dollar at a time, sell any amount held.
import { html, useMemo, useState } from '../../vendor/htm-preact-standalone-3.1.1.module.js';
import { DAY_LIMIT, RATE_CHAT, TOLA } from '../config.js';
import { rateOf } from '../data/rates.js';
import { LIVE } from '../env.js';
import { dt, fmt, ibanValid, rel, uid } from '../lib/format.js';
import { RateNotice } from './chat.js';
import { KycCta } from './rates.js';
import { Empty, Notice, StaleBanner, TopBar } from '../ui/components.js';
import { Icon } from '../ui/icons.js';
import { ACT, Keep, minuteOf } from '../ui/render.js';

/* ============================================================
   $1 gold: buy one dollar at a time, sell any amount held. Every transaction has its own ID; PGBX clubs everyone's
   transactions into 1-tola lots and keeps the list of IDs in each lot.
   ============================================================ */
const fmtG = g => (Number(g) || 0).toFixed(4) + ' g';
const MICRO_STATUS = { credited: ['success', 'In your gold'], pending_payment: ['warning', 'Awaiting payment'], expired: ['', 'Not paid'], refund_due: ['danger', 'Refund due'],
  pending_payout: ['warning', 'Payment on its way'], paid_out: ['success', 'Paid to your bank'] };
// Today's $1 price: from the server in production; from the live rates (or a sample dollar rate) in the demo
function microQuote(S) {
  if (LIVE) return S.microQuote || {};
  const usdPkr = (S.rates.usdPkr && S.rates.usdPkr.rate) || 280;
  const r = rateOf(S.rates, 'gold'), unitPkr = Math.round(usdPkr);
  return { usd: 1, usdPkr, unitPkr, buyGram: r.buyGram, sellGram: r.sellGram, gramsPerUnit: Math.round(unitPkr / r.buyGram * 1e6) / 1e6,
    unitsPerTola: Math.ceil(TOLA / (unitPkr / r.buyGram)), maxUnits: 100, minSellGrams: 0.001, fresh: !S.stale };
}
function MicroScreen({ S, A }) {
  const q = microQuote(S);
  const [units0, setUnits] = useState(1);
  const m = S.micro || { grams: 0, txns: [] };
  const max = q.maxUnits || 100;
  const units = Math.min(units0, max);
  // One request key per purchase: a retry after a lost answer can't buy twice; a new amount or a finished purchase gets a new key
  const key = useMemo(() => 'K' + uid() + uid(), [units, m.txns.length]);
  const value = Math.floor(m.grams * (q.sellGram || 0));
  const total = (q.unitPkr || 0) * units;
  const ready = q.unitPkr && q.fresh && !S.stale && !S.offline;
  const left = Math.max(0, DAY_LIMIT - S.spentToday);
  const over = total > left;
  return html`<div class="page has-actions">
    <${TopBar} title="$1 gold" onBack=${A.back} />
    <div class="scroll">
      <div class="brand-card on-dark" style="margin-top:8px">
        <div class="bc-label">Your $1 gold</div>
        <div class="bc-value">${fmtG(m.grams)}</div>
        <div class="bc-split"><div><span class="bc-label">Worth at today’s sell price</span><b>${fmt(value)}</b></div>
          <div><span class="bc-label">Transactions</span><b>${m.txns.filter(t => t.side === 'buy' && t.status === 'credited').length} bought · ${m.txns.filter(t => t.side === 'sell').length} sold</b></div></div>
      </div>
      ${S.stale && html`<${StaleBanner} S=${S}/>`}
      ${LIVE && !S.stale && !q.unitPkr && html`<div class="pad" style="margin-top:12px"><${Notice} kind="warning" title="Today’s $1 price didn’t load">Check your connection. <button class="linkbtn sm" onClick=${A.microQuote}>Try again</button></${Notice}></div>`}
      <section class="sec"><div class="sec-h"><h3>Buy</h3>${q.usdPkr && html`<span class="aside">$1 = ${fmt(q.unitPkr)} · USD/PKR ${Number(q.usdPkr).toFixed(2)}</span>`}</div>
        <div class="card">
          <div class="small muted">Each dollar is a separate transaction with its own ID. ${q.gramsPerUnit ? `$1 buys ${fmtG(q.gramsPerUnit)} of 24K gold now; about ${q.unitsPerTola.toLocaleString('en-US')} make a tola.` : ''}</div>
          <div class="between" style="margin-top:14px">
            <div class="stepper" role="group" aria-label="Dollars of gold">
              <button aria-label="One dollar less" disabled=${units <= 1} onClick=${() => setUnits(Math.max(1, units - 1))}><${Icon} n="minus" c="sm"/></button>
              <output aria-live="polite">$${units}</output>
              <button aria-label="One dollar more" disabled=${units >= max} onClick=${() => setUnits(Math.min(max, units + 1))}><${Icon} n="plus" c="sm"/></button>
            </div>
            <div style="text-align:right"><b>${q.unitPkr ? fmt(total) : 'Rs —'}</b><div class="small muted">${fmtG((q.gramsPerUnit || 0) * units)}</div></div>
          </div>
          <div class="chips" style="margin-top:12px">${[1, 5, 10, 25, 50].filter(n => n <= max).map(n => html`<button class=${'chipb' + (units === n ? ' on' : '')} onClick=${() => setUnits(n)}>$${n}</button>`)}</div>
          ${over && !S.guest && html`<div class="hint err">You can buy up to ${fmt(left)} more today.</div>`}
        </div>
      </section>
      <${KycCta} S=${S} A=${A} />
      <${RateNotice} S=${S} A=${A} />
      ${m.grams > 0 && html`<div class="pad" style="margin-top:12px"><button class="btn btn-secondary" style="width:100%" onClick=${() => A.push({ name: 'micro-sell' })}><${Icon} n="scale" c="sm"/> Sell gold</button></div>`}
      <section class="sec"><div class="sec-h"><h3>Transactions</h3>${m.txns.length > 0 && html`<span class="aside">Tap one to see its tola lot</span>`}</div>
        ${m.txns.length === 0 ? html`<${Empty} icon="gem" title="No transactions yet" body="Every $1 you buy and every sale appears here with its transaction ID." />`
          : html`<${Keep} deps=${[m.txns, minuteOf(S.now)]} render=${() => html`<div class="group">${m.txns.slice(0, 100).map(t => html`<button class="row" onClick=${() => ACT.push({ name: 'micro-txn', ref: t.ref })}>
            <span class=${'ri' + (t.side === 'buy' ? ' gold' : '')}><${Icon} n=${t.side === 'buy' ? 'plus' : 'minus'} c="sm"/></span>
            <div class="rt"><b class="mono" style="font-size:13px">${t.ref}</b><span>${t.side === 'buy' ? 'Bought' : 'Sold'} ${fmtG(t.grams)} · ${fmt(t.amount)} · ${rel(t.ts, S.now)}</span></div>
            <span class=${'tag ' + (MICRO_STATUS[t.status] || ['', ''])[0]}>${(MICRO_STATUS[t.status] || ['', t.status])[1]}</span></button>`)}</div>`} />`}
        ${m.txns.length > 100 && html`<p class="foot">Showing your latest 100 transactions. The full list is in your statement from PGBX.</p>`}
      </section>
      <p class="foot">Your gold is pooled with other customers’ in whole 1-tola bars PGBX buys and holds; each bar’s record lists every transaction ID in it. ${LIVE ? '' : 'Demo: transactions are simulated on this phone.'}</p>
    </div>
    <div class="actionbar"><button class="btn btn-primary" disabled=${!S.guest && (!ready || over || S.paying)} onClick=${() => (RATE_CHAT && !S.guest ? A.rateChat('buy_micro', { units }, total) : A.microBuy(units, key))}>${S.guest ? 'Log in to buy' : RATE_CHAT ? `Get final rate for $${units} of gold` : `Buy $${units} of gold · ${fmt(total)}`}</button></div>
  </div>`;
}
function MicroSell({ S, A }) {
  const q = microQuote(S); const m = S.micro || { grams: 0 };
  const [g, setG] = useState('');
  const [iban, setIban] = useState(S.lastIban || '');
  const grams = Number(g) || 0;
  const amount = Math.floor(grams * (q.sellGram || 0));
  const cleanIban = iban.replace(/\s/g, '').toUpperCase();
  const ibanOk = ibanValid(cleanIban);
  const key = useMemo(() => 'S' + uid() + uid(), [g, cleanIban, m.txns && m.txns.length]);
  const tooMuch = grams > m.grams + 1e-9, tooSmall = g !== '' && grams < (q.minSellGrams || 0.001);
  const ok = grams > 0 && !tooMuch && !tooSmall && ibanOk && amount >= 1 && q.fresh && !S.stale && !S.offline && !S.paying;
  const go = RATE_CHAT ? () => { A.set({ lastIban: cleanIban }); A.rateChat('sell_micro', { grams: Math.round(grams * 1e6) / 1e6 }, amount); } : () => A.confirm({ title: `Sell ${fmtG(grams)} for ${fmt(amount)}?`, body: `PGBX pays ${fmt(amount)} to the account ending ${cleanIban.slice(-4)}. The price is today’s sell price of ${fmt(q.sellGram)} per gram.`,
    confirm: 'Sell', onConfirm: () => A.microSell(Math.round(grams * 1e6) / 1e6, cleanIban, key, amount) });
  return html`<div class="page has-actions">
    <${TopBar} title="Sell gold" onBack=${A.back} />
    <div class="scroll"><div class="pad">
      <p class="muted">You have <b>${fmtG(m.grams)}</b>. Sell any amount; the sale gets its own transaction ID.</p>
      <label class="field"><span class="lbl">Grams to sell</span>
        <input class=${'inp' + (tooMuch || tooSmall ? ' bad' : '')} inputmode="decimal" placeholder="0.0000" value=${g}
          onInput=${e => setG(e.target.value.replace(/,/g, '.').replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').slice(0, 10))} /></label>
      <div class="chips" style="margin-top:8px">${[[0.25, '¼'], [0.5, '½'], [1, 'All']].map(([f, l]) => html`<button class="chipb" onClick=${() => setG(String(Math.floor(m.grams * f * 1e6) / 1e6))}>${l}</button>`)}</div>
      ${tooMuch && html`<div class="hint err">That’s more than you have.</div>`}
      ${tooSmall && html`<div class="hint err">The smallest sale is ${q.minSellGrams || 0.001} g.</div>`}
      <div class="card" style="margin-top:16px"><div class="between"><span class="muted">You receive${RATE_CHAT ? ' (indicative)' : ''}</span><b style="font-size:20px;white-space:nowrap">${fmt(amount)}</b></div>
        <div class="small muted" style="margin-top:4px">At ${q.sellGram ? fmt(q.sellGram) : '—'} per gram, today’s PGBX sell price</div></div>
      <label class="field"><span class="lbl">Pay to (your bank IBAN)</span>
        <input class=${'inp mono' + (iban && !ibanOk ? ' bad' : '')} autocapitalize="characters" autocorrect="off" autocomplete="off" spellcheck=${false} placeholder="PK36 SCBL 0000 0011 2345 6702" value=${iban} onInput=${e => setIban(e.target.value.slice(0, 34))} /></label>
      ${iban && !ibanOk && html`<div class="hint err">${/^PK\d{2}[A-Z]{4}[0-9A-Z]{16}$/.test(cleanIban) ? 'That IBAN isn’t valid. Check it against your bank details.' : 'An IBAN is 24 characters and starts with PK.'}</div>`}
      <p class="foot" style="padding:0">The account must be in your name. PGBX sends the payment by bank transfer, usually the same working day.</p>
    </div><${RateNotice} S=${S} A=${A} /></div>
    <div class="actionbar"><button class="btn btn-primary" disabled=${!ok} onClick=${go}>${S.paying ? 'Selling…' : RATE_CHAT ? 'Get final rate via chat' : amount ? `Sell for ${fmt(amount)}` : 'Sell'}</button></div>
  </div>`;
}

function MicroTxn({ S, A, ref_ }) {
  const t = ((S.micro && S.micro.txns) || []).find(x => x.ref === ref_);
  if (!t) return html`<div class="page"><${TopBar} title="Transaction" onBack=${A.back} /><div class="scroll"><${Empty} icon="gem" title="Transaction not found" body="It may still be loading. Try again in a moment." /></div></div>`;
  const [tone, label] = MICRO_STATUS[t.status] || ['', t.status];
  const copy = () => { try { navigator.clipboard.writeText(t.ref).then(() => A.toast('Transaction ID copied'), () => A.toast('Couldn’t copy. Press and hold the ID to copy it.')); } catch (e) { } };
  return html`<div class="page">
    <${TopBar} title=${t.side === 'buy' ? 'Gold bought' : 'Gold sold'} onBack=${A.back} />
    <div class="scroll"><div class="pad">
      <div class="card" style="text-align:center;padding:20px 16px">
        <span class=${'tag ' + tone}>${label}</span>
        <div class="small muted" style="margin-top:12px">Transaction ID</div>
        <div class="mono" style="font-size:18px;font-weight:600;margin-top:4px;overflow-wrap:anywhere">${t.ref}</div>
        <button class="btn btn-tertiary btn-sm" style="margin-top:8px" onClick=${copy}><${Icon} n="share" c="sm"/> Copy ID</button>
      </div>
      <div class="card" style="margin-top:12px">
        <div class="kv"><span>${t.side === 'buy' ? 'Gold bought' : 'Gold sold'}</span><b>${fmtG(t.grams)}</b></div>
        <div class="kv"><span>${t.side === 'buy' ? 'Paid' : 'You receive'}</span><b>${fmt(t.amount)}${t.usd ? ` ($${t.usd})` : ''}</b></div>
        <div class="kv"><span>Price per gram</span><b>${fmt(t.price)}</b></div>
        <div class="kv"><span>When</span><b>${dt(t.ts)}</b></div>
        ${t.orderRef && html`<div class="kv"><span>Payment</span><b class="mono" style="font-size:12px">${t.orderRef}</b></div>`}
        ${t.payoutTo && html`<div class="kv"><span>Paid to</span><b>${t.payoutTo}</b></div>`}
      </div>
      <section class="sec" style="padding:0"><div class="sec-h" style="padding:0"><h3>Tola lot</h3></div>
        ${t.lots && t.lots.length ? html`<div class="group">${t.lots.map(l => html`<div class="row"><span class="ri gold"><${Icon} n="box" c="sm"/></span>
            <div class="rt"><b class="mono" style="font-size:13px">${l.ref}</b><span>${fmtG(l.grams)} of this transaction · ${l.status === 'filling' ? 'lot still filling' : l.status === 'full' ? 'lot complete: 1 tola' : 'tola bar ' + (t.side === 'buy' ? 'bought' : 'sold')}</span></div></div>`)}</div>
          <p class="foot" style="padding:0">${t.side === 'buy' ? 'PGBX clubs paid $1 transactions from all customers into 1-tola lots and buys a tola bar for each full lot.' : 'Sales are clubbed into 1-tola lots the same way.'}${t.lots.length > 1 ? ' This one crossed the end of a lot, so it is split between two.' : ''}</p>`
          : html`<p class="small muted">${t.status === 'pending_payment' ? 'Added to a lot once your payment is confirmed.' : 'Not part of a lot (not paid).'}</p>`}
      </section>
    </div></div>
  </div>`;
}

export { fmtG, microQuote, MicroScreen, MicroSell, MicroTxn };
