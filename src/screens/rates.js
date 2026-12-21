// Rates: the home screen, rate history and price alerts.
import { html, useEffect, useMemo, useRef, useState } from '../../vendor/htm-preact-standalone-3.1.1.module.js';
import { TOLA } from '../config.js';
import { P, metalName, pname } from '../data/catalog.js';
import { priceOf, rateOf } from '../data/rates.js';
import { LIVE } from '../env.js';
import { F, dt, fmt, fmtW, pct, rel } from '../lib/format.js';
import { Coin, Ingot, Odo, Shariah, Spark, dotClass, feedLabel } from '../ui/brand.js';
import { DEALERS_TEXT, Notice, Seg, StaleBanner, Thumb, TopBar } from '../ui/components.js';
import { Icon } from '../ui/icons.js';

/* ============================================================
   Rates
   ============================================================ */
function RateCard({ rates, metal, onOpen }) {
  const r = rateOf(rates, metal);
  const loading = rates.mode === 'connecting';
  const hist = rates[metal].hist;
  const showChg = !loading && hist.length > 1 && Math.abs(r.chg) >= 0.01;
  const col = metal === 'gold' ? '#C8962B' : '#8C979F';
  // Tint the price green or red for a moment when it moves
  // (only for real moves within the same feed, not the switch from placeholder to live prices)
  const prev = useRef({ v: r.buyTola, mode: rates.mode }); const [dir, setDir] = useState(null);
  useEffect(() => {
    const pv = prev.current;
    if (r.buyTola !== pv.v) setDir(pv.mode === rates.mode ? (r.buyTola > pv.v ? 'up' : 'down') : null);
    prev.current = { v: r.buyTola, mode: rates.mode };
  }, [r.buyTola, rates.mode]);
  const sk = (w, h) => html`<span class="sk" style=${{ width: w + 'px', height: h + 'px', marginTop: '4px' }}></span>`;
  return html`<button class=${"rc " + metal} onClick=${onOpen} aria-label=${`${metalName(metal)}: buy ${fmt(r.buyTola)} per tola. Open history and price alerts`}>
    <span class="rc-sheen" aria-hidden="true"></span>
    <div class="rc-head">
      <span class="shine" style=${{ '--shine-delay': metal === 'gold' ? '1.2s' : '3.6s' }}><${Ingot} metal=${metal} w=${36} /></span>
      <div><div class="rc-name">${metalName(metal)} 24K</div><div class="rc-sub">999.0 · per tola (11.664 g)</div></div>
      <div class="end">
        ${showChg && html`<span class=${'tag ' + (r.chg >= 0 ? 'success' : 'danger')} title="Change since you opened the app">${pct(r.chg)}</span>`}
        <${Icon} n="chev" c="sm chev"/>
      </div>
    </div>
    <div class="rc-main">
      <div><div class="rc-lbl">Buy</div><div class="rc-price">${loading ? sk(160, 30) : html`<${Odo} value=${r.buyTola} flash=${rates.tick} dir=${dir} />`}</div></div>
      ${!loading && hist.length >= 6 && html`<${Spark} data=${hist} color=${col} w=${96} h=${36} />`}
    </div>
    <div class="rc-grid">
      ${[['Sell', r.sellTola], ['Buy per gram', r.buyGram], ['Sell per gram', r.sellGram]].map(([l, v]) => html`<div><div class="rc-lbl">${l}</div>
        <b>${loading ? sk(72, 16) : fmt(v)}</b></div>`)}
    </div>
  </button>`;
}

function WorldMarkets({ rates }) {
  if (rates.mode === 'connecting') return html`<div class="group">${[0, 1, 2].map(() => html`<div class="row"><span class="sk" style="width:120px;height:16px"></span><span class="sk" style="width:64px;height:16px;margin-left:auto"></span></div>`)}</div>`;
  if (rates.mode !== 'live' || !rates.world.length) return html`<div class="group"><div class="row"><span class="ri"><${Icon} n="globe" c="sm"/></span><div class="rt"><span style="margin:0">World prices appear when the live feed is connected.</span></div></div></div>`;
  return html`<div class="group">${rates.world.map(w => { const ch = (w.usd / w.open - 1) * 100;
    return html`<div class="row" style="min-height:52px">
      <div class="rt"><b>${w.name}</b><span>${w.symbol} · per ${w.unit}</span></div>
      <div class="rv" style="flex-direction:column;align-items:flex-end;gap:2px"><b><${Odo} value=${w.usd} prefix="$" decimals=${w.usd < 100 ? 2 : 0} /></b>${Math.abs(ch) >= 0.01 && html`<span class=${'tiny ' + (ch >= 0 ? 'up' : 'down')}>${pct(ch)}</span>`}</div>
    </div>`; })}</div>`;
}

