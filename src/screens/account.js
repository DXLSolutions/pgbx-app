// Account: settings, PIN, information pages, closing the account.
import { html, useEffect, useRef, useState } from '../../vendor/htm-preact-standalone-3.1.1.module.js';
import { DAY_LIMIT, MAX_UNITS, MIN_PURCHASE, PIN_DEFAULT } from '../config.js';
import { P, PRODUCTS, pname } from '../data/catalog.js';
import { APP_VERSION, LIVE } from '../env.js';
import { DEMO_EMAIL } from '../lib/auth.js';
import { fmt, maskCnic, rel } from '../lib/format.js';
import { pinOk } from '../lib/pin.js';
import { PinPad, WEAK_PINS, bioName } from './auth.js';
import { fmtG } from './micro.js';
import { Coin } from '../ui/brand.js';
import { LEGAL, Options, Sample, Switch, TabHead, Tbc, TopBar } from '../ui/components.js';
import { Icon } from '../ui/icons.js';

/* ============================================================
   Account
   ============================================================ */
const KYC_LABEL = { verified: 'Verified', none: 'Not verified', pending: 'Checking', reverify: 'Verify again', failed: 'Try again' };
const KYC_TAG = { verified: 'success', none: 'warning', pending: 'neutral', reverify: 'warning', failed: 'danger' };
function AccountScreen({ S, A }) {
  const initials = S.profile.name.split(' ').filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');
  const activeAlerts = S.alerts.filter(a => a.active).length;
  // Plain function (not a component defined in render) so rows keep their identity across the app's 1 s re-renders
  const R = ({ icon, label, value, go, tone }) => html`<button class="row" onClick=${go}><span class=${'ri' + (tone ? ' ' + tone : '')}><${Icon} n=${icon} c="sm"/></span><div class="rt"><b>${label}</b></div><span class="rv">${value || ''}<${Icon} n="chev" c="sm chev"/></span></button>`;
  const info = kind => () => A.push({ name: 'info', kind });
  const logout = () => A.confirm({ title: 'Log out of PGBX?', body: 'You’ll need your email and password, or your Google account, to log in again. Your holdings stay safe.', confirm: 'Log out', danger: true, onConfirm: A.logout });
  return html`<div class="scroll">
    <${TabHead} title="Account" />
    <button class="profile-card" onClick=${() => A.push({ name: 'profile' })}>
      <span class="avatar" aria-hidden="true">${initials || html`<${Icon} n="user"/>`}</span>
      <div class="rt"><b style="font-size:17px">${S.profile.name || 'Your account'}</b><span style="overflow-wrap:anywhere">${S.loginEmail || DEMO_EMAIL}</span></div>
      <${Icon} n="chev" c="sm chev"/>
    </button>

    <section class="sec"><div class="sec-h"><h3>Profile</h3></div>
      <div class="group inset">
        ${R({ icon: 'user', label: 'Personal details', go: () => A.push({ name: 'profile' }) })}
        ${R({ icon: 'idcard', label: 'Identity verification', value: html`<span class=${'tag ' + KYC_TAG[S.kyc.status]}>${KYC_LABEL[S.kyc.status]}</span>`, go: () => S.kyc.status === 'verified' ? A.toast(`Verified${S.kyc.at ? ' ' + rel(S.kyc.at, S.now).toLowerCase() : ''} · CNIC ${maskCnic(S.profile.cnic)}`) : A.push({ name: 'kyc' }) })}
      </div></section>

    <section class="sec"><div class="sec-h"><h3>Security</h3></div>
      <div class="group inset">
        ${R({ icon: 'key', label: 'Change PIN', go: () => A.push({ name: 'changepin' }) })}
        ${(!LIVE || (window.PGBXNative && window.PGBXNative.biometric && window.PGBXNative.biometric.ready)) && html`<button class="row" onClick=${() => A.setBio(!S.biometric)} role="switch" aria-checked=${S.biometric}>
          <span class="ri"><${Icon} n="face" c="sm"/></span><div class="rt"><b>Unlock with ${bioName()}</b></div><${Switch} on=${S.biometric} /></button>`}
        <div class="row"><span class="ri"><${Icon} n="clock" c="sm"/></span><div class="rt"><b>Auto-lock</b><span>After 2 minutes without activity</span></div></div>
      </div></section>

    <section class="sec"><div class="sec-h"><h3>Preferences</h3></div>
      <div class="group inset">
        ${R({ icon: 'bell', label: 'Notifications', value: S.unread ? `${S.unread} new` : '', go: () => A.push({ name: 'inbox' }) })}
        ${R({ icon: 'chat', label: 'Rate chats with PGBX', value: (n => (n ? `${n} new` : ''))((S.chats || []).reduce((t, c) => t + (c.unread || 0), 0)), go: () => A.push({ name: 'chats' }) })}
        ${R({ icon: 'chart', label: 'Price alerts', value: activeAlerts ? `${activeAlerts} active` : '', go: () => A.openHistory('gold') })}
      </div></section>

    <section class="sec"><div class="sec-h"><h3>Help</h3></div>
      <div class="group inset">
        ${R({ icon: 'help', label: 'Questions and answers', go: info('faq') })}
        ${R({ icon: 'call', label: 'Contact PGBX', go: info('contact') })}
        ${R({ icon: 'flag', label: 'Report a problem', go: info('report') })}
      </div></section>

    <section class="sec"><div class="sec-h"><h3>Legal</h3></div>
      <div class="group inset">
        ${R({ icon: 'receipt', label: 'Fees and limits', go: info('fees') })}
        ${R({ icon: 'doc', label: 'Terms and privacy', go: info('terms') })}
        ${R({ icon: 'info', label: LIVE ? 'About PGBX' : 'About this prototype', value: APP_VERSION.split(' ')[0], go: info('about') })}
      </div></section>

    <section class="sec"><div class="sec-h"><h3>Your data</h3></div>
      <div class="group inset">
        ${R({ icon: 'download', label: 'Download your statement', go: () => A.push({ name: 'statement' }) })}
        ${R({ icon: 'x', label: 'Close account', tone: 'danger', go: () => A.push({ name: 'closeaccount' }) })}
      </div></section>

    <div class="pad stack-btns" style="margin-top:32px">
      <button class="btn btn-secondary" onClick=${A.lockNow}><${Icon} n="lock" c="sm"/> Lock app</button>
      <button class="btn btn-tertiary" style="color:var(--danger)" onClick=${logout}>Log out</button>
    </div>
    <p class="foot" style="text-align:center">PGBX ${APP_VERSION}</p>
  </div>`;
}

