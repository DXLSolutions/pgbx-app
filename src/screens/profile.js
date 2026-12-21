// Identity verification and the profile.
import { html, useEffect, useRef, useState } from '../../vendor/htm-preact-standalone-3.1.1.module.js';
import { LIVE } from '../env.js';
import { DEMO_EMAIL, PK_MOBILE } from '../lib/auth.js';
import { TopBar } from '../ui/components.js';
import { Icon, PATHS } from '../ui/icons.js';

/* ============================================================
   Identity verification (FR-A2) and profile (FR-N2)
   ============================================================ */
const fmtCnic = v => { const d = v.replace(/\D/g, '').slice(0, 13); return d.length > 12 ? `${d.slice(0, 5)}-${d.slice(5, 12)}-${d.slice(12)}` : d.length > 5 ? `${d.slice(0, 5)}-${d.slice(5)}` : d; };
const IdCardArt = ({ back }) => html`<svg class="idcard" viewBox="0 0 250 156" aria-hidden="true">
  <rect width="250" height="156" rx="12" fill="#e8efe6"/><rect width="250" height="30" rx="12" fill="#0B4A2C"/><rect y="18" width="250" height="12" fill="#0B4A2C"/>
  <text x="14" y="20" font-size="10" font-weight="900" fill="#E2B65A" font-family="-apple-system, system-ui, 'Segoe UI', Roboto, sans-serif">${back ? 'CNIC · BACK (SAMPLE)' : 'CNIC · FRONT (SAMPLE)'}</text>
  ${back ? html`<rect x="14" y="44" width="222" height="10" rx="3" fill="#c5d3c6"/><rect x="14" y="62" width="180" height="10" rx="3" fill="#c5d3c6"/><rect x="14" y="98" width="222" height="40" rx="4" fill="#fff"/>${Array.from({ length: 40 }, (_, i) => html`<rect x=${18 + i * 5.4} y="102" width=${i % 3 ? 2 : 3.5} height="32" fill="#1D2B22"/>`)}`
    : html`<rect x="14" y="42" width="62" height="78" rx="6" fill="#c5d3c6"/><circle cx="45" cy="70" r="14" fill="#9fb3a2"/><path d="M24 116a21 21 0 0 1 42 0" fill="#9fb3a2"/>
      <rect x="90" y="46" width="120" height="10" rx="3" fill="#c5d3c6"/><rect x="90" y="66" width="90" height="10" rx="3" fill="#c5d3c6"/><rect x="90" y="86" width="140" height="10" rx="3" fill="#c5d3c6"/><rect x="90" y="106" width="70" height="10" rx="3" fill="#c5d3c6"/>`}
</svg>`;

