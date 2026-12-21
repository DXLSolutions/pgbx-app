// htm + Preact, self-hosted (no third-party CDN at runtime); licences in vendor/LICENSES.txt
import * as Live from './live.js';
import { html, render, useErrorBoundary } from './vendor/htm-preact-standalone-3.1.1.module.js';
import { App } from './src/App.js';
import { LIVE } from './src/env.js';
import { clearSaved } from './src/state.js';
import { Coin } from './src/ui/brand.js';

/* Fit the 390×844 phone frame into the desktop window */
const android = Live.NATIVE ? window.Capacitor.getPlatform() === 'android' : /Android/i.test(navigator.userAgent);
document.documentElement.classList.add(...(Live.NATIVE ? ['native'] : []), ...(android ? ['android'] : []));
function fit() { const s = Math.min(1, (innerHeight - 48) / 862, (innerWidth - 32) / 408); document.documentElement.style.setProperty('--s', Math.max(0.4, s).toFixed(4)); }
addEventListener('resize', fit); fit();

// If anything unexpected breaks while drawing the app, show a way out instead of a blank page.
function CrashScreen() {
  return html`<div class="device"><div class="device-inner"><div class="lock" style="justify-content:center">
    <${Coin} size=${64} />
    <h2>Something went wrong</h2>
    <p class="note" style="line-height:1.5">${LIVE ? 'Try again. Your account and holdings are safe on PGBX’s servers. If it keeps happening, clear this phone’s app settings; you’ll need to log in again.' : 'The app couldn’t load your demo data. Try again, or reset the demo to start fresh.'}</p>
    <div class="stack-btns" style="width:100%;max-width:320px;margin-top:24px">
      <button class="btn btn-accent" onClick=${() => location.reload()}>Try again</button>
      <button class="btn btn-tertiary" style="color:#fff" onClick=${async () => { clearSaved(); if (LIVE) await Live.logout().catch(() => {}); location.href = location.pathname; }}>${LIVE ? 'Clear settings on this phone' : 'Reset demo data'}</button>
    </div>
  </div></div></div>`;
}
function Root() {
  const [error] = useErrorBoundary(e => { try { console.error('PGBX app error:', e); } catch (x) { } });
  return error ? html`<${CrashScreen}/>` : html`<${App}/>`;
}
render(html`<${Root}/>`, document.getElementById('root'));