// Closing an account: easy to find, clear about consequences, and guided when something must happen first.
function CloseAccount({ S, A }) {
  const bars = PRODUCTS.reduce((a, p) => a + (S.holdings[p.id] || 0), 0);
  const active = S.redemptions.filter(r => ['requested', 'ready'].includes(S.statusOf(r))).length;
  const pending = S.orders.filter(o => ['flagged', 'pending'].includes(o.status)).length;
  const services = S.appraisals.filter(a => ['booked', 'confirmed'].includes(a.status)).length + S.giftOrders.filter(g => ['placed', 'in_production', 'dispatched'].includes(g.status)).length;
  const blockers = [
    LIVE && (!S.synced || (S.missing && S.missing.length > 0)) && { t: 'Your account hasn’t fully loaded', d: 'We need your latest holdings and orders before the account can be closed.', act: 'Try again', go: A.sync },
    bars > 0 && { t: `You still hold ${bars} bar${bars > 1 ? 's' : ''} worth ${fmt(S.walletValue.total - S.walletValue.micro)}`, d: 'Collect them at a dealer, or sell them back to PGBX from your wallet.', act: 'Go to wallet', go: () => A.tab('wallet') },
    active > 0 && { t: `${active} collection${active > 1 ? 's are' : ' is'} still open`, d: 'Collect or cancel them first.', act: 'View collections', go: () => A.push({ name: 'collect' }) },
    services > 0 && { t: `${services} service booking${services > 1 ? 's are' : ' is'} still open`, d: 'Wait until your appraisal visit or gift delivery is done, or cancel it.', act: 'View services', go: () => A.tab('services') },
    pending > 0 && { t: `${pending} order${pending > 1 ? 's are' : ' is'} still being completed`, d: 'Pay for it or let it expire, or wait until PGBX operations completes it.', act: 'View wallet', go: () => A.tab('wallet') },
    S.micro.grams > 0 && { t: `You still have ${fmtG(S.micro.grams)} of $1 gold`, d: 'Sell it first; PGBX pays it to your bank.', act: 'Sell gold', go: () => A.push({ name: 'micro-sell' }) },
    (S.barSales || []).some(b => b.status === 'pending_payout') && { t: 'A payment for bars you sold is still on its way', d: 'Wait until PGBX has paid it to your bank.', act: 'View wallet', go: () => A.tab('wallet') },
    S.micro.txns.some(t => t.status === 'pending_payout') && { t: 'A payment for gold you sold is still on its way', d: 'Wait until PGBX has paid it to your bank.', act: 'View $1 gold', go: () => A.openMicro() },
  ].filter(Boolean);
  const close = () => A.confirm({ title: 'Close your PGBX account?', body: 'You won’t be able to log in or buy with this account again. Your personal details are removed from this phone. This can’t be undone.', confirm: 'Close account', cancel: 'Keep my account', danger: true, onConfirm: A.closeAccount });
  return html`<div class="page">
    <${TopBar} title="Close account" onBack=${A.back} />
    <div class="scroll">
      <div class="pad"><p class="muted">We’re sorry to see you go. Here’s what closing your account means.</p></div>
      ${blockers.length > 0 && html`<section class="sec"><div class="sec-h"><h3>Before you can close it</h3></div>
        <div class="group">${blockers.map(b => html`<div class="row" style="align-items:flex-start"><span class="ri gold"><${Icon} n="alert" c="sm"/></span>
          <div class="rt"><b>${b.t}</b><span>${b.d}</span>
            <button class="btn btn-secondary btn-sm" style="margin-top:8px" onClick=${b.go}>${b.act}</button></div></div>`)}</div></section>`}
      <section class="sec"><div class="sec-h"><h3>What happens</h3></div>
        <div class="card prose" style="padding:16px">
          <ul style="margin:0"><li>You can’t log in, buy or collect with this account again.</li>
          <li>Your PIN, saved details and settings are removed from this phone.</li>
          <li>PGBX keeps transaction records for as long as the law requires${LIVE ? '.' : html`: <${Tbc}/>`}</li>
          <li>You can download your statement first from Account › Your data.</li></ul>
        </div></section>
      <div class="pad" style="margin-top:24px">
        <button class="btn btn-danger" disabled=${blockers.length > 0} onClick=${close}>Close account</button>
        ${blockers.length > 0 && html`<p class="hint" style="text-align:center">Available once the items above are done.</p>`}
      </div>
    </div>
  </div>`;
}

