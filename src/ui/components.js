// Shared building blocks used by many screens.
import * as Live from '../../live.js';
import { html, useMemo } from '../../vendor/htm-preact-standalone-3.1.1.module.js';
import { DAY_LIMIT, MAX_UNITS, TBC } from '../config.js';
import { P, pname } from '../data/catalog.js';
import { LIVE } from '../env.js';
import { fmt } from '../lib/format.js';
import { Ingot } from './brand.js';
import { Icon } from './icons.js';

/* ============================================================
   Shared bits
   ============================================================ */
// Navigation bar for pushed screens: back, centred title, optional trailing control.
const TopBar = ({ title, onBack, right }) => html`<div class="nav">
  <button class="iconbtn" onClick=${onBack} aria-label="Back"><${Icon} n="back"/></button><h2>${title}</h2><div class="end">${right || ''}</div>
</div>`;
// Large title for the five root tabs.
const TabHead = ({ title, sub, right }) => html`<div class="lt"><div><h1>${title}</h1>${sub && html`<p>${sub}</p>`}</div>${right || ''}</div>`;
// Inline notice: kind = info | warning | danger | plain
const Notice = ({ kind = 'info', icon, title, children, style }) => html`<div class=${'notice ' + kind} role=${kind === 'danger' || kind === 'warning' ? 'alert' : null} style=${style}>
  <${Icon} n=${icon || (kind === 'info' || kind === 'plain' ? 'info' : 'alert')} c="sm"/><div class="grow">${title && html`<b>${title}</b>`}${children}</div></div>`;
const StaleBanner = ({ S }) => (S && S.rates.mode === 'connecting'
  ? html`<${Notice} kind="info" title="Getting live prices">Prices appear in a moment. Buying starts once they arrive.</${Notice}>`
  : html`<${Notice} kind="warning" title="Rates are delayed">Buying is paused until fresh prices arrive. This usually takes a few seconds.</${Notice}>`);
// Empty state: what is missing, why it matters, what to do next.
const Empty = ({ icon, title, body, action, onAction }) => html`<div class="empty rise">
  <div class="ei"><${Icon} n=${icon}/></div><b>${title}</b><p>${body}</p>
  ${action && html`<button class="btn btn-primary" onClick=${onAction}>${action}</button>`}</div>`;
// Demo-only controls, visibly separate from the product.
const Demo = ({ title, body, children }) => LIVE ? null : html`<div class="demo"><div class="demo-h"><${Icon} n="sliders" c="xs"/> Demo · ${title}</div>${body && html`<p>${body}</p>`}${children}</div>`;
// Details PGBX hasn't given yet: marked in the demo; in production the row or sentence is left out instead (see LIVE checks)
const Tbc = () => (LIVE ? null : html`<span class="tbc">${TBC}</span>`);
const DEALERS_TEXT = LIVE ? 'PGBX dealers' : '250 dealers';
const LEGAL = Live.API_ROOT.replace(/\/api\/v1$/, '');   // where the terms and privacy policy pages are (the phone apps open the website)
const Sample = () => (LIVE ? null : html`<span class="tag neutral">Sample</span>`);
const Seg = ({ items, value, onChange, label }) => {
  const idx = Math.max(0, items.findIndex(x => x[0] === value));
  return html`<div class="seg" style=${{ '--n': items.length }} role="radiogroup" aria-label=${label}>
    <span class="knob" style=${{ transform: `translateX(${idx * 100}%)` }}></span>
    ${items.map(([k, l]) => html`<button class=${value === k ? 'on' : ''} onClick=${() => onChange(k)} role="radio" aria-checked=${value === k}>${l}</button>`)}
  </div>`;
};
const Switch = ({ on }) => html`<span class=${'switch' + (on ? ' on' : '')} aria-hidden="true"><i></i></span>`;
// The options of a <select>, [[value, label], ...]. They are redrawn only when they change: the app redraws every second, and
// Preact rewrites the value of every <option> it redraws, which closes the list while the customer has it open.
const Options = ({ items }) => useMemo(() => items.map(([v, l]) => html`<option value=${v}>${l}</option>`), [JSON.stringify(items)]);
const Radio = ({ on }) => html`<span class=${'radio' + (on ? ' on' : '')} aria-hidden="true"></span>`;
// `shine` (seconds) staggers a light sweep across the bar, used on the Buy list and Popular products
const Thumb = ({ p, w = 44, shine }) => html`<span class=${'thumb' + (p.metal === 'silver' ? ' silver' : '') + (shine != null ? ' shine' : '')} style=${shine != null ? { '--shine-delay': shine + 's' } : null}><${Ingot} metal=${p.metal} w=${w} label=${p.short} /></span>`;
const CartButton = ({ S, A }) => {
  const n = S.cart.reduce((a, l) => a + l.units, 0);
  return html`<button class="iconbtn" onClick=${A.openCart} aria-label=${n ? `Cart, ${n} unit${n > 1 ? 's' : ''}` : 'Cart, empty'}><${Icon} n="cart"/>${n > 0 && html`<span class="badge" key=${'n' + n}>${n}</span>`}</button>`;
};
// Sticky bottom actions for checkout screens, with an optional summary line (label + amount).
const ActionBar = ({ label, amount, children }) => html`<div class="actionbar">
  ${label && html`<div class="ab-meta"><span>${label}</span><b>${amount}</b></div>`}${children}</div>`;
const linesTotal = (lines, prices) => lines.reduce((a, l) => a + (prices[l.pid] || 0) * l.units, 0);
const linesUnits = lines => lines.reduce((a, l) => a + l.units, 0);
const linesText = lines => lines.map(l => `${l.units} × ${pname(P[l.pid])}`).join(', ');
const LimitBar = ({ S, add = 0 }) => {
  const used = S.spentToday + add, p = Math.min(1, used / DAY_LIMIT);
  return html`<div class="card" style="margin-top:12px">
    <div class="between small"><span class="muted">Daily purchase limit</span><span><b class=${used > DAY_LIMIT ? 'down' : ''}>${fmt(used)}</b><span class="muted"> of ${fmt(DAY_LIMIT)}</span></span></div>
    <div class=${'meter' + (p > 0.85 ? ' hi' : '')} role="progressbar" aria-valuemin="0" aria-valuemax=${DAY_LIMIT} aria-valuenow=${Math.round(used)} aria-label="Daily purchase limit used"><i style=${{ transform: `scaleX(${p})` }}></i></div>
    <div class="tiny muted" style="margin-top:8px">Up to ${MAX_UNITS} units per order.${LIVE ? '' : ' Sample limits;'} See Fees and limits.</div>
  </div>`;
};

export { TopBar, TabHead, Notice, StaleBanner, Empty, Demo, Tbc, DEALERS_TEXT, LEGAL, Sample, Seg, Switch, Options, Radio, Thumb, CartButton, ActionBar, linesTotal, linesUnits, linesText, LimitBar };
