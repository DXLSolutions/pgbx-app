// External providers behind small adapters. Each has a test mode for development that must be switched on
// explicitly, so a misconfigured production server can never accept fake logins, payments or identity checks.
//
//   Customer login    Firebase Auth       FIREBASE_WEB_CONFIG (the web app's public firebaseConfig, JSON): email + password, Google
//                                         GOOGLE_WEB_CLIENT_ID (public; Google login in the Android app)           (test: AUTH_TEST_MODE=1, any email)
//   Human check       Cloudflare Turnstile TURNSTILE_SITE_KEY, TURNSTILE_SECRET                              (optional; skipped when unset)
//   Payments          PAYMENT_PROVIDER + PAYMENT_WEBHOOK_SECRET (HMAC-SHA256 signed webhooks)                 (test: PAYMENT_PROVIDER=sandbox)
//                     Unset or "whatsapp": no in-app payment; the customer pays PGBX staff on WhatsApp (PAYMENT_WHATSAPP,
//                     default the PGBX number) and staff record it in the admin panel (WhatsApp payments)
//   Identity checks   KYC_PROVIDER + KYC_WEBHOOK_SECRET                                                       (test: KYC_PROVIDER=sandbox)
//   Push              Firebase Cloud Messaging (Android and iOS) FCM_SERVICE_ACCOUNT (JSON)                    (unset: notifications stay in the app)
import crypto from 'node:crypto';

const env = k => process.env[k] || '';

async function fetchJson(url, opts = {}, ms = 10000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { ...opts, signal: ctl.signal });
    const d = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, data: d };
  } finally { clearTimeout(t); }
}

// ---------- customer login (Firebase Authentication) ----------
// The app signs the customer in with Firebase (email and password, or Google) and hands the server Firebase's signed ID
// token; passwords never reach PGBX. The server checks the signature against Google's published keys, the project and
// the times before opening a PGBX session.
export function firebaseConfig() {
  try { const c = JSON.parse(env('FIREBASE_WEB_CONFIG') || 'null'); return c && /^[a-z0-9-]+$/.test(c.projectId) && c.apiKey && c.appId ? c : null; }
  catch (e) { return null; }
}
const GOOGLE_KEYS = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let googleKeys = { at: 0, maxAge: 0, keys: {} };
export const firebaseKeys = { fetch: async () => {       // replaceable in tests
  const r = await fetch(GOOGLE_KEYS, { signal: AbortSignal.timeout(8000) });
  const maxAge = Number((/max-age=(\d+)/.exec(r.headers.get('cache-control') || '') || [])[1] || 3600);
  return { keys: await r.json(), maxAge };
} };
async function keyFor(kid) {
  if (!googleKeys.keys[kid] || Date.now() - googleKeys.at > googleKeys.maxAge * 1000) {
    const k = await firebaseKeys.fetch().catch(() => null);
    if (k && k.keys) googleKeys = { at: Date.now(), maxAge: Math.min(k.maxAge, 21600), keys: k.keys };
  }
  return googleKeys.keys[kid] || null;
}
const b64json = s => JSON.parse(Buffer.from(s, 'base64url').toString('utf8'));
// Returns who signed in, or null when the token isn't genuine, fresh and from one of the two sign-in methods
export async function verifyFirebaseToken(token, projectId) {
  if (typeof token !== 'string' || token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  let head, claims;
  try { head = b64json(parts[0]); claims = b64json(parts[1]); } catch (e) { return null; }
  if (head.alg !== 'RS256' || typeof head.kid !== 'string') return null;
  const pem = await keyFor(head.kid);
  if (!pem) return null;
  let ok = false;
  try { ok = crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), new crypto.X509Certificate(pem).publicKey, Buffer.from(parts[2], 'base64url')); }
  catch (e) { return null; }
  const now = Math.floor(Date.now() / 1000);
  if (!ok || claims.aud !== projectId || claims.iss !== 'https://securetoken.google.com/' + projectId) return null;
  if (!(claims.exp > now) || !(claims.iat <= now + 300) || !(claims.auth_time <= now + 300) || typeof claims.sub !== 'string' || !claims.sub) return null;
  if (now - claims.auth_time > 600) return null;                     // signed in during the last 10 minutes
  const provider = claims.firebase && claims.firebase.sign_in_provider;
  if (provider !== 'password' && provider !== 'google.com') return null;
  const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) return null;
  return { uid: claims.sub, email, verified: claims.email_verified === true, provider, name: typeof claims.name === 'string' ? claims.name.trim().slice(0, 100) : '' };
}

