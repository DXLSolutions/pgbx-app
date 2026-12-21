// Brand visuals and motion: the PGBX mark, rolling prices, bars and sparklines.
import { html, useEffect, useState } from '../../vendor/htm-preact-standalone-3.1.1.module.js';
import { ago, fmtDec } from '../lib/format.js';
import { Icon } from './icons.js';

/* ============================================================
   Motion helpers
   ============================================================ */
// Rolling-digit price: each digit column slides (transform only). Rolls up from 0 on first view.
// The rolling strip is one text block of ten lines (0-9), not ten elements: same look, ~90% fewer elements per price
const DIGIT_STRIP = '0\n1\n2\n3\n4\n5\n6\n7\n8\n9';
function Odo({ value, prefix = 'Rs ', decimals = 0, flash, dir }) {
  const [ready, setReady] = useState(false);
  useEffect(() => { let r2; const r = requestAnimationFrame(() => { r2 = requestAnimationFrame(() => setReady(true)); }); return () => { cancelAnimationFrame(r); cancelAnimationFrame(r2); }; }, []);
  if (!Number.isFinite(Number(value))) return html`<span class="odo">${prefix}—</span>`;
  const s = fmtDec(Number(value), decimals);
  const chars = s.split('');
  // The rolling digits are hidden from screen readers; they read the plain text instead
  return html`<span class="odo"><span class="sr">${prefix + s}</span>
    ${flash != null && html`<span class=${'odo-fl' + (dir ? ' ' + dir : '')} key=${'f' + flash} aria-hidden="true"></span>`}
    <span aria-hidden="true" style=${{ marginRight: /\s$/.test(prefix) ? '.24em' : 0 }}>${prefix.trim()}</span>
    ${chars.map((c, i) => { const k = chars.length - i;
      return /\d/.test(c)
        ? html`<span class="odo-col" key=${'d' + k} aria-hidden="true"><span class="odo-strip" style=${{ transform: `translateY(${ready ? -Number(c) * 10 : 0}%)`, transitionDelay: (i * 35) + 'ms' }}>${DIGIT_STRIP}</span></span>`
        : html`<span key=${'s' + k} aria-hidden="true">${c}</span>`; })}
  </span>`;
}

/* ============================================================
   Brand visuals
   ============================================================ */
// The PGBX mark. `animate` draws it in once (splash and login only); everywhere else it is static.
function Coin({ size = 200, animate = false, label = 'PGBX logo' }) {
  const star = (cx, cy, R, r) => { let pts = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r : R; pts.push((cx + rr * Math.cos(a)).toFixed(2) + ',' + (cy + rr * Math.sin(a)).toFixed(2)); } return pts.join(' '); };
  return html`<svg class=${'coin' + (animate ? ' anim' : '')} viewBox="0 0 200 200" width=${size} height=${size} role="img" aria-label=${label}>
    <circle class="dots" cx="100" cy="100" r="97" fill="none" stroke="#E2B65A" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="0.1 7" opacity=".7"/>
    <circle class="face" cx="100" cy="100" r="82" fill="url(#coinFace)"/>
    <circle class="ring" cx="100" cy="100" r="86" fill="none" stroke="url(#goldMetal)" stroke-width="5.5" pathLength="1" transform="rotate(-90 100 100)"/>
    <g class="emblem">
      <circle cx="100" cy="100" r="74" fill="none" stroke="#E2B65A" stroke-width=".8" opacity=".45"/>
      <circle cx="92" cy="80" r="30" fill="url(#goldMetal)" mask="url(#crescentMask)"/>
      <polygon points=${star(124, 62, 10, 4.2)} fill="url(#goldMetal)"/>
      <text x="100" y="146" text-anchor="middle" font-family="ui-serif, 'New York', Georgia, serif" font-weight="700" font-size="34" letter-spacing="3" fill="url(#goldText)">PGBX</text>
    </g>
  </svg>`;
}

// Logo stage for splash, login and lock: the mark draws in, then breathes with a soft glow and a passing light.
// `orbit` adds the original touches from the first version: two slowly rotating rings, a gold ball orbiting the coin
// and the coin's dotted rim turning (splash and sign-in).
// Brand badge. The claim depends on PGBX's written Shariah approval (CMP-3), still to be confirmed, so it stays hidden
// (badge and statement line) until that approval exists. Set to true only once PGBX holds the written approval.
const SHARIAH_APPROVED = false;
const Shariah = ({ small }) => SHARIAH_APPROVED && html`<span class=${'shariah' + (small ? ' sm' : '')}><${Icon} n="shield" c="xs"/><span class="sh-t">Shariah compliant</span></span>`;

