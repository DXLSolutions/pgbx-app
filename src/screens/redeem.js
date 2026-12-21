// Collecting bars at a dealer.
import { html, useEffect, useState } from '../../vendor/htm-preact-standalone-3.1.1.module.js';
import { RESERVE_MS } from '../config.js';
import { DEALERS, P, PRODUCTS, YOU, dealerOf, pname } from '../data/catalog.js';
import { LIVE } from '../env.js';
import { dur, rel } from '../lib/format.js';
import { Demo, Empty, Notice, Radio, TabHead, Tbc, Thumb, TopBar } from '../ui/components.js';
import { Icon } from '../ui/icons.js';

/* ============================================================
   Redeem (FR-D1 map, phone, distance)
   ============================================================ */
const MAPBOX = { minLat: 24.795, maxLat: 24.95, minLng: 66.985, maxLng: 67.115, W: 340, H: 190 };
const proj = (lat, lng) => [(lng - MAPBOX.minLng) / (MAPBOX.maxLng - MAPBOX.minLng) * MAPBOX.W, (1 - (lat - MAPBOX.minLat) / (MAPBOX.maxLat - MAPBOX.minLat)) * MAPBOX.H];
function DealerMap({ selected, isOk, onSelect }) {
  const [yx, yy] = proj(YOU.lat, YOU.lng);
  return html`<div class="map">
    <svg viewBox=${`0 0 ${MAPBOX.W} ${MAPBOX.H}`} role="img" aria-label="Map of nearby dealers">
      <path d="M0 140 C40 150 70 165 95 176 S150 190 175 190 L0 190 Z" fill="#C4DCE5"/>
      <ellipse cx="250" cy="70" rx="34" ry="18" fill="#D7E6CF"/><ellipse cx="120" cy="120" rx="22" ry="12" fill="#D7E6CF"/>
      ${['M0 95 C80 90 160 98 340 80', 'M60 0 C80 60 100 120 120 190', 'M150 190 C170 120 210 60 260 0', 'M0 40 C120 52 220 46 340 30', 'M200 190 C230 150 280 130 340 128'].map(dd => html`<path d=${dd} fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/>`)}
      <g transform=${`translate(${yx} ${yy})`}><circle r="9" fill="rgba(31,120,200,.2)"/><circle r="5" fill="#1F78C8" stroke="#fff" stroke-width="2"/></g>
      ${DEALERS.map(d => { const [x, y] = proj(d.lat, d.lng); const ok = isOk(d); return html`<g class=${'pin' + (selected === d.id ? ' on' : '') + (ok ? '' : ' off')} transform=${`translate(${x} ${y})`} onClick=${() => ok && onSelect(d.id)}>
        <g class="pg"><path d="M0 0 C-9 -12 -9 -24 0 -24 S9 -12 0 0Z" fill=${selected === d.id ? '#C8962B' : '#0B4A2C'} stroke="#fff" stroke-width="1.5"/><circle cy="-15" r="3.2" fill="#fff"/></g>
        <text y="12" text-anchor="middle" font-size="9" font-weight="600" fill="#17241C" font-family="-apple-system, system-ui, 'Segoe UI', Roboto, sans-serif">${d.name.split(' ')[0]}</text></g>`; })}
    </svg>
    <span class="cap">Schematic · sample dealers</span>
  </div>`;
}
const DealerActions = ({ d }) => html`<div class="dact" onClick=${e => e.stopPropagation()}>
  ${d.phone && html`<a class="btn btn-secondary btn-sm" href=${'tel:' + String(d.phone).replace(/[^\d+]/g, '')}><${Icon} n="call" c="sm"/> Call</a>`}
  <a class="btn btn-secondary btn-sm" href=${Number.isFinite(d.lat) && Number.isFinite(d.lng) ? `https://www.google.com/maps/search/?api=1&query=${d.lat},${d.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent((d.name || '') + ' ' + (d.address || d.area || ''))}`} target="_blank" rel="noopener"><${Icon} n="nav" c="sm"/> Directions</a>