function KycScreen({ S, A, next }) {
  const re = S.kyc.status === 'reverify';
  // A check already with PGBX opens on its status instead of starting again
  const [step, setStep] = useState(LIVE && S.kyc.status === 'pending' ? 7 : 0);
  const timers = useRef([]); useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const later = (fn, ms) => timers.current.push(setTimeout(fn, ms));
  const [f, setF] = useState({ cnic: S.profile.cnic || '', name: S.profile.name || '', dob: S.profile.dob || '', expiry: S.kyc.expiry || '' });
  const [touched, setTouched] = useState({});
  const [shot, setShot] = useState({ front: false, back: false, selfie: false });
  const [busy, setBusy] = useState(false);
  const age = f.dob ? (Date.now() - Date.parse(f.dob)) / (365.25 * 86400e3) : 0;
  const errs = { cnic: f.cnic.replace(/\D/g, '').length !== 13, name: f.name.trim().length < 3, dob: !(age >= 18 && age < 120), expiry: f.expiry !== 'lifetime' && !(Date.parse(f.expiry) > Date.now()) };
  const msgs = { cnic: 'Enter all 13 digits of your CNIC.', name: 'Enter your full name as printed on your CNIC.', dob: f.dob ? 'You must be 18 or older.' : 'Enter your date of birth.', expiry: f.expiry ? 'This CNIC has expired.' : 'Enter the expiry date.' };
  const ok = !Object.values(errs).some(Boolean);
  const show = k => (touched[k] || touched.all) && errs[k];
  const capture = k => { setBusy(true); later(() => { setShot(s => ({ ...s, [k]: true })); setBusy(false); }, 1500); };
  const [result, setResult] = useState(null);
  // Production: the details go to the server and the identity provider decides. The provider's own capture screens
  // (CNIC photos and selfie) open here once PGBX chooses a provider; the demo build simulates them.
  const submit = LIVE
    ? async () => { setStep(5); try { const r = await A.submitKycLive(f); setResult(r); setStep(r.status === 'verified' ? 6 : 7); } catch (e) { setResult({ status: 'error', reason: e.message }); setStep(7); } }
    : () => { setStep(5); A.submitKyc(f); later(() => { A.kycVerified(); setStep(6); }, 2600); };
  const titles = [re ? 'Verify your identity again' : 'Verify your identity', 'Your CNIC details', 'Front of your CNIC', 'Back of your CNIC', 'Take a selfie', 'Checking your details', 'You’re verified',
    result && result.status === 'failed' ? 'We couldn’t verify you' : result && result.status === 'error' ? 'Something went wrong' : 'We’re checking your details'];
  const Frame = (k, back) => html`<div class="idframe">
    <span class="cn a"></span><span class="cn b"></span><span class="cn c"></span><span class="cn d"></span>
    ${shot[k] ? html`<${IdCardArt} back=${back} /><span class="okmark"><${Icon} n="check" c="sm"/></span>`
      : busy ? html`<span class="scanline"></span><span>Hold steady…</span>` : html`<span>Place the ${back ? 'back' : 'front'} of your CNIC inside the frame</span>`}
  </div>`;
  // The phone's back gesture goes to the previous step, like the back button, instead of abandoning the check
  useEffect(() => { A.guard(step > 0 && step < 5 ? () => setStep(x => Math.max(0, x - 1)) : null); return () => A.guard(null); }, [step]);
  const F = (k, label, input) => html`<label class="field"><span class="lbl">${label}</span>${input}${show(k) && html`<div class="hint err">${msgs[k]}</div>`}</label>`;
  return html`<div class="page">
    <${TopBar} title=${step < 5 ? (LIVE ? `Step ${Math.min(step + 1, 2)} of 2` : `Step ${Math.min(step + 1, 5)} of 5`) : 'Identity'} onBack=${step > 0 && step < 5 ? () => setStep(step - 1) : A.back} />
    <div class="scroll">
      <div class="kprog" role="progressbar" aria-valuemin="0" aria-valuemax="6" aria-valuenow=${step}><i style=${{ transform: `scaleX(${Math.min(1, step / 6)})` }}></i></div>
      <div class="pad step-in" key=${step} style="margin-top:24px">
        <h2 style="font-size:24px">${titles[step]}</h2>
        ${step === 0 && html`<p class="muted" style="margin-top:8px">${re ? 'You changed your identity details, so PGBX needs to check them again before your next purchase.' : 'PGBX checks your identity once, before your first purchase. It takes about 2 minutes.'}</p>
          <div class="group" style="margin:20px 0 0">${[['Your CNIC details', 'Number, name, date of birth and expiry'], ...(LIVE ? [] : [['Photos of your CNIC', 'Front and back'], ['A selfie', 'Matched to your CNIC photo']])].map(([t, d], i) => html`<div class="row"><span class="kn">${i + 1}</span><div class="rt"><b>${t}</b><span>${d}</span></div></div>`)}</div>
          <p class="small muted" style="margin-top:12px">Your details are encrypted and used only to verify your identity.${LIVE ? '' : ' We’ll ask to use your camera for the photos.'}</p>
          <button class="btn btn-primary" style="margin-top:24px" onClick=${() => setStep(1)}>Start</button>`}
        ${step === 1 && html`<div>
          ${F('cnic', 'CNIC number', html`<input class=${'inp' + (show('cnic') ? ' bad' : '')} inputmode="numeric" autocomplete="off" placeholder="00000-0000000-0" value=${fmtCnic(f.cnic)} onBlur=${() => setTouched(t => ({ ...t, cnic: true }))} onInput=${e => setF({ ...f, cnic: fmtCnic(e.target.value) })} />`)}
          ${F('name', 'Full name, as on your CNIC', html`<input class=${'inp' + (show('name') ? ' bad' : '')} autocomplete="name" value=${f.name} onBlur=${() => setTouched(t => ({ ...t, name: true }))} onInput=${e => setF({ ...f, name: e.target.value })} />`)}
          <div class="grid2">
            ${F('dob', 'Date of birth', html`<input class=${'inp' + (show('dob') ? ' bad' : '')} type="date" autocomplete="bday" value=${f.dob} onBlur=${() => setTouched(t => ({ ...t, dob: true }))} onInput=${e => setF({ ...f, dob: e.target.value })} />`)}
            ${F('expiry', 'CNIC expiry', f.expiry === 'lifetime' ? html`<div class="inp" style="display:flex;align-items:center">Lifetime</div>`
              : html`<input class=${'inp' + (show('expiry') ? ' bad' : '')} type="date" value=${f.expiry} onBlur=${() => setTouched(t => ({ ...t, expiry: true }))} onInput=${e => setF({ ...f, expiry: e.target.value })} />`)}
          </div>
          <button class="check" style="margin-top:8px" onClick=${() => setF({ ...f, expiry: f.expiry === 'lifetime' ? '' : 'lifetime' })} role="checkbox" aria-checked=${f.expiry === 'lifetime'}>
            <span class=${'cbox' + (f.expiry === 'lifetime' ? ' on' : '')} aria-hidden="true"><${Icon} n="check"/></span> My CNIC has no expiry date (lifetime)</button>
          <button class="btn btn-primary" style="margin-top:24px" onClick=${() => (!ok ? setTouched({ all: true }) : LIVE ? submit() : setStep(2))}>${LIVE ? 'Submit for verification' : 'Continue'}</button></div>`}
        ${(step === 2 || step === 3) && html`<p class="muted" style="margin-top:8px">Use good light and avoid glare. All four corners should be visible.</p>
          ${Frame(step === 2 ? 'front' : 'back', step === 3)}
          ${!LIVE && html`<p class="tiny muted" style="text-align:center;margin-top:8px">Demo: the camera is simulated and no photo is taken.</p>`}
          <div style="margin-top:16px">${shot[step === 2 ? 'front' : 'back']
            ? html`<button class="btn btn-primary" onClick=${() => setStep(step + 1)}>Continue</button>`
            : html`<button class="btn btn-primary" disabled=${busy} onClick=${() => capture(step === 2 ? 'front' : 'back')}>${busy ? html`<span class="spin"></span> Capturing` : html`<${Icon} n="camera" c="sm"/> Capture`}</button>`}</div>`}
        ${step === 4 && html`<p class="muted" style="margin-top:8px">Fit your face inside the circle. Remove glasses and look at the camera.</p>
          <div class=${'selfie' + (shot.selfie ? ' ok' : '')}>
            ${busy && html`<svg class="ring" viewBox="0 0 200 200"><circle cx="100" cy="100" r="96" stroke="rgba(255,255,255,.12)"/><circle class="pr" cx="100" cy="100" r="96" pathLength="1"/></svg>`}
            ${shot.selfie ? html`<span style="color:#7FD8A4"><svg width="72" height="72" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d=${PATHS.check}/></svg></span>`
              : html`<svg width="112" height="132" viewBox="0 0 120 140" fill="none" stroke="#E2B65A" stroke-width="2" stroke-dasharray="5 6" opacity=".7"><ellipse cx="60" cy="62" rx="40" ry="52"/><path d="M20 140c4-18 20-26 40-26s36 8 40 26"/></svg>`}
          </div>
          <p class="small muted" style="text-align:center;margin-top:12px" role="status">${shot.selfie ? 'Selfie captured' : busy ? 'Hold still…' : ''}</p>
          <div style="margin-top:16px">${shot.selfie ? html`<button class="btn btn-primary" onClick=${submit}>Submit for verification</button>`
            : html`<button class="btn btn-primary" disabled=${busy} onClick=${() => capture('selfie')}>${busy ? html`<span class="spin"></span> Capturing` : html`<${Icon} n="camera" c="sm"/> Take selfie`}</button>`}</div>`}
        ${step === 5 && html`<div style="text-align:center;padding-top:40px" role="status"><div class="spinner" style="margin:0 auto"></div>
          <p class="muted" style="margin-top:16px">Checking your CNIC and selfie. This usually takes less than a minute.</p></div>`}
        ${step === 7 && html`<div style="text-align:center;padding-top:24px">
          <div class=${'mark' + (result && result.status === 'failed' ? ' danger' : ' warning')}><${Icon} n=${result && result.status === 'failed' ? 'x' : 'clock'}/></div>
          <p class="muted" style="margin-top:16px">${(result && result.reason) || 'A PGBX team member will review your check, usually within one working day. We’ll notify you.'}</p></div>
          ${result && (result.status === 'failed' || result.status === 'error')
            ? html`<button class="btn btn-primary" style="margin-top:24px" onClick=${() => setStep(1)}>Check my details</button><button class="btn btn-tertiary" onClick=${A.back}>Not now</button>`
            : html`<button class="btn btn-primary" style="margin-top:24px" onClick=${A.back}>Done</button>`}`}
        ${step === 6 && html`<div style="text-align:center;padding-top:24px">
          <div class="mark"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${PATHS.check} pathLength="1"/></svg></div>
          <p class="muted" style="margin-top:16px">${next === 'pay' ? 'You can now complete your purchase.' : 'You can now buy gold and silver.'}</p>
          ${!LIVE && html`<p class="tiny muted" style="margin-top:8px">Demo: verification always passes. A real check can also fail or go to manual review.</p>`}</div>
          <button class="btn btn-primary" style="margin-top:24px" onClick=${() => A.kycFinish(next)}>${next === 'pay' ? 'Continue to payment' : 'Done'}</button>`}
      </div>
    </div>
  </div>`;
}

