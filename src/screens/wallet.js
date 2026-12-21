// The wallet and statements.
import * as Live from '../../live.js';
import { html, useMemo, useState } from '../../vendor/htm-preact-standalone-3.1.1.module.js';
import { TOLA } from '../config.js';
import { P, PRODUCTS, pname } from '../data/catalog.js';
import { rateOf } from '../data/rates.js';
import { LIVE } from '../env.js';
import { dt, fmt, fmtW, isoDay, maskCnic, rel } from '../lib/format.js';
import { fmtG } from './micro.js';
import { Odo, SHARIAH_APPROVED } from '../ui/brand.js';
import { Demo, Empty, Notice, TabHead, Tbc, Thumb, TopBar, linesText } from '../ui/components.js';
import { Icon } from '../ui/icons.js';
import { Keep, minuteOf, useGrowing } from '../ui/render.js';

/* ============================================================
   Wallet
   ============================================================ */
function WalletScreen({ S, A }) {
  const { holdings, reserved, walletValue: wv } = S;
  const held = PRODUCTS.filter(p => holdings[p.id] > 0);
  const history = useMemo(() => [...S.ledger].reverse(), [S.ledger]);
  const [shown, moreRows] = useGrowing(history);
  const pending = S.orders.filter(o => o.status === 'flagged');
  return html`<div class="scroll">
    <${TabHead} title="Wallet" sub="Every bar is backed one-to-one by metal PGBX holds" />
    ${LIVE && S.missing && S.missing.length > 0 && html`<div class="pad" style="margin-top:12px"><${Notice} kind="warning" title="Some of your account didn’t load">What’s shown may be incomplete. <button class="linkbtn sm" onClick=${A.sync}>Try again</button></${Notice}></div>`}
    <div class="brand-card on-dark" style="margin-top:16px">
      <div class="bc-label">Value at today’s sell price</div>
      <div class="bc-value"><${Odo} value=${wv.total} flash=${S.rates.tick} /></div>
      <div class="bc-split">
        <div><span class="bc-label">Gold</span><b>${fmtW(wv.goldG)}</b><small>${fmt(wv.gold)}</small></div>
        <div><span class="bc-label">Silver</span><b>${(wv.silverG / TOLA).toFixed(2)} tola</b><small>${fmt(wv.silver)}</small></div>
      </div>
    </div>
    <div class="qa">
      <button onClick=${() => A.tab('buy')}><${Icon} n="plus"/>Buy</button>
      <button onClick=${() => A.push({ name: 'collect' })}><${Icon} n="store"/>Collect</button>
      <button onClick=${() => A.push({ name: 'statement' })}><${Icon} n="doc"/>Statement</button>
    </div>

    ${pending.length > 0 && html`<section class="sec"><div class="sec-h"><h3>Being completed</h3></div>
      ${pending.map(o => html`<div class="card" style="margin-bottom:8px">
        <div class="between" style="align-items:flex-start"><b>${linesText(o.lines)}</b><span class="tag warning">With operations</span></div>
        <div class="small muted" style="margin-top:4px">Paid ${fmt(o.total)} · ${rel(o.ts, S.now)} · <span class="mono">${o.receipt}</span></div>
        <div class="small muted" style="margin-top:4px">This appears in your holdings once PGBX completes the order.</div>
      </div>`)}
      <${Demo} title="Operations" body="In the real system PGBX operations completes flagged orders.">
        ${pending.map(o => html`<button class="btn btn-secondary btn-sm" style="width:100%;margin-top:4px" onClick=${() => A.resolveOrder(o.id)}>Complete order ${o.receipt.slice(-6)}</button>`)}
      </${Demo}>
    </section>`}

    ${(S.micro.grams > 0 || S.micro.txns.length > 0) && html`<section class="sec"><div class="group"><button class="row" onClick=${() => A.openMicro()}>
      <span class="ri gold"><${Icon} n="gem" c="sm"/></span>
      <div class="rt"><b>$1 gold</b><span>${fmtG(S.micro.grams)} · in pooled 1-tola bars</span></div>
      <div class="rv"><b>${fmt(wv.micro)}</b><${Icon} n="chev" c="sm chev"/></div></button></div></section>`}
    <section class="sec">
      <div class="sec-h"><h3>Holdings</h3>${held.length > 0 && (n => html`<span class="aside">${n} bar${n === 1 ? '' : 's'}</span>`)(held.reduce((a, p) => a + holdings[p.id], 0))}</div>
      ${held.length === 0 ? html`<${Empty} icon="wallet" title="No holdings yet" body="Bars you buy appear here, backed by metal PGBX holds for you." action="Buy your first bar" onAction=${() => A.tab('buy')} />` :
        html`<div class="group inset-thumb">${held.map(p => html`<div class="row">
          <${Thumb} p=${p} />
          <div class="rt"><b>${holdings[p.id]} × ${pname(p)}</b><span>${fmtW(p.grams * holdings[p.id])}${reserved[p.id] ? html` · <span style="color:var(--gold-700)">${reserved[p.id]} reserved for collection</span>` : ''}</span></div>
          <div class="rv"><b>${fmt(holdings[p.id] * p.grams * rateOf(S.rates, p.metal).sellGram)}</b></div>
        </div>`)}</div>`}
    </section>

    <section class="sec">
      <div class="group"><button class="row" onClick=${() => A.push({ name: 'sell-bars' })}>
        <span class="ri"><${Icon} n="refresh" c="sm"/></span>
        <div class="rt"><b>Sell bars back to PGBX</b><span>At a rate PGBX support confirms in chat</span></div><${Icon} n="chev" c="sm chev"/>
      </button>
      ${(S.barSales || []).slice(0, 5).map(b => html`<div class="row">
        <span class="ri gold"><${Icon} n="bank" c="sm"/></span>
        <div class="rt"><b>Sold ${b.lines.map(l => `${l.units} × ${P[l.pid] ? pname(P[l.pid]) : l.pid}`).join(', ')}</b><span>${fmt(b.total)} · ${rel(b.ts, S.now)} · <span class="mono">${b.ref}</span></span></div>
        <span class=${'tag ' + (b.status === 'paid_out' ? 'success' : 'warning')}>${b.status === 'paid_out' ? 'Paid' : 'Payment on its way'}</span></div>`)}</div>
    </section>

    <section class="sec">
      <div class="sec-h"><h3>Activity</h3></div>
      ${!history.length && html`<p class="foot" style="margin-top:0">Purchases and collections appear here.</p>`}
      <${Keep} deps=${[shown, minuteOf(S.now)]} render=${() => html`<div class="group inset">
        ${shown.map(e => { const p = P[e.pid]; const kind = e.reason === 'purchase' ? 'plus' : e.reason === 'redemption' || e.reason === 'sale' ? 'minus' : 'open';
          const title = kind === 'plus' ? 'Bought' : e.reason === 'sale' ? 'Sold to PGBX' : e.reason === 'adjustment' ? 'Adjustment' : kind === 'minus' ? 'Collected' : 'Opening balance';
          return html`<div class="row" style="align-items:flex-start">
            <span class=${'ri' + (kind === 'minus' ? ' gold' : '')}><${Icon} n=${kind === 'minus' ? 'store' : kind === 'plus' ? 'buy' : 'box'} c="sm"/></span>
            <div class="rt"><b>${title} ${Math.abs(e.delta)} × ${pname(p)}</b>
              <span>${rel(e.ts, S.now)}${e.dealer ? ' · ' + e.dealer : ''}${e.price ? ' · ' + fmt(e.price) + ' each' : ''}</span>
              <span class="mono" style="font-size:12px">${e.ref}${e.reason === 'opening' ? ' · sample' : ''}</span>
              ${e.serials && html`<span>Serial ${e.serials.join(', ')}</span>`}</div>
            <b class=${e.delta > 0 ? 'up' : ''} style="font-size:15px;white-space:nowrap">${e.delta > 0 ? '+' : '−'}${Math.abs(e.delta)}</b>
          </div>`; })}
      </div>`} />${moreRows}
    </section>
    <p class="foot">Your balance is calculated from this activity record, which can’t be edited.</p>
  </div>`;
}