// The turning dotted rim is its own small SVG laid over the coin and turned as a whole: a transform on an element inside
// an SVG can't run on the compositor, so turning the coin's own rim re-laid out and repainted the logo every frame
// (60 layouts a second for as long as the login or lock screen was open).
const DotsRing = () => html`<svg class="dots-ring" viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="97" fill="none" stroke="#E2B65A" stroke-width="2.2" stroke-linecap="round" stroke-dasharray="0.1 7" opacity=".7"/></svg>`;
const Logo = ({ size, animate = true, orbit = false }) => html`<div class=${'logo-stage' + (orbit ? ' orbiting' : '')} style=${{ width: size + 'px', height: size + 'px' }}>
  ${orbit && html`<span class="ring r2" aria-hidden="true"></span><span class="ring r1" aria-hidden="true"></span>`}
  <span class="halo" aria-hidden="true"></span>
  <div class="floaty"><${Coin} size=${size} animate=${animate} />${orbit && html`<${DotsRing}/>`}<span class="sheen" aria-hidden="true"><i></i></span>
    ${orbit && html`<span class="orbit" aria-hidden="true"><i></i></span>`}</div>
</div>`;

function Ingot({ metal = 'gold', w = 72, label }) {
  const k = metal === 'gold' ? 'G' : 'S';
  const ink = metal === 'gold' ? '#7a5410' : '#59646b';
  return html`<svg viewBox="0 0 120 72" width=${w} height=${w * 0.6} aria-hidden="true" style="display:block;overflow:visible">
    <ellipse cx="60" cy="66" rx="50" ry="4" fill="rgba(0,0,0,.12)"/>
    <polygon points="22,10 98,10 110,26 10,26" fill=${`url(#ingTop${k})`}/>
    <polygon points="10,26 110,26 116,60 4,60" fill=${`url(#ingFront${k})`}/>
    <polygon points="98,10 110,26 116,60 112,40" fill=${`url(#ingSide${k})`} opacity=".6"/>
    <polyline points="12,27 108,27" stroke="rgba(255,255,255,.65)" stroke-width="1.2"/>
    <rect x="34" y="31" width="52" height="24" rx="3" fill="none" stroke=${ink} stroke-opacity=".45" stroke-width="1"/>
    <text x="60" y="42" text-anchor="middle" font-family="-apple-system, system-ui, 'Segoe UI', Roboto, sans-serif" font-weight="900" font-size="8" fill=${ink} fill-opacity=".85" letter-spacing="1">PGBX</text>
    <text x="60" y="52" text-anchor="middle" font-family="-apple-system, system-ui, 'Segoe UI', Roboto, sans-serif" font-weight="700" font-size="7" fill=${ink} fill-opacity=".75">${label || '999.0'}</text>
  </svg>`;
}

function Spark({ data, color, w = 112, h = 40 }) {
  if (!data || !data.length) return null;
  const d = data.length < 2 ? [data[0], data[0]] : data;
  const min = Math.min(...d), max = Math.max(...d), span = max - min || 1;
  const pts = d.map((v, i) => [(i / (d.length - 1)) * w, max === min ? h / 2 : h - 3 - ((v - min) / span) * (h - 6)]);
  const line = pts.map(p => p.map(n => n.toFixed(1)).join(',')).join(' ');
  const last = pts[pts.length - 1];
  return html`<svg class="spark" width=${w} height=${h} viewBox=${`0 0 ${w} ${h}`} aria-hidden="true">
    <polygon class="sa" points=${`0,${h} ${line} ${w},${h}`} fill=${color} fill-opacity=".14"/>
    <polyline class="sl" pathLength="1" points=${line} fill="none" stroke=${color} stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx=${last[0]} cy=${last[1]} r="3" fill=${color}/>
  </svg>`;
}

const feedLabel = (rates, stale, now) => {
  if (rates.mode === 'connecting') return 'Connecting to live rates';
  if (stale) return `Rates delayed · last update ${ago(now - rates.updatedAt)}`;
  return `${rates.mode === 'live' ? 'Live' : 'Simulated'} · updated ${ago(now - rates.updatedAt)}`;
};
const dotClass = (rates, stale) => 'ldot' + (stale ? ' stale' : rates.mode !== 'live' ? ' sim' : '');

export { Odo, Coin, SHARIAH_APPROVED, Shariah, Logo, Ingot, Spark, feedLabel, dotClass };
