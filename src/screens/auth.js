// Splash, login, PIN pad, lock screen and PIN creation.
import * as Live from '../../live.js';
import { html, useEffect, useRef, useState } from '../../vendor/htm-preact-standalone-3.1.1.module.js';
import { PIN_DEFAULT } from '../config.js';
import { metalName } from '../data/catalog.js';
import { rateOf } from '../data/rates.js';
import { LIVE, TERMS_VERSION } from '../env.js';
import { EMAIL_RE, PIN_MAX_FAILS, authCall, passwordProblem } from '../lib/auth.js';
import { buzz } from '../lib/format.js';
import { pinOk } from '../lib/pin.js';
import { Coin, Logo, Odo, SHARIAH_APPROVED, Shariah, dotClass } from '../ui/brand.js';
import { LEGAL } from '../ui/components.js';
import { Icon } from '../ui/icons.js';

const ADMIN_URL = Live.API_ROOT.replace(/\/api\/v1$/, '') + '/admin/';

/* ============================================================
   Splash
   ============================================================ */
// First launch: the mark draws in once (about 2 s). Returning customers get a short splash before the PIN.
function Splash({ onDone, rates, quick }) {
  const [out, setOut] = useState(false);
  const finish = () => { if (out) return; setOut(true); setTimeout(onDone, quick ? 250 : 350); };
  // A returning customer is on the PIN pad in about half a second (the brand shows, then gets out of the way)
  useEffect(() => { const t = setTimeout(finish, quick ? 350 : 2100); return () => clearTimeout(t); }, []);
  return html`<div class=${'splash on-dark' + (quick ? ' quick' : '') + (out ? ' out' : '')} onClick=${finish}>
    <${Logo} size=${quick ? 112 : 140} animate=${!quick} orbit=${true} />
    <h1>Pakistan Gold Bullion Exchange</h1>
    ${!quick && html`<p class="tagline">Gold and silver, held for you</p>`}
    ${SHARIAH_APPROVED && html`<div class="brand-badge"><${Shariah}/></div>`}
    ${!quick && html`<div class="splash-status" role="status"><span class=${'ldot' + (rates.mode === 'live' ? '' : ' sim')}></span>${rates.mode === 'live' ? 'Live rates connected' : rates.mode === 'sim' ? 'Using simulated rates' : 'Connecting to live rates'}</div>`}
  </div>`;
}

/* ============================================================
   Login: email and password, or Google (FR-A1)
   ============================================================ */