const KycCta = ({ S, A }) => S.guest || S.kyc.status === 'verified' ? null : html`<button class="notice warning" onClick=${() => A.push({ name: 'kyc' })}>
  <${Icon} n="idcard" c="sm"/>
  <div class="grow"><b>${S.kyc.status === 'pending' ? 'Verification in progress' : S.kyc.status === 'reverify' ? 'Verify your identity again' : 'Verify your identity to start buying'}</b>
    ${S.kyc.status === 'reverify' ? 'You changed your identity details. It takes about 2 minutes.' : LIVE ? 'You’ll need your CNIC. It takes about 2 minutes.' : 'You’ll need your CNIC and a selfie. It takes about 2 minutes.'}</div>
  <${Icon} n="chev" c="sm chev"/>
</button>`;

function RatesHome({ S, A }) {
  const { rates, now, stale, guest } = S;
  const featured = ['g-1g', 'g-5g', 'g-100mg', 's-1t', 's-10t'].map(id => P[id]);
  const wv = S.walletValue;
  return html`<div class="scroll">
    <header class="home-head on-dark">
      <div class="hh-top"><${Coin} size=${32} /><span class="wm">PGBX</span><${Shariah} small=${true}/>
        ${!guest && html`<span class="end"><button class="iconbtn on-dark" aria-label=${S.unread ? `Notifications, ${S.unread} unread` : 'Notifications'} onClick=${() => A.push({ name: 'inbox' })}><${Icon} n="bell"/>${S.unread > 0 && html`<span class="badge">${S.unread}</span>`}</button></span>`}</div>
      <p class="hh-greet">${guest ? 'Browsing as a guest' : (S.profile.name.trim() ? `Assalam-o-Alaikum, ${S.profile.name.trim().split(' ')[0]}` : 'Assalam-o-Alaikum')}</p>
      <h1>Today’s rates</h1>
      <div class="hh-live" role="status"><span class=${dotClass(rates, stale)}></span>${feedLabel(rates, stale, now)}</div>
    </header>
    <div class="rates">
      <${RateCard} rates=${rates} metal="gold" onOpen=${() => A.openHistory('gold')} />
      <${RateCard} rates=${rates} metal="silver" onOpen=${() => A.openHistory('silver')} />
    </div>
    ${stale && html`<${StaleBanner} S=${S}/>`}
    ${!S.tips.rates && html`<div class="notice plain" role="note"><${Icon} n="info" c="sm"/><div class="grow"><b>Reading these prices</b>
      <span style="display:block"><b style="display:inline">Buy</b> is what you pay PGBX per tola today. <b style="display:inline">Sell</b> is what your holdings are worth at today’s price. Prices refresh every 10 seconds; tap a card for its history.</span></div>
      <button class="linkbtn sm act" onClick=${() => A.dismissTip('rates')}>Got it</button></div>`}
    ${guest && html`<div class="notice plain"><${Icon} n="lock" c="sm"/><div class="grow"><b>Log in to buy and redeem</b>Rates are free to browse.</div><button class="btn btn-primary btn-sm act" onClick=${() => A.login()}>Log in</button></div>`}
    <${KycCta} S=${S} A=${A} />

    ${!guest && html`<section class="sec">
      <div class="sec-h"><h3>Your wallet</h3></div>
      <button class="brand-card on-dark" onClick=${() => A.tab('wallet')}>
        <div class="between"><span class="bc-label">Value at today’s sell price</span><${Icon} n="chev" c="sm"/></div>
        <div class="bc-value"><${Odo} value=${wv.total} /></div>
        <div class="bc-sub">${fmtW(wv.goldG)} gold · ${(wv.silverG / TOLA).toFixed(2)} tola silver</div>
      </button>
    </section>`}

    <section class="sec">
      <div class="sec-h"><h3>Popular products</h3><button class="linkbtn sm" onClick=${() => A.tab('buy')}>See all</button></div>
      <div class="hscroll">
        ${featured.map((p, i) => html`<button class="pcard" onClick=${() => A.openProduct(p.id)}>
          <${Thumb} p=${p} w=${64} shine=${1.6 + i * 0.35} /><b>${pname(p)}</b><div class="p">${fmt(priceOf(p, rates))}</div>
        </button>`)}
      </div>
    </section>

    <section class="sec">
      <div class="sec-h"><h3>World markets</h3><span class="aside">USD</span></div>
      <${WorldMarkets} rates=${rates} />
    </section>

    <section class="sec"><div class="group"><button class="row" onClick=${() => A.push({ name: 'worth' })}>
      <span class="ri gold"><${Icon} n="calc" c="sm"/></span><div class="rt"><b>What is your jewellery worth?</b><span>Enter the karat and weight for a free buy-back estimate.</span></div><${Icon} n="chev" c="sm chev"/>
    </button><button class="row" onClick=${() => A.tab('services')}>
      <span class="ri gold"><${Icon} n="gem" c="sm"/></span><div class="rt"><b>More from PGBX</b><span>Doorstep appraisal, gift bullion and coins, collection at ${DEALERS_TEXT}.</span></div><${Icon} n="chev" c="sm chev"/>
    </button></div></section>

    <p class="foot">${rates.mode === 'live'
      ? `Indicative prices: international spot converted at USD/PKR ${rates.usdPkr ? rates.usdPkr.rate.toFixed(2) : ''}${rates.usdPkr && rates.usdPkr.updatedAt ? ` (exchange rate of ${dt(Date.parse(rates.usdPkr.updatedAt))}, updated daily)` : ''}, refreshed every 10 seconds. Local Sarafa rates may differ.${LIVE ? '' : ' Sell prices and product premiums are sample values until PGBX sets them.'}`
      : LIVE ? 'Live prices are unavailable right now. Buying and selling pause until they return.' : `Live prices are unavailable, so these rates are simulated from the Sarafa 24K rate of 1 Oct 2026. Buying uses PGBX’s server prices in the real app.`}</p>
    ${rates.mode === 'live' && rates.fxOld && html`<${Notice} kind="warning" icon="alert" title="Exchange rate is out of date">The USD/PKR rate hasn’t updated for more than a day, so rupee prices may be off.</${Notice}>`}
    ${rates.mode === 'live' && rates.warnings && rates.warnings.length > 0 && html`<p class="foot" style="margin-top:0" title=${rates.warnings.join(' · ')}>Some price sources didn’t answer; prices come from the backup source.</p>`}
  </div>`;
}