function ChangePin({ S, A }) {
  const steps = ['Enter your current PIN', 'Choose a new PIN', 'Enter the new PIN again'];
  const [step, setStep] = useState(0);
  const [first, setFirst] = useState('');
  const [ok, setOk] = useState(false);
  const [err, setErr] = useState(0);
  const [msg, setMsg] = useState('');
  const [cur, setCur] = useState('');
  const paused = !LIVE && step === 0 && S.pinLockUntil > S.now;
  const timer = useRef(null); useEffect(() => () => clearTimeout(timer.current), []);
  const finish = () => { setOk(true); timer.current = setTimeout(() => A.back(), 600); return true; };
  const done = p => {
    // Production: the server checks the current PIN when the new one is saved (wrong ones count towards the limit)
    if (step === 0) {
      if (!LIVE && !pinOk(p, S.pin)) { setErr(e => e + 1); setMsg('That isn’t your current PIN.'); A.pinWrong(); return false; }
      setCur(p); setMsg(''); setErr(0); setStep(1); return false;
    }
    if (step === 1) {
      if (p === cur) { setErr(e => e + 1); setMsg('Choose a PIN that’s different from your current one.'); return false; }
      if (WEAK_PINS.has(p)) { setErr(e => e + 1); setMsg('That PIN is easy to guess. Choose a different one.'); return false; }
      setFirst(p); setMsg(''); setErr(0); setStep(2); return false;
    }
    if (p !== first) { setErr(e => e + 1); setMsg('The PINs didn’t match. Choose your new PIN again.'); setStep(1); return false; }
    if (!LIVE) { A.setPin(p); return finish(); }
    return A.setPin(p, cur).then(r => {
      if (r === true) return finish();
      setErr(e => e + 1); setMsg(r.message); setStep(r.code === 'WEAK_PIN' ? 1 : 0); return false;
    });
  };
  return html`<div class="lock">
    <div style="position:absolute;left:8px;top:calc(var(--top) + 4px)"><button class="iconbtn on-dark" onClick=${A.back} aria-label="Cancel"><${Icon} n="x"/></button></div>
    <${Coin} size=${56} />
    <h2 key=${step}>${steps[step]}</h2>
    <div class=${'note' + (msg ? ' warn' : '')} role="status">${msg || (step === 0 ? '' : 'Avoid easy PINs like 1234 or your birth year.')}</div>
    ${!LIVE && step === 0 && S.pin === PIN_DEFAULT && html`<div class="hint-demo">Demo PIN ${PIN_DEFAULT}</div>`}
    ${paused && html`<div class="note warn" role="status">Too many wrong PINs. Try again in ${Math.ceil((S.pinLockUntil - S.now) / 1000)} seconds.</div>`}
    <${PinPad} key=${step} ok=${ok} err=${err} onComplete=${done} showFace=${false} disabled=${paused} />
  </div>`;
}