const GoogleG = () => html`<svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.7 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M47 24.6c0-1.6-.2-3.1-.4-4.6H24v9h12.9c-.6 3-2.3 5.5-4.8 7.2l7.7 6C44.3 38 47 31.9 47 24.6z"/><path fill="#FBBC05" d="M10.5 28.7c-.5-1.5-.8-3-.8-4.7s.3-3.2.8-4.7l-7.9-6.1C.9 16.5 0 20.1 0 24s.9 7.5 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.7-6c-2.2 1.4-4.9 2.3-8.2 2.3-6.3 0-11.6-4.2-13.5-9.9l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/></svg>`;
function Login({ S, note, intent, hasPin, reauth, onDone, onBrowse, onPin, onRetry }) {
  const [step, setStep] = useState(S.loginEmail || reauth ? 'login' : 'signup');      // login | signup | verify | reset | resetsent
  const [dir, setDir] = useState('in');
  const [email, setEmail] = useState(S.loginEmail || '');
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState('');             // which action is running
  const [out, setOut] = useState(false);
  const [sentAt, setSentAt] = useState(0);
  const [err, setErr] = useState('');
  const [tried, setTried] = useState(false);        // field errors show once the customer tries to continue
  const timers = useRef([]), live = useRef(true);
  useEffect(() => () => { live.current = false; timers.current.forEach(clearTimeout); }, []);   // nothing fires after the screen closes
  const cfg = S.authCfg;
  const down = cfg.checked && cfg.unreachable;
  const ready = cfg.checked && !down;
  const signup = step === 'signup';
  const addr = email.trim().toLowerCase();
  const emailBad = !EMAIL_RE.test(addr) ? 'Enter a valid email address, for example name@example.com.' : '';
  const pwBad = signup ? passwordProblem(pw) : !pw ? 'Enter your password.' : '';
  const go = (s, d = 'in') => { setDir(d); setStep(s); setErr(''); setTried(false); };
  // Answers what the call answered, or null when it failed (the message is on screen) or the customer is now logged in
  const run = async (name, kind, ...args) => {
    if (busy || !ready) return null;
    setBusy(name); setErr('');
    const d = await authCall(kind, ...args);
    if (!live.current) return null;
    if (d.email) {                                  // logged in: stays busy while the screen closes
      timers.current.push(setTimeout(() => { setOut(true); timers.current.push(setTimeout(() => onDone(d.email), 300)); }, 200));
      return null;
    }
    setBusy('');
    if (d.error) { if (d.error !== 'CANCELLED') setErr(d.message || 'Something went wrong. Please try again.'); return null; }
    return d;
  };
  const submit = async () => {
    setTried(true);
    if (emailBad || pwBad) return;
    const d = signup ? await run('form', 'signUp', addr, pw) : await run('form', 'signIn', addr, pw, TERMS_VERSION);
    if (!d || !d.verify) return;
    setSentAt(d.sent ? Date.now() : 0);
    go('verify');
    if (!d.sent) setErr('We couldn’t send the email just now. Wait a minute, then tap “Send the link again”.');
  };
  // No account opens before the link in the email was opened. The app notices by itself (also when the customer comes back
  // from their email app); the button is there for when it doesn't.
  const confirmed = async () => { const d = await run('form', 'confirmed', addr, pw, TERMS_VERSION); if (d && d.verify) setErr('Your email isn’t confirmed yet. Open the link in the email, then try again.'); };
  const latest = useRef(); latest.current = { confirmed, busy };
  useEffect(() => {
    if (!LIVE || step !== 'verify' || cfg.test) return;
    let on = true, asking = false;
    const ask = async () => {
      if (!on || asking || document.hidden || latest.current.busy) return;
      asking = true;
      const opened = await Live.linkOpened();
      asking = false;
      if (on && opened && !latest.current.busy) { on = false; latest.current.confirmed(); }   // once: after that the button is there
    };
    const t = setInterval(ask, 5000);
    document.addEventListener('visibilitychange', ask); addEventListener('pgbx-resume', ask);
    return () => { on = false; clearInterval(t); document.removeEventListener('visibilitychange', ask); removeEventListener('pgbx-resume', ask); };
  }, [step, cfg.test]);
  const resend = async () => { if (await run('resend', 'resendVerification')) setSentAt(Date.now()); };
  const reset = async () => { setTried(true); if (!emailBad && await run('form', 'resetPassword', addr)) go('resetsent'); };
  const resendIn = Math.max(0, 60 - Math.floor((S.now - sentAt) / 1000));
  const g = rateOf(S.rates, 'gold'), s = rateOf(S.rates, 'silver');
  const connecting = S.rates.mode === 'connecting';
  const form = fn => e => { e.preventDefault(); fn(); };
  const staffLogin = e => {
    if (!Live.NATIVE) return;
    e.preventDefault();
    const native = window.PGBXNative;
    if (native && native.openUrl) native.openUrl(ADMIN_URL).catch(() => setErr('Could not open staff sign-in. Please try again.'));
    else location.assign(ADMIN_URL);
  };
  // Plain functions (not components) so the inputs keep their focus across the app's 1 s re-renders
  const mainBtn = (label, doing) => html`<button type="submit" class="btn btn-primary" style="margin-top:16px" disabled=${!ready || !!busy}>
    ${busy === 'form' ? html`<span class="spin"></span> ${doing}` : !cfg.checked ? html`<span class="spin"></span> Connecting` : label}</button>`;
  const emailField = () => html`<label class="field"><span class="lbl">Email</span>
    <input class=${'inp' + (tried && emailBad ? ' bad' : '')} type="email" inputmode="email" enterkeyhint="next" autocomplete="username" autocapitalize="none" spellcheck=${false} maxlength="200" placeholder="name@example.com"
      aria-invalid=${tried && !!emailBad} value=${email} disabled=${!!busy} onInput=${e => { setEmail(e.target.value); setErr(''); }} />
    ${tried && emailBad && html`<div class="hint err" role="alert">${emailBad}</div>`}</label>`;
  const errLine = () => err && html`<div class="hint err" role="alert">${err}</div>`;
  const demoLine = text => (!LIVE || cfg.test) && html`<p class="demo-line"><${Icon} n="info" c="sm"/><span>${LIVE ? 'Test mode' : 'Demo mode'}: ${text}</span></p>`;
  return html`<div class=${'login' + (out ? ' out' : '')}>
    <span class="amb-wrap" aria-hidden="true"><span class="amb a"></span><span class="amb b"></span></span>
    <div class="login-top on-dark">
      <${Logo} size=${72} orbit=${true} />
      <h1>Pakistan Gold Bullion Exchange</h1>
      ${SHARIAH_APPROVED && html`<div class="brand-badge"><${Shariah}/></div>`}
      <div class="ticker" aria-label="Current buy rates">
        ${[['gold', g], ['silver', s]].map(([m, r]) => html`<div class="tick">
          <span><span class=${dotClass(S.rates, S.stale)}></span>${metalName(m)} · per tola</span>
          ${connecting ? html`<span class="sk" style="width:96px;height:20px;margin-top:4px"></span>` : html`<b><${Odo} value=${r.buyTola} flash=${S.rates.tick} /></b>`}
        </div>`)}
      </div>
    </div>
    <div class="sheet">
      ${note && html`<div class="notice warning" style="margin:0 0 16px;width:100%" role="alert"><${Icon} n="shield" c="sm"/><span>${note}</span></div>`}
      ${!note && intent && html`<div class="notice" style="margin:0 0 16px;width:100%" role="status"><${Icon} n="info" c="sm"/><span>${intent}</span></div>`}
      ${down && html`<div class="notice danger" style="margin:0 0 16px;width:100%" role="alert"><${Icon} n="alert" c="sm"/><span class="grow">${cfg.notReady ? 'Login isn’t available yet: PGBX is finishing setting up. Please try again later.' : 'Can’t reach the login service. Check your connection and try again.'}</span><button class="linkbtn sm act" onClick=${onRetry}>Retry</button></div>`}
      <div class=${dir === 'in' ? 'step-in' : 'step-back'} key=${step}>
      ${step === 'login' || signup ? html`
        <h2>${signup ? 'Create your account' : 'Log in'}</h2>
        <form class="auth-form" novalidate onSubmit=${form(submit)}>
          ${emailField()}
          <label class="field"><span class="lbl">Password</span>
            <span class="pw"><input class=${'inp' + (tried && pwBad ? ' bad' : '')} type=${show ? 'text' : 'password'} autocomplete=${signup ? 'new-password' : 'current-password'} autocapitalize="none" spellcheck=${false} maxlength="128"
                enterkeyhint="go" aria-invalid=${tried && !!pwBad} value=${pw} disabled=${!!busy} onInput=${e => { setPw(e.target.value); setErr(''); }} />
              <button type="button" class="linkbtn sm" aria-label=${show ? 'Hide password' : 'Show password'} onClick=${e => { e.preventDefault(); setShow(!show); }}>${show ? 'Hide' : 'Show'}</button></span>
            ${tried && pwBad ? html`<div class="hint err" role="alert">${pwBad}</div>` : signup && html`<div class="hint">At least 8 characters, with a letter and a number</div>`}</label>
          ${errLine()}
          ${mainBtn(signup ? 'Create account' : 'Log in', signup ? 'Creating account' : 'Logging in')}
        </form>
        <div class="between" style="margin-top:8px">
          <button class="linkbtn sm" disabled=${!!busy} onClick=${() => go(signup ? 'login' : 'signup', signup ? 'back' : 'in')}>${signup ? 'I already have an account' : 'Create an account'}</button>
          ${!signup && html`<button class="linkbtn sm" disabled=${!!busy} onClick=${() => go('reset')}>Forgot password?</button>`}
        </div>
        ${cfg.google && html`<div class="auth-alternative"><div class="or"><span>or</span></div>
          <button class="btn btn-secondary google" disabled=${!ready || !!busy} onClick=${() => run('google', 'googleLogin', TERMS_VERSION).then(d => { if (d && d.verify) setErr('Google hasn’t confirmed this email address. Use your email and a password instead.'); })}>
            ${busy === 'google' ? html`<span class="spin dark"></span>` : html`<${GoogleG}/>`} Continue with Google</button></div>`}
        ${demoLine(signup ? 'no email is sent.' : 'any email and password will work.')}
        <p class="tiny muted consent">By continuing you agree to PGBX’s <a href=${LEGAL + '/legal/terms'} target="_blank" rel="noopener">Terms of use</a> and <a href=${LEGAL + '/legal/privacy'} target="_blank" rel="noopener">Privacy policy</a>.</p>
        <div class="staff-entry"><span>Work at PGBX?</span><a href=${ADMIN_URL} onClick=${staffLogin}>Staff sign in</a></div>`
      : step === 'verify' ? html`
        <h2>Confirm your email</h2>
        <p class="sub">${sentAt ? 'Open the link we sent to' : 'Open the link in the email we send to'} <b>${addr}</b>, then come back here. You can log in only after that. If you can’t see the email, check your spam folder.</p>
        <form onSubmit=${form(confirmed)}>${errLine()}${mainBtn('I’ve confirmed my email', 'Checking')}</form>
        ${demoLine('no email was sent. Just continue.')}
        <div class="between" style="margin-top:8px">
          <button class="linkbtn sm" disabled=${!!busy} onClick=${() => { setPw(''); go('signup', 'back'); }}>Use another email</button>
          <button class="linkbtn sm" disabled=${resendIn > 0 || !!busy} onClick=${resend}>${busy === 'resend' ? 'Sending…' : resendIn > 0 ? `Send again in ${resendIn}s` : 'Send the link again'}</button>
        </div>`
      : step === 'reset' ? html`
        <h2>Reset your password</h2>
        <p class="sub">Enter your email and we’ll send you a link to choose a new password.</p>
        <form novalidate onSubmit=${form(reset)}>${emailField()}${errLine()}${mainBtn('Send link', 'Sending')}</form>
        <button class="linkbtn sm" style="margin-top:8px" disabled=${!!busy} onClick=${() => go('login', 'back')}>Back to log in</button>` : html`
        <h2>Check your email</h2>
        <p class="sub">If there’s an account for <b>${addr}</b>, we’ve sent a link to choose a new password. If you can’t see it, check your spam folder.</p>
        ${demoLine('no email was sent.')}
        <button class="btn btn-primary" style="margin-top:16px" onClick=${() => { setPw(''); go('login', 'back'); }}>Back to log in</button>`}
      </div>
      <div class="login-links">
        <button class="linkbtn" onClick=${onBrowse}>Browse rates as a guest</button>
        ${hasPin && html`<button class="linkbtn sm" style="color:var(--text-2);font-weight:500" onClick=${onPin}>Already set up on this phone? Unlock with PIN</button>`}
      </div>
    </div>
  </div>`;
}