/* ---------- FR-R5 rate history chart, FR-R6 price alerts ---------- */
function Chart({ points, color, range }) {
  const ref = useRef(null);
  const [hover, setHover] = useState(null);
  const pending = useRef(null);
  useEffect(() => () => cancelAnimationFrame(pending.current && pending.current.raf), []);
  const W = 340, H = 180, PT = 12, PB = 6;
  // The line is computed once per set of points, not on every pointer move or clock tick
  const geo = useMemo(() => {
    if (!points || points.length < 2) return null;
    const ys = points.map(p => p[1]); const min = Math.min(...ys), max = Math.max(...ys);
    const pad = (max - min) * 0.15 || max * 0.002, lo = min - pad, hi = max + pad;
    const x = i => (i / (points.length - 1)) * W;
    const y = v => PT + (1 - (v - lo) / (hi - lo)) * (H - PT - PB);
    return { lo, hi, x, y, d: points.map((p, i) => (i ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(p[1]).toFixed(1)).join('') };
  }, [points]);
  if (!geo) return null;
  const { lo, hi, x, y, d } = geo;
  // Pointer moves (up to 120 a second) are coalesced to one update per frame
  const move = e => {
    const cx = e.clientX;
    if (pending.current) { pending.current.cx = cx; return; }
    pending.current = { cx, raf: requestAnimationFrame(() => {
      const r = ref.current && ref.current.getBoundingClientRect(), c = pending.current.cx; pending.current = null;
      if (!r) return;
      setHover(Math.max(0, Math.min(points.length - 1, Math.round((c - r.left) / r.width * (points.length - 1)))));
    }) };
  };
  const tf = t => { const dd = new Date(t); return range === 'day' ? F.hm.format(dd) : range === 'week' ? F.wdHm.format(dd) : F.dd2Mon.format(dd); };
  const grid = [0.25, 0.5, 0.75].map(f => lo + (hi - lo) * f);
  return html`<div class="chart-wrap">
    <svg ref=${ref} class="chart" viewBox=${`0 0 ${W} ${H}`} onPointerMove=${move} onPointerDown=${move} onPointerLeave=${() => { if (pending.current) { cancelAnimationFrame(pending.current.raf); pending.current = null; } setHover(null); }} role="img" aria-label=${`Chart from ${fmt(points[0][1])} to ${fmt(points[points.length - 1][1])}`}>
      <defs><linearGradient id="chFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color=${color} stop-opacity=".16"/><stop offset="1" stop-color=${color} stop-opacity="0"/></linearGradient></defs>
      ${grid.map(v => html`<line class="ch-grid" x1="0" x2=${W} y1=${y(v)} y2=${y(v)}/><text class="ch-lbl" x=${W - 2} y=${y(v) - 4} text-anchor="end">${F.int.format(Math.round(v))}</text>`)}
      <path class="ch-area" d=${d + `L${W},${H}L0,${H}Z`} fill="url(#chFill)"/>
      <path class="ch-line" d=${d} stroke=${color} pathLength="1"/>
      ${hover != null && html`<line x1=${x(hover)} x2=${x(hover)} y1="0" y2=${H} stroke="rgba(29,43,34,.25)" stroke-dasharray="3 3"/><circle cx=${x(hover)} cy=${y(points[hover][1])} r="5" fill="#fff" stroke=${color} stroke-width="2.5"/>`}
    </svg>
    ${hover != null && html`<div class="ch-tip" style=${{ left: Math.min(82, Math.max(18, x(hover) / W * 100)) + '%' }}><b>${fmt(points[hover][1])}</b> · ${tf(points[hover][0])}</div>`}
    <div class="ch-x"><span>${tf(points[0][0])}</span><span>${tf(points[Math.floor(points.length / 2)][0])}</span><span>${tf(points[points.length - 1][0])}</span></div>
  </div>`;
}

function HistoryScreen({ S, A, metal: m0 }) {
  const [metal, setMetal] = useState(m0 || 'gold');
  const [range, setRange] = useState('day');
  const [dir, setDir] = useState('above');
  const [target, setTarget] = useState('');
  const key = metal + ':' + range; const h = S.history[key] || {};
  useEffect(() => { A.loadHistory(metal, range); }, [key]);
  const r = rateOf(S.rates, metal);
  const pts = h.points;
  const stats = pts && pts.length > 1 ? (() => { const v = pts.map(p => p[1]); return { open: v[0], high: Math.max(...v), low: Math.min(...v), chg: (v[v.length - 1] / v[0] - 1) * 100 }; })() : null;
  const t = Number(String(target).replace(/\D/g, ''));
  const valid = t > 0 && (dir === 'above' ? t > r.buyTola : t < r.buyTola);
  const preset = f => setTarget(String(Math.round(r.buyTola * (1 + f))));
  const mine = S.alerts.filter(a => a.metal === metal);
  const rangeName = range === 'day' && h.marketClosed ? 'last session' : { day: 'today', week: 'this week', month: 'this month' }[range];
  return html`<div class="page">
    <${TopBar} title="Rate history" onBack=${A.back} />
    <div class="scroll">
      <div class="pad"><${Seg} label="Metal" items=${[['gold', 'Gold'], ['silver', 'Silver']]} value=${metal} onChange=${setMetal} /></div>
      <div class="card" style="margin-top:12px">
        <div class="between" style="align-items:flex-start">
          <div><div class="small muted">${metalName(metal)} buy price per tola</div>
            <div style="font:600 28px/1.2 var(--serif);color:var(--green-900);margin-top:2px"><${Odo} value=${r.buyTola} flash=${S.rates.tick} /></div></div>
          ${stats && html`<span class=${'tag ' + (stats.chg >= 0 ? 'success' : 'danger')}>${pct(stats.chg)} ${rangeName}</span>`}
        </div>
        <div style="margin-top:16px"><${Seg} label="Period" items=${[['day', 'Day'], ['week', 'Week'], ['month', 'Month']]} value=${range} onChange=${setRange} /></div>
        ${pts ? html`<${Chart} key=${key + ':' + pts.length} points=${pts} color=${metal === 'gold' ? '#B8862A' : '#7F8A92'} range=${range} />`
          : h.error ? html`<div style="text-align:center;padding:40px 16px 24px"><b style="display:block">History isn’t available right now</b><p class="small muted" style="margin-top:4px">We couldn’t load past prices. Live rates are unaffected.</p>
              <button class="btn btn-secondary btn-sm" style="margin-top:12px" onClick=${() => A.loadHistory(metal, range, true)}><${Icon} n="refresh" c="sm"/> Try again</button></div>`
          : html`<span class="sk" style="height:180px;margin-top:16px" aria-label="Loading chart"></span>`}
        ${stats && html`<div class="stats4">${[['Open', stats.open], ['High', stats.high], ['Low', stats.low], ['Last', pts[pts.length - 1][1]]].map(([l, v]) => html`<div><span>${l}</span><b>${fmt(v)}</b></div>`)}</div>`}
      </div>
      ${pts && h.marketClosed && html`<p class="foot" style="margin-bottom:0"><b>The market is closed.</b> ${range === 'day' ? 'Showing the last trading session, ' : 'Last price '}${h.lastAt ? dt(h.lastAt) : ''}.</p>`}
      ${pts && html`<p class="foot">Indicative history from ${h.source}, converted at USD/PKR ${h.usdPkr ? h.usdPkr.toFixed(2) : ''}. PGBX’s own buy rate differs slightly.</p>`}

      <section class="sec">
        <div class="sec-h"><h3>Price alert</h3></div>
        <div class="card">
          <div class="small muted">Notify me when the ${metalName(metal).toLowerCase()} buy price per tola goes</div>
          <div style="margin-top:8px"><${Seg} label="Direction" items=${[['above', 'Above'], ['below', 'Below']]} value=${dir} onChange=${v => { setDir(v); setTarget(''); }} /></div>
          <label class="field"><span class="lbl">Target price</span>
            <input class=${'inp' + (target && !valid ? ' bad' : '')} inputmode="numeric" placeholder=${`Now ${fmt(r.buyTola)}`}
              value=${t ? 'Rs ' + t.toLocaleString('en-US') : ''} onInput=${e => setTarget(e.target.value.replace(/\D/g, ''))} /></label>
          <div class="chips" style="margin-top:8px">${(dir === 'above' ? [0.005, 0.01, 0.02] : [-0.005, -0.01, -0.02]).map(f => html`<button class="chipb" onClick=${() => preset(f)}>${f > 0 ? '+' : '−'}${Math.abs(f * 100)}%</button>`)}</div>
          ${target && !valid && html`<div class="hint err">Choose a price ${dir} today’s ${fmt(r.buyTola)}.</div>`}
          <button class="btn btn-primary" style="margin-top:16px" disabled=${!valid} onClick=${() => { A.addAlert(metal, dir, t); setTarget(''); }}>Create alert</button>
        </div>
      </section>
      ${mine.length > 0 && html`<section class="sec"><div class="sec-h"><h3>Your ${metalName(metal).toLowerCase()} alerts</h3></div>
        <div class="group inset">${mine.map(a => html`<div class="row">
          <span class=${'ri' + (a.active ? ' gold' : '')}><${Icon} n="bell" c="sm"/></span>
          <div class="rt"><b>${a.dir === 'above' ? 'Above' : 'Below'} ${fmt(a.target)}</b><span>${a.active ? 'Active' : `Triggered ${rel(a.firedAt, S.now)}`}</span></div>
          <button class="iconbtn" onClick=${() => A.removeAlert(a.id)} aria-label=${`Delete alert ${a.dir} ${fmt(a.target)}`}><${Icon} n="trash" c="sm"/></button>
        </div>`)}</div></section>`}
      <p class="foot">${LIVE ? 'Alerts arrive in your notifications, even when the app is closed.' : 'Alerts arrive in your notifications. In this prototype they’re checked while the app is open.'}</p>
    </div>
  </div>`;
}

export { KycCta, RatesHome, HistoryScreen };