</div>`;

function RedeemScreen({ S, A, pushed }) {
  const avail = id => (S.holdings[id] || 0) - (S.reserved[id] || 0);
  const held = PRODUCTS.filter(p => avail(p.id) > 0);
  const [pid, setPid] = useState(held[0] ? held[0].id : null);
  const [units, setUnits] = useState(1);
  const [did, setDid] = useState(null);
  useEffect(() => { if (pid && avail(pid) <= 0) setPid(held[0] ? held[0].id : null); }, [S.holdings, S.reserved]);
  useEffect(() => { setUnits(1); if (did && pid && S.dealerFree(did, pid) <= 0) setDid(null); }, [pid]);
  const active = S.redemptions.filter(r => ['requested', 'ready'].includes(S.statusOf(r)));
  const past = S.redemptions.filter(r => !['requested', 'ready'].includes(S.statusOf(r)));
  const canConfirm = pid && did && units >= 1 && units <= avail(pid) && S.dealerFree(did, pid) >= units;
  const dealerOk = d => S.dealerFree(d.id, pid) >= units;
  // Production: no sample location, so dealers are listed by area until PGBX chooses a map provider
  const sorted = [...DEALERS].sort((a, b) => (LIVE ? (a.area + a.name).localeCompare(b.area + b.name) : a.km - b.km));
  const pickDealer = id => setDid(id);
  const body = html`
    ${!pushed && html`<${TabHead} title="Collect" sub="Collect your bars at a PGBX dealer" />`}
    ${pushed && html`<div class="pad"><p class="muted">Swap your holdings for the physical bar at a PGBX dealer.</p></div>`}
    ${active.length > 0 && html`<section class="sec"><div class="sec-h"><h3>Ready to collect</h3></div>
      <div class="group inset-thumb">${active.map(r => html`<${RedemptionRow} r=${r} S=${S} A=${A}/>`)}</div></section>`}

    ${held.length === 0 ? html`<section class="sec"><${Empty} icon="store" title="Nothing to collect yet" body=${S.ledger.length ? 'All your bars are already reserved for collection.' : `Buy a bar first. You can then collect it at any of ${LIVE ? 'the PGBX dealers' : 'the 250 PGBX dealers'}.`} action=${S.ledger.length ? null : 'Buy a bar'} onAction=${() => A.tab('buy')} /></section>` : html`
    <section class="sec">
      <div class="sec-h"><h3>What to collect</h3></div>
      <div class="group inset-thumb" role="radiogroup" aria-label="Product to collect">
        ${held.map(p => html`<button class="row" onClick=${() => setPid(p.id)} role="radio" aria-checked=${pid === p.id}>
          <${Thumb} p=${p} />
          <div class="rt"><b>${pname(p)}</b><span>${avail(p.id)} available${S.reserved[p.id] ? ` · ${S.reserved[p.id]} reserved` : ''}</span></div>
          <${Radio} on=${pid === p.id} />
        </button>`)}
      </div>
      <div class="group" style="margin-top:8px"><div class="row">
        <div class="rt"><b>Quantity</b></div>
        <div class="stepper" role="group" aria-label="Quantity to collect">
          <button disabled=${units <= 1} onClick=${() => setUnits(u => u - 1)} aria-label="Decrease quantity"><${Icon} n="minus" c="sm"/></button>
          <output aria-live="polite"><span key=${units}>${units}</span></output>
          <button disabled=${!pid || units >= avail(pid)} onClick=${() => setUnits(u => u + 1)} aria-label="Increase quantity"><${Icon} n="plus" c="sm"/></button>
        </div>
      </div></div>
    </section>

    <section class="sec">
      <div class="sec-h"><h3>Where</h3><span class="aside">${LIVE ? 'By area' : 'Nearest first'}</span></div>
      ${!LIVE && html`<${DealerMap} selected=${did} isOk=${dealerOk} onSelect=${pickDealer} />`}
      ${LIVE && !sorted.length && (S.dealersFailed ? html`<${Notice} kind="warning" title="Dealers didn’t load">Check your connection. <button class="linkbtn sm" onClick=${A.reloadPublic}>Try again</button></${Notice}>`
        : html`<div class="group"><div class="row"><span class="sk" style="width:180px;height:16px"></span></div></div>`)}
      <div class="group inset" role="radiogroup" aria-label="Dealer">
        ${sorted.map(d => { const ok = dealerOk(d); const on = did === d.id;
          return html`<div class=${'row' + (ok ? '' : ' off')} style="align-items:flex-start" tabindex=${ok ? 0 : -1} onClick=${() => ok && pickDealer(d.id)} onKeyDown=${e => { if (ok && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pickDealer(d.id); } }} role="radio" aria-checked=${on} aria-disabled=${!ok}>
            <span class=${'ri' + (on ? ' gold' : '')}><${Icon} n="pin" c="sm"/></span>
            <div class="rt"><b>${d.name}</b><span>${LIVE ? d.area : `${d.area} · ${d.km} km`}</span><span>${d.hours ? `Open ${d.hours.replace(' – ', '–')}` : 'Hours not listed'}${ok ? '' : ' · Out of stock'}</span>
              ${on && html`<${DealerActions} d=${d} />`}</div>
            <${Radio} on=${on} />
          </div>`; })}
      </div>
      <p class="foot">${LIVE ? 'Dealers without stock for this product can’t be selected.' : 'Showing 4 sample dealers near a sample location in Saddar. Dealers without stock can’t be selected.'}</p>
    </section>

    <section class="sec">
      <div class="sec-h"><h3>Before you confirm</h3></div>
      <div class="card">
        ${!LIVE && html`<div class="kv"><span>Collection fee</span><${Tbc}/></div>
        <div class="kv"><span>Gold and silver rules</span><${Tbc}/></div>`}
        <div class="kv"><span>Code valid for</span><b>${Math.round(RESERVE_MS / 3600e3)} hours</b></div>
      </div>
      <${Notice} kind="plain" icon="idcard"><b>Bring your original CNIC</b>The dealer checks it against your account. Your code works once, and only at the dealer you choose.</${Notice}>
    </section>
    ${S.offline && html`<${Notice} kind="warning" icon="wifiOff" title="You’re offline">Connect to the internet to reserve a collection.</${Notice}>`}
    <div class="pad" style="margin-top:24px"><button class="btn btn-primary" disabled=${!canConfirm || S.offline || S.paying} aria-busy=${!!S.paying} onClick=${() => A.redeem(pid, units, did)}>${S.paying ? html`<span class="spin"></span> Reserving` : did ? `Reserve ${units} bar${units > 1 ? 's' : ''} for collection` : 'Choose a dealer'}</button></div>
    `}
    ${past.length > 0 && html`<section class="sec"><div class="sec-h"><h3>Past collections</h3></div><div class="group inset-thumb">${past.map(r => html`<${RedemptionRow} r=${r} S=${S} A=${A}/>`)}</div></section>`}`;
  return pushed ? html`<div class="page"><${TopBar} title="Collect your bars" onBack=${A.back} /><div class="scroll">${body}</div></div>` : html`<div class="scroll">${body}</div>`;
}
const STATUS_LABEL = { requested: 'Reserved', ready: 'Ready to collect', completed: 'Collected', cancelled: 'Cancelled', expired: 'Expired' };
const STATUS_TAG = { requested: 'gold', ready: 'success', completed: 'neutral', cancelled: 'neutral', expired: 'neutral' };
function RedemptionRow({ r, S, A }) {
  const p = P[r.pid]; const d = dealerOf(r); const st = S.statusOf(r);
  return html`<button class="row" onClick=${() => A.push({ name: 'code', rid: r.id })}>
    <${Thumb} p=${p} />
    <div class="rt"><b>${r.units} × ${pname(p)}</b><span>${d.name}</span></div>
    <span class=${'tag ' + STATUS_TAG[st]}>${STATUS_LABEL[st]}</span>
  </button>`;
}

function CodeScreen({ S, A, rid }) {
  const r = S.redemptions.find(x => x.id === rid);
  const [idOk, setIdOk] = useState(false);
  if (!r || !P[r.pid] || !dealerOf(r)) return html`<div class="page"><${TopBar} title="Collection" onBack=${A.back} /><div class="scroll"><${Empty} icon="pin" title="Collection not found" body="It may still be loading. Try again in a moment." /></div></div>`;
  const p = P[r.pid]; const d = dealerOf(r);
  const st = S.statusOf(r);
  const order = ['requested', 'ready', 'completed'];
  const idx = order.indexOf(st);
  const live = st === 'requested' || st === 'ready';
  const cancel = () => A.confirm({ title: 'Cancel this collection?', body: `Your ${r.units} × ${pname(p)} will be released back to your wallet and this code will stop working.`, confirm: 'Cancel collection', cancel: 'Keep it', danger: true, onConfirm: () => A.cancelRedemption(r.id) });
  return html`<div class="page">
    <${TopBar} title="Collection" onBack=${A.back} />
    <div class="scroll">
      <div class="card" style="text-align:center;padding:24px 16px">
        <span class=${'tag ' + STATUS_TAG[st]}>${STATUS_LABEL[st]}</span>
        <div class="small muted" style="margin-top:12px">Collection code</div>
        ${r.code ? html`<div class=${'code' + (live ? '' : ' dim')}><span class="sr">${`Code ${r.code.split('').join(' ')}`}</span>${r.code.split('').map(c => html`<span aria-hidden="true">${c}</span>`)}</div>`
          : html`<div class="code dim"><span class="sr">Code no longer valid</span>${'••••••'.split('').map(c => html`<span aria-hidden="true">${c}</span>`)}</div>`}
        <div class="small" style="margin-top:12px;font-weight:600;color:${live ? 'var(--text)' : 'var(--text-2)'}">
          ${live ? `Expires in ${dur(r.expiresAt - S.now)}` : st === 'completed' ? `Collected ${rel(r.completedAt, S.now)}` : st === 'cancelled' ? 'Cancelled. The bars are back in your wallet.' : 'Expired. The bars are back in your wallet.'}
        </div>
        ${st !== 'cancelled' && st !== 'expired' && html`<div class="steps">
          ${order.map((k, i) => html`<div class=${'step' + (i < idx || st === 'completed' ? ' done' : i === idx ? ' cur' : '')}><div class="sd">${i < idx || st === 'completed' ? html`<${Icon} n="check"/>` : i + 1}</div>${STATUS_LABEL[k]}</div>`)}
        </div>`}
      </div>
      <div class="card" style="margin-top:12px">
        <div class="kv"><span>Item</span><b>${r.units} × ${pname(p)}</b></div>
        <div class="kv"><span>Dealer</span><b>${d.name}</b></div>
        <div class="kv"><span>Area</span><b>${d.area}</b></div>
        <div class="kv"><span>Opening hours</span><b>${d.hours}</b></div>
        ${!LIVE && html`<div class="kv"><span>Collection fee</span><${Tbc}/></div>`}
        ${r.serials && html`<div class="kv"><span>Serial number${r.serials.length > 1 ? 's' : ''}</span><b class="mono">${r.serials.join(', ')}</b></div>`}
        <${DealerActions} d=${d} />
      </div>
      ${live && html`<${Notice} kind="plain" icon="idcard">Show this code and your original CNIC at <b style="display:inline">${d.name}</b>. Your bar${r.units > 1 ? 's are' : ' is'} reserved until the code expires.</${Notice}>`}
      ${live && html`<div class="pad" style="margin-top:24px"><button class="btn btn-danger" onClick=${cancel}>Cancel collection</button></div>`}

      <${Demo} title="Dealer steps" body="In the real system the dealer does this in the PGBX dealer app.">
        <div class="stack-btns">
          <button class="btn btn-secondary btn-sm" style="width:100%" disabled=${st !== 'requested'} onClick=${() => A.markReady(r.id)}>Mark ready for collection</button>
          <button class="check" disabled=${st !== 'ready'} onClick=${() => setIdOk(v => !v)} role="checkbox" aria-checked=${idOk}>
            <span class=${'cbox' + (idOk ? ' on' : '')}><${Icon} n="check"/></span> Customer’s CNIC matches the account
          </button>
          <button class="btn btn-secondary btn-sm" style="width:100%" disabled=${st !== 'ready' || !idOk} onClick=${() => A.handOver(r.id)}>Hand over and record serial numbers</button>
        </div>
      </${Demo}>
    </div>
  </div>`;
}

export { RedeemScreen, CodeScreen };