function ProfileScreen({ S, A }) {
  const [f, setF] = useState({ ...S.profile, phone: S.phone || '' });
  const idChanged = ['name', 'cnic', 'dob'].some(k => (f[k] || '') !== (S.profile[k] || ''));
  const dirty = idChanged || (f.address || '') !== (S.profile.address || '') || f.phone !== (S.phone || '');
  const phoneBad = !!f.phone && !PK_MOBILE.test(f.phone);
  const nameBad = f.name.trim().length < 3;
  const cnicBad = !!f.cnic && f.cnic.replace(/\D/g, '').length !== 13;
  const age = f.dob ? (Date.now() - Date.parse(f.dob)) / (365.25 * 86400e3) : null;
  const dobBad = !!f.dob && !(age >= 18 && age < 120);
  // Leaving with unsaved edits asks first, whichever way the customer leaves (back, tab bar or the phone's back gesture)
  useEffect(() => {
    A.guard(dirty ? cont => A.confirm({ title: 'Discard your changes?', body: 'Your edits to personal details haven’t been saved.', confirm: 'Discard changes', cancel: 'Keep editing', danger: true, onConfirm: cont }) : null);
    return () => A.guard(null);
  }, [dirty]);
  return html`<div class="page">
    <${TopBar} title="Personal details" onBack=${A.back} />
    <div class="scroll">
      <div class="sec-h"><h3>Identity</h3></div>
      <div class="card">
        <label class="field" style="margin-top:0"><span class="lbl">Full name</span><input class=${'inp' + (nameBad ? ' bad' : '')} autocomplete="name" value=${f.name} onInput=${e => setF({ ...f, name: e.target.value })} />
          ${nameBad && html`<div class="hint err">Enter your full name.</div>`}</label>
        <label class="field"><span class="lbl">CNIC number</span><input class=${'inp' + (cnicBad ? ' bad' : '')} inputmode="numeric" placeholder="Added during verification" value=${fmtCnic(f.cnic || '')} onInput=${e => setF({ ...f, cnic: fmtCnic(e.target.value) })} />
          ${cnicBad && html`<div class="hint err">Enter all 13 digits of your CNIC.</div>`}</label>
        <label class="field"><span class="lbl">Date of birth</span><input class=${'inp' + (dobBad ? ' bad' : '')} type="date" autocomplete="bday" value=${f.dob || ''} onInput=${e => setF({ ...f, dob: e.target.value })} />
          ${dobBad && html`<div class="hint err">${age < 18 ? 'You must be 18 or older.' : 'Check your date of birth.'}</div>`}</label>
        ${idChanged && S.kyc.status === 'verified' && html`<div class="notice warning" style="margin:16px 0 0;width:100%"><${Icon} n="alert" c="sm"/><span>Changing your identity details means PGBX must verify you again. Buying is paused until then.</span></div>`}
      </div>
      <section class="sec">
        <div class="sec-h"><h3>Contact</h3></div>
        <div class="card">
          <div><span class="small muted">Email</span><b style="display:block;margin-top:2px;overflow-wrap:anywhere">${S.loginEmail || DEMO_EMAIL}</b><div class="hint">You log in with this email.</div></div>
          <label class="field"><span class="lbl">Mobile number (optional)</span>
            <span class=${'phone' + (phoneBad ? ' bad' : '')}><span class="cc">+92</span><input type="tel" inputmode="numeric" autocomplete="tel-national" placeholder="300 1234567" value=${f.phone} onInput=${e => setF({ ...f, phone: e.target.value.replace(/\D/g, '').replace(/^92/, '').replace(/^0/, '').slice(0, 10) })} /></span>
            ${phoneBad ? html`<div class="hint err">Enter a valid Pakistani mobile number, for example 300 1234567.</div>` : S.phone && f.phone !== S.phone ? html`<div class="hint">Selling and collecting pause for 24 hours after you change your number.</div>` : html`<div class="hint">So PGBX can call you about an order</div>`}</label>
          <label class="field"><span class="lbl">Address (optional)</span><textarea class="inp" rows="2" autocomplete="street-address" placeholder="House, street, area, city" value=${f.address || ''} onInput=${e => setF({ ...f, address: e.target.value })}></textarea></label>
        </div>
      </section>
      <div class="pad" style="margin-top:24px"><button class="btn btn-primary" disabled=${!dirty || phoneBad || nameBad || cnicBad || dobBad || S.sending} aria-busy=${!!S.sending} onClick=${() => A.saveProfile(f)}>${S.sending ? 'Saving…' : 'Save changes'}</button></div>
    </div>
  </div>`;
}

export { KycScreen, ProfileScreen };