function InfoScreen({ S, A, kind }) {
  const titles = { faq: 'Questions and answers', contact: 'Contact PGBX', report: 'Report a problem', fees: 'Fees and limits', terms: 'Terms and privacy', about: LIVE ? 'About PGBX' : 'About this prototype' };
  let body;
  if (kind === 'faq') body = html`<${Faqs}/>`;
  else if (kind === 'contact') body = html`<div class="group inset">
      ${[['pin', 'Head office', 'Office 1211, 12th Floor, Gold Tower, Saddar, Karachi'], ['call', 'Phone', '+92 21 35215555', 'tel:+922135215555'], ['wa', 'WhatsApp', '+92 303 3521555', 'https://wa.me/923033521555'], ['globe', 'Website', 'pgbx.com.pk', 'https://pgbx.com.pk']].map(([ic, l, v, href]) =>
        href ? html`<a class="row" href=${href} target="_blank" rel="noopener"><span class="ri"><${Icon} n=${ic} c="sm"/></span><div class="rt"><span style="margin:0">${l}</span><b>${v}</b></div><${Icon} n="chev" c="sm chev"/></a>`
          : html`<div class="row"><span class="ri"><${Icon} n=${ic} c="sm"/></span><div class="rt"><span style="margin:0">${l}</span><b>${v}</b></div></div>`)}
    </div>
    ${!LIVE && html`<div class="group" style="margin-top:12px"><div class="row"><div class="rt"><b>Support hours</b><small><${Tbc}/></small></div></div></div>`}`;
  else if (kind === 'report') body = html`<${Report} S=${S} A=${A}/>`;
  else if (kind === 'fees') body = html`
    <div class="sec-h"><h3>Product premiums</h3><${Sample}/></div>
    <div class="group">${PRODUCTS.map(p => html`<div class="row" style="min-height:48px"><div class="rt"><b style="font-weight:500">${pname(p)}</b></div><span class="rv"><b>${fmt((S.premiums && S.premiums[p.id]) ?? p.premium)}</b></span></div>`)}</div>
    <p class="foot">The premium is added to the metal value of each bar. It’s already included in every price you see.</p>
    <section class="sec"><div class="sec-h"><h3>Other charges</h3></div>
      <div class="group">${[['Buy and sell spread'], ['Collection fee'], ['Storage fee or time limit'], ['Minimum purchase', MIN_PURCHASE]].filter(([, v]) => v || !LIVE).map(([l, v]) => v ? html`<div class="row"><div class="rt"><b style="font-weight:500">${l}</b></div><span class="rv"><b>${fmt(v)}</b></span></div>` : html`<div class="row"><div class="rt"><b style="font-weight:500">${l}</b><small><${Tbc}/></small></div></div>`)}</div></section>
    <section class="sec"><div class="sec-h"><h3>Limits</h3><${Sample}/></div>
      <div class="group">
        <div class="row"><div class="rt"><b style="font-weight:500">Per order</b></div><span class="rv"><b>${MAX_UNITS} bars</b></span></div>
        <div class="row"><div class="rt"><b style="font-weight:500">Per day</b></div><span class="rv"><b>${fmt(DAY_LIMIT)}</b></span></div>
        ${!LIVE && html`<div class="row"><div class="rt"><b style="font-weight:500">Limits by verification level</b><small><${Tbc}/></small></div></div>`}
      </div></section>
    <p class="foot">Every fee is shown before you confirm a purchase or collection.</p>`;
  else if (kind === 'about' && LIVE) body = html`<div class="prose">
      <h3>Pakistan Gold Bullion Exchange</h3>
      <p>Buy 999.0 gold and silver at live prices. PGBX holds your bars for you until you collect them at a PGBX dealer.</p>
      <p>Prices are set by PGBX from international spot prices converted at the live USD/PKR rate, plus the premium for each bar shown in Fees and limits.</p>
      <p class="small" style="margin-top:16px">Version ${APP_VERSION}</p>
    </div>`;
  else if (kind === 'about' && !LIVE) body = html`<div class="prose">
      <h3>What this is</h3>
      <p>A working prototype of the PGBX customer app, built to test the experience before launch. Rates are live; everything else uses sample data stored only in this browser.</p>
      <h3>Live</h3>
      <ul><li>Gold, silver, platinum, palladium and copper prices, converted at the live USD/PKR rate</li></ul>
      <h3>Sample or simulated</h3>
      <ul><li>The login, customer, wallet, orders and four dealers</li><li>Product premiums, sell spread and purchase limits</li><li>Payments, identity checks and the camera</li><li>The dealer map and the customer’s location</li><li>Notifications, which appear in the app only</li></ul>
      <h3>Still to be decided by PGBX</h3>
      <ul><li>Payment channels and providers: <${Tbc}/></li><li>Identity verification provider: <${Tbc}/></li><li>Push, SMS and email providers: <${Tbc}/></li><li>Map provider: <${Tbc}/></li><li>Urdu at launch: <${Tbc}/></li><li>Written Shariah approval behind the “Shariah compliant” badge: <${Tbc}/></li></ul>
      <h3>Demo controls</h3>
      <p>The PIN is ${PIN_DEFAULT} until you change it. Boxes marked “Demo” let you simulate payment problems, PGBX operations and the dealer’s steps.</p>
      <p class="small" style="margin-top:16px">Version ${APP_VERSION}</p>
    </div>
    <div class="pad" style="margin-top:24px"><button class="btn btn-danger" onClick=${() => A.confirm({ title: 'Reset demo data?', body: 'This erases the sample wallet, orders, collections, alerts and settings in this browser and starts the demo again.', confirm: 'Reset demo data', danger: true, onConfirm: A.resetDemo })}><${Icon} n="refresh" c="sm"/> Reset demo data</button></div>`;
  else body = html`<div class="prose">
      ${[['Ownership of the metal in your wallet', 'How the wallet is classified and which approvals apply.'], ['Fees and charges', 'Spread, collection fee and any storage fee.'], ['How long you can hold', 'How long holdings can be kept and collected.'], ['Refunds and disputes', 'What happens if something goes wrong.'], ['Shariah approval', 'Written approval of the product, wallet and collection process.'], ['Privacy policy', 'How your personal data is collected, stored and deleted.']].map(([h, d]) =>
        html`<h3>${h}</h3><p>${d}</p>${!LIVE && html`<p style="margin-top:4px"><${Tbc}/></p>`}`)}
      ${LIVE ? html`<div class="stack-btns" style="margin-top:24px"><a class="btn btn-secondary" href=${LEGAL + '/legal/terms'} target="_blank" rel="noopener">Read the full terms</a>
        <a class="btn btn-secondary" href=${LEGAL + '/legal/privacy'} target="_blank" rel="noopener">Read the privacy policy</a></div>`
        : html`<p class="small" style="margin-top:24px">You’ll be asked to accept these terms before your first purchase.</p>`}
    </div>`;
  return html`<div class="page">
    <${TopBar} title=${titles[kind]} onBack=${A.back} />
    <div class="scroll">${body}</div>
  </div>`;
}
function Faqs() {
  const [open, setOpen] = useState(0);
  const qs = [
    ['What do I own when I buy?', 'A whole bar, for example a 1 gram gold bar, held for you by PGBX. Every bar in your wallet is backed one-to-one by metal PGBX holds. With $1 gold you own grams of gold in whole 1-tola bars PGBX holds for its customers.'],
    ['What purity are the bars?', 'All eleven products are 999.0 purity.'],
    ['Can I buy part of a bar?', 'Bars are always whole, and smaller bars can’t be combined into a larger one. To buy a small amount, use $1 gold: from US$1 at a time, recorded in grams.'],
    ['Can I buy gold and silver together?', 'Yes. Add bars to your cart and pay for them in one order.'],
    ['Why can’t I buy larger bars?', 'Larger bars are sold at PGBX offline only.'],
    ['How is the final price set?', 'Prices in the app are indicative. Before you buy or sell, PGBX support confirms the final rate in a private chat about your request. It’s valid for a few minutes and can be used once.'],
    ['Why do I need to verify my identity?', 'PGBX must check your CNIC and a selfie before your first purchase.'],
    ['Where do I collect my metal?', `At any ${LIVE ? 'PGBX dealer' : 'of the 250 PGBX dealers'} that has your bar in stock. Bring your original CNIC. Your collection code is valid for 24 hours.`],
    ['Is there a collection fee?', null],
    ['Can I sell back to PGBX?', 'Yes. In Wallet, tap Sell bars back to PGBX. Support confirms the rate in chat, the bars leave your wallet, and PGBX pays your bank account, usually the same working day.'],
    ['Is there a storage fee or time limit?', null],
    ['Is collecting gold different from silver?', null],
  ];
  return html`<div class="group">${qs.filter(([, a]) => a || !LIVE).map(([q, a], i) => html`<div class=${'faq' + (open === i ? ' open' : '')}>
    <button class="faq-q" onClick=${() => setOpen(open === i ? -1 : i)} aria-expanded=${open === i}>${q}<${Icon} n="chev" c="sm chev"/></button>
    ${open === i && html`<div class="ans">${a || html`<${Tbc}/>`}</div>`}
  </div>`)}</div>`;
}
function Report({ S, A }) {
  const opts = [...S.orders.map(o => ['o:' + o.id, `Order ${o.receipt}`]), ...S.redemptions.map(r => ['r:' + r.id, r.code ? `Collection, code ${r.code}` : `Collection of ${r.units} × ${pname(P[r.pid])}`])];
  const [ref, setRef] = useState(opts[0] ? opts[0][0] : 'general');
  const [text, setText] = useState('');
  useEffect(() => {
    A.guard(text.trim() ? cont => A.confirm({ title: 'Discard this report?', body: 'What you’ve written won’t be sent.', confirm: 'Discard report', cancel: 'Keep writing', danger: true, onConfirm: cont }) : null);
    return () => A.guard(null);
  }, [!!text.trim()]);
  return html`<div class="pad">
    <p class="muted">Tell us what went wrong. PGBX support will see the order or collection you choose.</p>
    <label class="field"><span class="lbl">What is it about?</span>
      <select class="inp" value=${ref} onChange=${e => setRef(e.target.value)}>
        <${Options} items=${[...opts, ['general', 'Something else']]} />
      </select></label>
    <label class="field"><span class="lbl">What happened?</span>
      <textarea class="inp" rows="5" maxlength="1000" placeholder="For example: I paid but the bar isn’t in my wallet" value=${text} onInput=${e => setText(e.target.value)}></textarea></label>
    <div class="hint">${text.trim().length < 10 ? 'Please add a few more details.' : `${1000 - text.length} characters left`}</div>
    <button class="btn btn-primary" style="margin-top:24px" disabled=${text.trim().length < 10 || S.sending} aria-busy=${!!S.sending} onClick=${() => A.report(ref, text)}>${S.sending ? 'Sending…' : 'Send report'}</button>
  </div>`;
}

export { AccountScreen, CloseAccount, ChangePin, InfoScreen };