/* ============================================================
   PIN pad (lock screen and Change PIN)
   ============================================================ */
// onComplete returns true when the PIN is accepted (dots stay filled), otherwise the pad clears.
// onComplete may answer later (a Promise): the pad waits, with keys off, until it does.
function PinPad({ onComplete, ok, err = 0, showFace, onFace, disabled, faceLabel = 'Face ID' }) {
  const [pin, setPin] = useState('');
  const [wait, setWait] = useState(false);
  const live = useRef(true); useEffect(() => () => { live.current = false; }, []);
  useEffect(() => {
    if (pin.length !== 4) return;
    const t = setTimeout(() => {
      const r = onComplete(pin);
      if (r && typeof r.then === 'function') { setWait(true); r.then(v => { if (!live.current) return; setWait(false); if (v !== true) setPin(''); }, () => { if (live.current) { setWait(false); setPin(''); } }); }
      else if (r !== true) setPin('');
    }, 160);
    return () => clearTimeout(t);
  }, [pin]);
  // a wrong PIN knocks twice, a right one confirms (err counts the wrong tries)
  useEffect(() => { if (err > 0) buzz('error'); }, [err]);
  useEffect(() => { if (ok) buzz('success'); }, [ok]);
  const off = disabled || wait || ok;
  const press = d => { if (off) return; buzz(); setPin(p => (p.length < 4 ? p + d : p)); };
  const del = () => { if (!off) setPin(p => p.slice(0, -1)); };
  // On a computer the PIN can be typed too
  const typed = useRef(); typed.current = e => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    if (/^[0-9]$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') { e.preventDefault(); del(); }
  };
  useEffect(() => { const f = e => typed.current(e); addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, []);
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'face', '0', 'del'];
  return html`
    <div class=${'dots4' + (ok ? ' ok' : '') + (err ? ' err' : '')} key=${'e' + err} role="status" aria-label=${`${pin.length} of 4 digits entered`}>
      ${[0, 1, 2, 3].map(i => html`<span class=${'dot' + (pin.length > i || ok ? ' on' : '')}></span>`)}
    </div>
    <div class=${'keypad' + (disabled ? ' off' : '')} aria-busy=${wait}>
      ${keys.map(k => {
        if (k === 'face') return showFace ? html`<button class="key plain" onClick=${onFace} disabled=${off} aria-label=${'Unlock with ' + faceLabel}><span><${Icon} n="face"/><span class="kl">${faceLabel}</span></span></button>` : html`<span></span>`;
        if (k === 'del') return html`<button class="key plain" onClick=${del} aria-label="Delete digit"><${Icon} n="del"/></button>`;
        return html`<button class="key" onClick=${() => press(k)}>${k}</button>`;
      })}
    </div>`;
}