/* ---------- FR-W4 statement for a chosen period ---------- */
function holdingsAt(ledger, untilTs) { const h = {}; ledger.forEach(e => { if (e.ts < untilTs) h[e.pid] = (h[e.pid] || 0) + e.delta; }); return h; }
const holdText = h => PRODUCTS.filter(p => h[p.id] > 0).map(p => `${h[p.id]} × ${pname(p)}`).join(', ') || 'None';
function statementData(S, from, to) {
  const a = Date.parse(from + 'T00:00:00'), b = Date.parse(to + 'T23:59:59.999');
  return { a, b, opening: holdingsAt(S.ledger, a), closing: holdingsAt(S.ledger, b + 1), entries: S.ledger.filter(e => e.ts >= a && e.ts <= b),
    // $1 gold: paid purchases and sales in the period, and today's balance (it counts towards the wallet total)
    micro: ((S.micro && S.micro.txns) || []).filter(t => t.ts >= a && t.ts <= b && ['credited', 'pending_payout', 'paid_out'].includes(t.status)).sort((x, y) => x.ts - y.ts),
    microGrams: (S.micro && S.micro.grams) || 0 };
}
const microType = t => (t.side === 'buy' ? '$1 gold purchase' : '$1 gold sale');
const entryType = e => (e.reason === 'purchase' ? 'Purchase' : e.reason === 'redemption' ? 'Redemption' : e.reason === 'sale' ? 'Sold to PGBX' : e.reason === 'adjustment' ? 'Adjustment' : LIVE ? 'Opening balance' : 'Opening balance (sample)');
function downloadBlob(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
// Saves a file the customer can keep: the phone's share sheet in the native app (Files, Drive, email...), a download
// in a browser. Answers how it went: 'shared', 'downloaded', 'cancelled' or 'failed'.
async function saveText(name, type, text) {
  const nat = window.PGBXNative;
  if (nat && nat.saveFile) { try { return (await nat.saveFile(name, type, text)) ? 'shared' : 'cancelled'; } catch (e) { return 'failed'; } }
  if (Live.NATIVE) {
    try { const f = new File([text], name, { type }); if (navigator.canShare && navigator.canShare({ files: [f] })) { await navigator.share({ files: [f], title: name }); return 'shared'; } }
    catch (e) { return e && e.name === 'AbortError' ? 'cancelled' : 'failed'; }
    return 'failed';
  }
  downloadBlob(name, type, text); return 'downloaded';
}
function statementHtml(S, d, from, to) {
  const esc = x => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const rows = d.entries.map(e => `<tr><td>${esc(dt(e.ts))}</td><td>${esc(entryType(e))}</td><td>${esc(pname(P[e.pid]))}</td><td style="text-align:right">${e.delta > 0 ? '+' : '−'}${Math.abs(e.delta)}</td><td style="text-align:right">${e.price ? esc(fmt(e.price)) : ''}</td><td>${esc(e.ref)}</td></tr>`).join('') || '<tr><td colspan="6">No activity in this period.</td></tr>';
  return `<!doctype html><html><head><meta charset="utf-8"><title>PGBX statement ${from} to ${to}</title>
<style>body{font:13px/1.5 -apple-system,BlinkMacSystemFont,system-ui,'Segoe UI',Roboto,Arial,sans-serif;color:#1D2B22;margin:32px}h1{font-family:ui-serif,'New York',Georgia,serif;color:#0B4A2C;margin:0}table{width:100%;border-collapse:collapse;margin-top:12px}th,td{padding:7px 8px;border-bottom:1px solid #ddd;text-align:left}th{background:#0B4A2C;color:#fff;font-size:11px;text-transform:uppercase}.m{color:#5F6D64}.box{border:1px solid #C8962B;border-radius:8px;padding:10px 12px;margin-top:12px}</style></head>
<body><h1>PGBX wallet statement</h1><div class="m">Pakistan Gold Bullion Exchange${SHARIAH_APPROVED ? ' · Shariah compliant' : ''} · Office 1211, 12th Floor, Gold Tower, Saddar, Karachi</div>
<div class="box"><b>${esc(S.profile.name)}</b> · CNIC ${esc(maskCnic(S.profile.cnic) || 'not verified')} · ${esc(S.loginEmail)}<br>Period: ${from} to ${to} · Generated ${esc(dt(Date.now()))}</div>
<p><b>Opening holdings:</b> ${esc(holdText(d.opening))}<br><b>Closing holdings:</b> ${esc(holdText(d.closing))}</p>
<table><tr><th>Date</th><th>Type</th><th>Product</th><th>Units</th><th>Price / unit</th><th>Receipt / reference</th></tr>${rows}</table>
<h2 style="font-size:15px;margin-top:24px;color:#0B4A2C">$1 gold</h2><p><b>Balance today:</b> ${esc(fmtG(d.microGrams))} of 24K gold, pooled in 1-tola bars</p>
<table><tr><th>Date</th><th>Type</th><th>Grams</th><th>Price / gram</th><th>Amount</th><th>Transaction ID</th></tr>${d.micro.map(t => `<tr><td>${esc(dt(t.ts))}</td><td>${esc(microType(t))}</td><td style="text-align:right">${t.side === 'buy' ? '+' : '−'}${esc(fmtG(t.grams))}</td><td style="text-align:right">${esc(fmt(t.price))}</td><td style="text-align:right">${esc(fmt(t.amount))}</td><td>${esc(t.ref)}</td></tr>`).join('') || '<tr><td colspan="6">No $1 gold activity in this period.</td></tr>'}</table>
<p class="m">Holdings are calculated from your wallet activity record. Tax and legal details: [To be confirmed by PGBX].${LIVE ? '' : ' Prototype statement with sample data.'}</p></body></html>`;
}
const SAVED_MSG = { shared: w => `Statement ready to save as ${w}`, downloaded: w => `Statement downloaded as ${w}`, cancelled: () => 'Not saved', failed: () => 'This phone couldn’t save the statement. Try again, or contact PGBX for a copy.' };
function StatementScreen({ S, A }) {
  const today = isoDay(S.now);
  const PRESETS = { month: [isoDay(new Date(new Date().getFullYear(), new Date().getMonth(), 1)), today], d30: [isoDay(S.now - 29 * 86400e3), today], d90: [isoDay(S.now - 89 * 86400e3), today] };
  const [preset, setPreset] = useState('d30');
  const [from, setFrom] = useState(PRESETS.d30[0]); const [to, setTo] = useState(today);
  const pick = k => { setPreset(k); if (PRESETS[k]) { setFrom(PRESETS[k][0]); setTo(PRESETS[k][1]); } };
  const bad = !from || !to || from > to;
  const d = bad ? null : statementData(S, from, to);
  const csv = () => {
    const q = v => `"${String(v).replace(/"/g, '""')}"`;
    const lines = [['Date', 'Type', 'Product', 'Units', 'Price per unit (PKR)', 'Receipt / reference'].map(q).join(','),
      ...d.entries.map(e => [new Date(e.ts).toISOString(), entryType(e), pname(P[e.pid]), e.delta, e.price || '', e.ref].map(q).join(',')),
      ...d.micro.map(t => [new Date(t.ts).toISOString(), microType(t), '24K gold, grams (pooled)', (t.side === 'buy' ? 1 : -1) * t.grams, t.price, t.ref].map(q).join(','))];
    saveText(`PGBX-statement-${from}-to-${to}.csv`, 'text/csv', lines.join('\n')).then(r => A.toast(SAVED_MSG[r]('CSV')));
  };
  const pdf = () => {
    const h = statementHtml(S, d, from, to);
    if (Live.NATIVE) { saveText(`PGBX-statement-${from}-to-${to}.html`, 'text/html', h).then(r => A.toast(SAVED_MSG[r]('printable statement'))); return; }
    const url = URL.createObjectURL(new Blob([h], { type: 'text/html' }));
    const w = window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60000);                // the new tab has loaded it by then
    if (w) w.addEventListener('load', () => setTimeout(() => w.print(), 300));
    if (!w) { downloadBlob(`PGBX-statement-${from}-to-${to}.html`, 'text/html', h); A.toast('Statement downloaded. Open it and print to PDF.'); }
  };
  return html`<div class="page">
    <${TopBar} title="Statement" onBack=${A.back} />
    <div class="scroll">
      <div class="pad">
        <div class="chips" role="radiogroup" aria-label="Period">${[['month', 'This month'], ['d30', 'Last 30 days'], ['d90', 'Last 3 months'], ['custom', 'Custom']].map(([k, l]) => html`<button class=${'chipb' + (preset === k ? ' on' : '')} role="radio" aria-checked=${preset === k} onClick=${() => pick(k)}>${l}</button>`)}</div>
        <div class="grid2">
          <label class="field"><span class="lbl">From</span><input class=${'inp' + (bad ? ' bad' : '')} type="date" max=${today} value=${from} onInput=${e => { setPreset('custom'); setFrom(e.target.value); }} /></label>
          <label class="field"><span class="lbl">To</span><input class=${'inp' + (bad ? ' bad' : '')} type="date" max=${today} value=${to} onInput=${e => { setPreset('custom'); setTo(e.target.value); }} /></label>
        </div>
        ${bad && html`<div class="hint err">The start date must be on or before the end date.</div>`}
      </div>
      ${d && html`<div class="card" style="margin-top:16px">
        <div class="kv"><span>Transactions</span><b>${d.entries.length}</b></div>
        ${d.entries.length === 0 && html`<div class="hint" style="margin:0 0 4px">No activity in this period. Choose a longer period to include more.</div>`}
        <div class="kv"><span>Opening holdings</span><b style="max-width:60%">${holdText(d.opening)}</b></div>
        <div class="kv"><span>Closing holdings</span><b style="max-width:60%">${holdText(d.closing)}</b></div>
        ${(d.micro.length > 0 || d.microGrams > 0) && html`<div class="kv"><span>$1 gold</span><b style="max-width:60%">${d.micro.length} transaction${d.micro.length === 1 ? '' : 's'} · ${fmtG(d.microGrams)} today</b></div>`}
      </div>
      <div class="pad stack-btns" style="margin-top:24px">
        <button class="btn btn-primary" onClick=${pdf}><${Icon} n="doc" c="sm"/> Save as PDF</button>
        <button class="btn btn-secondary" onClick=${csv}><${Icon} n="download" c="sm"/> Download CSV</button>
      </div>`}
      <p class="foot">Save as PDF opens a printable statement. Choose “Save as PDF” in the print dialog. ${!LIVE && html`Tax and legal details on statements: <${Tbc}/>`}</p>
    </div>
  </div>`;
}

export { WalletScreen, StatementScreen };