export const login = {
  get mode() { return firebaseConfig() ? 'firebase' : env('AUTH_TEST_MODE') === '1' ? 'test' : 'off'; },
  get googleClientId() { return env('GOOGLE_WEB_CLIENT_ID') || null; },
  async verify({ firebaseToken, testEmail }) {
    if (this.mode === 'firebase') return verifyFirebaseToken(firebaseToken, firebaseConfig().projectId);
    const email = typeof testEmail === 'string' ? testEmail.trim().toLowerCase() : '';
    if (this.mode !== 'test' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
    return { uid: 'test:' + email, email, verified: true, provider: 'password', name: '' };
  },
  // Closing a PGBX account also deletes its Firebase login. Answers true once the login is gone.
  async remove(uid) {
    if (uid.startsWith('test:')) return true;
    const c = firebaseConfig(); if (!c || !env('FCM_SERVICE_ACCOUNT')) return false;
    const sa = JSON.parse(env('FCM_SERVICE_ACCOUNT'));
    if (sa.project_id !== c.projectId) return false;
    const r = await fetchJson(`https://identitytoolkit.googleapis.com/v1/projects/${c.projectId}/accounts:delete`, {
      method: 'POST', headers: { Authorization: 'Bearer ' + await googleAccessToken(sa, 'https://www.googleapis.com/auth/identitytoolkit'), 'Content-Type': 'application/json' },
      body: JSON.stringify({ localId: uid }),
    });
    return r.ok || (r.data.error && r.data.error.message === 'USER_NOT_FOUND') || false;
  },
};

// ---------- human check before a login ----------
export const turnstile = {
  get siteKey() { return env('TURNSTILE_SITE_KEY') || null; },
  get enabled() { return !!env('TURNSTILE_SECRET'); },
  async verify(token, ip) {
    if (!this.enabled) return true;
    if (!token) return false;
    const r = await fetchJson('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ secret: env('TURNSTILE_SECRET'), response: token, remoteip: ip || '' }),
    }, 8000).catch(() => ({ data: {} }));
    return r.data && r.data.success === true;
  },
};

// ---------- payments ----------
// A real provider integration implements createIntent() (returns what the app needs to open the payment page) and
// posts signed results to /api/v1/payments/webhook. The sandbox lets development and tests complete payments directly.
const WA_WHAT = { order: 'my gold/silver order', micro: 'my $1 gold order', appraisal: 'my doorstep appraisal booking', gift: 'my gift order' };
export const payments = {
  get provider() { return env('PAYMENT_PROVIDER') || 'whatsapp'; },
  get sandbox() { return this.provider === 'sandbox'; },
  get whatsapp() { return this.provider === 'whatsapp'; },
  get whatsappNumber() { return (env('PAYMENT_WHATSAPP') || '923033521555').replace(/\D/g, ''); },
  get webhookSecret() { return env('PAYMENT_WEBHOOK_SECRET') || null; },
  // order: { id, kind ('order' when absent), ref, total_pkr }
  async createIntent(order) {
    if (this.sandbox) return { provider: 'sandbox', ref: 'sbx-' + order.id, action: { type: 'sandbox' } };
    if (this.whatsapp) {
      // The app opens this like a provider's payment page; build 9 already handles { type: 'redirect' }
      const text = `Assalam o Alaikum PGBX, I want to pay for ${WA_WHAT[order.kind || 'order']} ${order.ref}: Rs ${Number(order.total_pkr).toLocaleString('en-US')}. Please send me the payment details.`;
      return { provider: 'whatsapp', ref: order.ref, action: { type: 'redirect', url: `https://wa.me/${this.whatsappNumber}?text=${encodeURIComponent(text)}` } };
    }
    if (!this.provider) { const e = new Error('Payments aren’t available yet.'); e.status = 503; e.expose = true; throw e; }
    // Provider-specific: create the payment with the provider and return its redirect or SDK token.
    const e = new Error(`Payment provider "${this.provider}" is not implemented yet.`); e.status = 503; e.expose = true; throw e;
  },
};

// ---------- identity verification ----------
export const kyc = {
  get provider() { return env('KYC_PROVIDER') || null; },
  get sandbox() { return this.provider === 'sandbox'; },
  get webhookSecret() { return env('KYC_WEBHOOK_SECRET') || null; },
  // Sandbox decision rules for testing: names containing "review" go to manual review, "fail" fail, everything else passes.
  async decide({ name }) {
    if (!this.sandbox) return { status: 'submitted' };      // a real provider answers later through the webhook
    const n = String(name || '').toLowerCase();
    if (n.includes('review')) return { status: 'review', reason: 'Selfie match needs a person to check (sandbox)' };
    if (n.includes('fail')) return { status: 'failed', reason: 'Details did not match the CNIC record (sandbox)' };
    return { status: 'passed' };
  },
};

// ---------- push notifications (FCM HTTP v1; FCM also delivers to iOS through APNs) ----------
const accessTokens = new Map();                           // by scope
async function googleAccessToken(sa, scope) {
  const have = accessTokens.get(scope);
  if (have && have.exp > Date.now() + 60000) return have.value;
  const now = Math.floor(Date.now() / 1000);
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: sa.client_email, scope, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`;
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url');
  const r = await fetchJson('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
  });
  if (!r.ok) throw new Error('Google service account sign-in failed');
  accessTokens.set(scope, { value: r.data.access_token, exp: Date.now() + r.data.expires_in * 1000 });
  return r.data.access_token;
}
export const push = {
  get enabled() { return !!env('FCM_SERVICE_ACCOUNT'); },
  async send(token, { title, body, link }) {
    const sa = JSON.parse(env('FCM_SERVICE_ACCOUNT'));
    const access = await googleAccessToken(sa, 'https://www.googleapis.com/auth/firebase.messaging');
    const r = await fetchJson(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
      method: 'POST', headers: { Authorization: 'Bearer ' + access, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: { token, notification: { title, body }, data: { link: link ? JSON.stringify(link) : '' } } }),
    });
    return { ok: r.ok, gone: r.status === 404 || (r.data.error && r.data.error.status === 'UNREGISTERED') };
  },
};