// FR-A3 PIN with face unlock; FR-A4 pause after 3 wrong PINs, end the session after 5.
// Production: the PIN is checked by the server (liveCheck / liveBio answer true when unlocked); the demo checks it here.
function LockScreen({ pin, fails, lockUntil, now, biometric, note, onUnlock, onFail, onBrowse, onLogin, onForgot, liveCheck, liveBio }) {
  const [ok, setOk] = useState(false);
  const [scan, setScan] = useState(false);
  const locked = lockUntil > now;
  const unlock = () => { setOk(true); setTimeout(onUnlock, 650); };
  const check = p => {
    if (locked) return false;
    if (LIVE) return liveCheck(p).then(v => { if (v) unlock(); return v; });
    if (pinOk(p, pin)) { unlock(); return true; } onFail(); return false;
  };
  // Production: Face ID / fingerprint through the phone (native app only); the demo simulates it.
  const bio = LIVE ? window.PGBXNative && window.PGBXNative.biometric : null;
  const canFace = biometric && !locked && (!LIVE || !!(bio && bio.ready));
  const face = async () => {
    if (locked || ok) return;
    if (LIVE) { if (bio && await bio.verify('Unlock PGBX').catch(() => false) && await liveBio()) unlock(); return; }
    setScan(true); setTimeout(() => { setScan(false); unlock(); }, 900);
  };
  const left = PIN_MAX_FAILS - fails;
  const msg = locked ? `Too many wrong PINs. Try again in ${Math.min(30, Math.ceil((lockUntil - now) / 1000))} seconds.`
    : fails ? `Wrong PIN. ${left} attempt${left === 1 ? '' : 's'} left before you need to log in again.` : note;
  return html`<div class="lock">
    <${Logo} size=${72} animate=${false} />
    <h2>${ok ? 'Unlocked' : 'Enter your PIN'}</h2>
    <div class=${'note' + (fails || locked ? ' warn' : '')} role="status">${msg || ''}</div>
    ${!LIVE && pin === PIN_DEFAULT && html`<div class="hint-demo">Demo PIN ${PIN_DEFAULT}</div>`}
    <${PinPad} ok=${ok} err=${fails} onComplete=${check} showFace=${canFace} onFace=${face} disabled=${locked} faceLabel=${bioName()} />
    <div class="lock-links">
      <button class="linkbtn" onClick=${onForgot}>Forgot PIN?</button>
      <div style="display:flex;gap:16px"><button class="linkbtn dim" onClick=${onBrowse}>Browse as guest</button><button class="linkbtn dim" onClick=${onLogin}>Use another account</button></div>
    </div>
    ${scan && html`<div class="scan" role="status" aria-label="Checking Face ID"><div class="scan-box"><${Icon} n="face"/></div></div>`}
  </div>`;
}

