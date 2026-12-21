// Notifications.
import { html, useEffect, useState } from '../../vendor/htm-preact-standalone-3.1.1.module.js';
import { LIVE } from '../env.js';
import { DEMO_EMAIL } from '../lib/auth.js';
import { rel } from '../lib/format.js';
import { Coin } from '../ui/brand.js';
import { Empty, Switch, TopBar } from '../ui/components.js';
import { Icon } from '../ui/icons.js';
import { ACT, Keep, minuteOf } from '../ui/render.js';

/* ============================================================
   Notifications (FR-N1)
   ============================================================ */
const N_ICON = { purchase: 'buy', redemption: 'store', security: 'shield', account: 'user', alert: 'bell', service: 'gem', chat: 'chat' };
const N_TONE = { purchase: '', redemption: ' gold', security: ' danger', account: '', alert: ' gold', service: ' gold', chat: ' gold' };
function PushBanner({ n, onOpen }) {
  return html`<button class="push" key=${n.id} onClick=${onOpen} role="status">
    <${Coin} size=${32} label="PGBX" />
    <div class="rt"><div class="pt"><span>PGBX</span><span>now</span></div><b>${n.title}</b><div class="small muted">${n.body}</div></div>
  </button>`;
}
function InboxScreen({ S, A }) {
  const [unreadAtOpen] = useState(() => new Set(S.notifications.filter(n => !n.read).map(n => n.id)));
  useEffect(() => { A.markAllRead(); }, []);
  return html`<div class="page">
    <${TopBar} title="Notifications" onBack=${A.back} right=${html`<button class="iconbtn" onClick=${() => A.push({ name: 'notifsettings' })} aria-label="Notification settings"><${Icon} n="sliders"/></button>`} />
    <div class="scroll">
      ${S.notifications.length === 0 ? html`<${Empty} icon="bell" title="No notifications yet" body="Purchases, collections, price alerts and security notices will appear here." />`
        : html`<${Keep} deps=${[S.notifications, minuteOf(S.now), unreadAtOpen]} render=${() => html`<div class="group inset">${S.notifications.map(n => { const inner = html`
          <span class=${'ri' + (N_TONE[n.kind] || '')}><${Icon} n=${N_ICON[n.kind] || 'bell'} c="sm"/></span>
          <div class="rt"><b>${n.title}</b><span>${n.body}</span><span class="tiny" style="margin-top:4px">${rel(n.ts, S.now)}</span></div>
          ${unreadAtOpen.has(n.id) && html`<span class="ldot unread" aria-label="Unread"></span>`}
          ${n.link && html`<${Icon} n="chev" c="sm chev"/>`}`;
          return n.link ? html`<button class="row" style="align-items:flex-start" onClick=${() => ACT.openLink(n.link)}>${inner}</button>` : html`<div class="row" style="align-items:flex-start">${inner}</div>`; })}</div>`} />`}
    </div>
  </div>`;
}
function NotifSettings({ S, A }) {
  const prefs = S.notifPrefs;
  return html`<div class="page">
    <${TopBar} title="Notification settings" onBack=${A.back} />
    <div class="scroll">
      <div class="group inset">
        ${[['push', 'Push notifications', LIVE ? 'On your phones' : 'On this phone', 'bell'], ...(LIVE ? [] : [['sms', 'SMS', 'To your mobile number', 'phone'], ['email', 'Email', S.loginEmail || DEMO_EMAIL, 'mail']])].map(([k, l, d, ic]) => html`<button class="row" onClick=${() => A.setNotif(k, !prefs[k])} role="switch" aria-checked=${prefs[k]}>
          <span class="ri"><${Icon} n=${ic} c="sm"/></span><div class="rt"><b>${l}</b><span>${d}</span></div><${Switch} on=${prefs[k]} /></button>`)}
      </div>
      <p class="foot">${LIVE ? 'Notifications always appear in the app’s inbox. Security notices are always sent to your phone.' : 'Where we send notifications, besides the app.'}</p>
      <section class="sec"><div class="sec-h"><h3>What we notify you about</h3></div>
        <div class="group">
          <button class="row" onClick=${() => A.setNotif('alerts', prefs.alerts === false)} role="switch" aria-checked=${prefs.alerts !== false}>
            <div class="rt"><b>Price alerts</b><span>When a price reaches a target you set</span></div><${Switch} on=${prefs.alerts !== false} /></button>
          <div class="row"><div class="rt"><b>Purchases and collections</b><span>Receipts, collection codes and dealer updates. Always on, because they’re about your money and metal.</span></div><span class="tag neutral">Always on</span></div>
          <div class="row"><div class="rt"><b>Security</b><span>New logins, PIN and contact changes. Always on to protect your account.</span></div><span class="tag neutral">Always on</span></div>
        </div>
        <p class="foot">PGBX doesn’t send marketing messages from this app.</p>
      </section>
    </div>
  </div>`;
}

export { PushBanner, InboxScreen, NotifSettings };