// First login (and after "Forgot PIN"): the customer chooses the PIN they'll use to unlock the app on this phone.
const WEAK_PINS = new Set(['0000', '1111', '2222', '3333', '4444', '5555', '6666', '7777', '8888', '9999', '1234', '4321', '0123', '9876', '1212', '2580']);
// The phone's own name for its biometric unlock
function bioName() {
  if (!LIVE) return 'Face ID';
  const b = window.PGBXNative && window.PGBXNative.biometric, ios = /iPhone|iPad/.test(navigator.userAgent);
  const kind = b ? b.kind : 'any';
  return kind === 'face' ? (ios ? 'Face ID' : 'Face unlock') : kind === 'touch' ? (ios ? 'Touch ID' : 'Fingerprint') : (ios ? 'Face ID' : 'Fingerprint or face');
}
function CreatePin({ reset, onDone }) {
  const [step, setStep] = useState(0);
  const [first, setFirst] = useState('');
  const [ok, setOk] = useState(false);
  const [err, setErr] = useState(0);
  const [msg, setMsg] = useState('');
  const done = p => {
    if (step === 0) {
      if (WEAK_PINS.has(p)) { setErr(e => e + 1); setMsg('That PIN is easy to guess. Choose a different one.'); return false; }
      setFirst(p); setMsg(''); setErr(0); setStep(1); return false;   // no shake left over from an earlier mistake
    }
    if (p !== first) { setErr(e => e + 1); setMsg('The PINs didn’t match. Choose your PIN again.'); setStep(0); return false; }
    // onDone may answer with a message (the server refused the PIN): start again with it
    return Promise.resolve(onDone(p)).then(m => {
      if (typeof m === 'string') { setErr(e => e + 1); setMsg(m); setStep(0); return false; }
      setOk(true); return true;
    });
  };
  return html`<div class="lock">
    <${Coin} size=${56} />
    <h2 key=${step}>${step === 0 ? (reset ? 'Choose a new PIN' : 'Create your PIN') : 'Enter the PIN again'}</h2>
    <div class=${'note' + (msg ? ' warn' : '')} role="status">${msg || (step === 0 ? 'You’ll use this 4-digit PIN to unlock PGBX on this phone, instead of your password each time.' : 'To make sure it’s right.')}</div>
    <${PinPad} key=${step} ok=${ok} err=${err} onComplete=${done} showFace=${false} />
  </div>`;
}

export { Splash, Login, PinPad, LockScreen, WEAK_PINS, bioName, CreatePin };
