// Firebase login (email and password, or Google): the server opens a session only for a genuine, fresh Firebase ID
// token with a confirmed email.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createMemoryDb } from '../server/memory-db.mjs';

const PROJECT = 'pgbx-test';
Object.assign(process.env, { FIREBASE_WEB_CONFIG: JSON.stringify({ apiKey: 'AIza-test', authDomain: PROJECT + '.firebaseapp.com', projectId: PROJECT, appId: '1:1:web:1' }),
  PAYMENT_PROVIDER: 'sandbox', KYC_PROVIDER: 'sandbox', CRON_SECRET: 'cron-test' });
process.env.AUTH_TEST_MODE = '1';                               // ignored once Firebase is set up
const { handle } = await import('../server/api.mjs');
const { firebaseKeys, verifyFirebaseToken } = await import('../server/providers.mjs');

// A key pair and certificate standing in for Google's signing keys
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-'));
fs.writeFileSync(path.join(dir, 'o.cnf'), '[req]\ndistinguished_name=dn\n[dn]\n');          // not the machine's own config, which may be missing
execFileSync('openssl', ['req', '-x509', '-config', path.join(dir, 'o.cnf'), '-newkey', 'rsa:2048', '-nodes', '-keyout', path.join(dir, 'k.pem'), '-out', path.join(dir, 'c.pem'), '-days', '1', '-subj', '/CN=test'], { stdio: 'ignore' });
const KEY = fs.readFileSync(path.join(dir, 'k.pem'), 'utf8'), CERT = fs.readFileSync(path.join(dir, 'c.pem'), 'utf8');
const other = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
firebaseKeys.fetch = async () => ({ keys: { kid1: CERT }, maxAge: 3600 });

const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
function token(claims = {}, { kid = 'kid1', key = KEY } = {}) {
  const now = Math.floor(Date.now() / 1000);
  const body = { iss: 'https://securetoken.google.com/' + PROJECT, aud: PROJECT, auth_time: now - 5, iat: now - 5, exp: now + 3600, sub: 'uid-1',
    email: 'Ayesha@Example.com', email_verified: true, name: 'Ayesha Khan', firebase: { sign_in_provider: 'password' }, ...claims };
  const head = b64({ alg: 'RS256', kid, typ: 'JWT' }) + '.' + b64(body);
  return head + '.' + crypto.sign('RSA-SHA256', Buffer.from(head), key).toString('base64url');
}

let db, server, base;
async function call(method, p, body, ip = '10.20.0.1') {
  const r = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', 'x-real-ip': ip }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => null) };
}
before(async () => {
  db = await createMemoryDb();
  server = http.createServer((req, res) => handle(req, res, { db, fetchRates: async () => ({ ok: false }) }));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await db.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const at = s => Math.floor(Date.now() / 1000) + s;
test('a genuine token proves exactly its own email', async () => {
  assert.deepEqual(await verifyFirebaseToken(token(), PROJECT), { uid: 'uid-1', email: 'ayesha@example.com', verified: true, provider: 'password', name: 'Ayesha Khan' });
  for (const [why, claims, opts] of [
    ['another project', { aud: 'other-project' }], ['another issuer', { iss: 'https://securetoken.google.com/other' }], ['expired', { exp: at(-1) }],
    ['an old sign-in', { auth_time: at(-3600) }], ['no user', { sub: '' }], ['no email', { email: undefined }],
    ['a phone login', { firebase: { sign_in_provider: 'phone' } }], ['an anonymous login', { firebase: { sign_in_provider: 'anonymous' } }], ['no method', { firebase: undefined }],
    ['a forged signature', {}, { key: other }], ['an unknown key', {}, { kid: 'unknown' }],
  ]) assert.equal(await verifyFirebaseToken(token(claims, opts), PROJECT), null, why);
  const [h, , s] = token().split('.');
  assert.equal(await verifyFirebaseToken(h + '.' + b64({ aud: PROJECT, email: 'victim@example.com' }) + '.' + s, PROJECT), null);   // edited claims
  assert.equal(await verifyFirebaseToken('not-a-token', PROJECT), null);
});

const login = (claims, extra = {}) => call('POST', '/api/v1/auth/login', { firebaseToken: token(claims), cookie: false, terms: '1.0', ...extra });
test('an email opens an account only once confirmed; Google and password reach the same account', async () => {
  const cfg = (await call('GET', '/api/v1/config')).data;
  assert.equal(cfg.login.mode, 'firebase'); assert.equal(cfg.login.firebase.projectId, PROJECT);
  const un = await login({ email_verified: false });
  assert.equal(un.status, 403); assert.equal(un.data.error, 'EMAIL_NOT_VERIFIED');
  assert.equal((await db.one(`select count(*)::int n from customers where login_email is not null`)).n, 0);
  assert.equal((await call('POST', '/api/v1/auth/login', { testEmail: 'ayesha@example.com' })).data.error, 'LOGIN_FAILED');        // no test login next to Firebase
  const [a, b] = await Promise.all([login(), login()]);                                                                              // a double tap
  assert.equal(a.status, 200, JSON.stringify(a.data)); assert.equal(a.data.customer.id, b.data.customer.id);
  const g = await login({ firebase: { sign_in_provider: 'google.com' } });
  assert.equal(g.data.customer.id, a.data.customer.id); assert.equal(g.data.customer.isNew, false);
  const c = await db.one(`select login_email, email, name, phone, terms_version from customers where id = $1`, [a.data.customer.id]);
  assert.deepEqual(c, { login_email: 'ayesha@example.com', email: 'ayesha@example.com', name: 'Ayesha Khan', phone: null, terms_version: '1.0' });
});

test('an account from the mobile-number days isn’t handed to whoever has the contact email typed into it', async () => {
  const old = (await db.one(`insert into customers (phone, email) values ('3001234567', 'typed@example.com') returning id`)).id;
  const r = await login({ sub: 'uid-typed', email: 'typed@example.com' });
  assert.equal(r.data.customer.isNew, true); assert.notEqual(r.data.customer.id, old);
});

test('a session of an account without a confirmed email is refused everywhere', async () => {
  const r = await login({ sub: 'uid-s', email: 'session@example.com' });
  const me = () => fetch(base + '/api/v1/me', { headers: { Authorization: 'Bearer ' + r.data.token } });
  assert.equal((await me()).status, 200);
  await db.query(`update customers set login_email = null where id = $1`, [r.data.customer.id]);   // as accounts from the mobile-number days
  const no = await me();
  assert.equal(no.status, 401); assert.equal((await no.json()).error, 'SESSION_EXPIRED');
});

test('a new Firebase login for the same email keeps the account but pauses selling and collecting', async () => {
  const first = await login({ sub: 'uid-a', email: 'moved@example.com' });
  const second = await login({ sub: 'uid-b', email: 'moved@example.com' });
  assert.equal(second.data.customer.id, first.data.customer.id);
  const r = await fetch(base + '/api/v1/redemptions', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + second.data.token }, body: JSON.stringify({ productId: 'g-1g', units: 1, dealerId: 'd1' }) });
  assert.equal((await r.json()).error, 'IDENTITY_RECENTLY_CHANGED');
});

test('closing an account deletes its Firebase login, again later if Firebase fails, and never a login in use', async () => {
  const real = globalThis.fetch; let up = false; const deleted = [];
  process.env.FCM_SERVICE_ACCOUNT = JSON.stringify({ project_id: PROJECT, client_email: 'sa@test', private_key: KEY });
  globalThis.fetch = async (url, opts) => {
    if (String(url).includes('oauth2.googleapis.com')) return Response.json({ access_token: 'at', expires_in: 3600 });
    if (String(url).includes('accounts:delete')) { if (!up) return Response.json({}, { status: 503 }); deleted.push(JSON.parse(opts.body).localId); return Response.json({}); }
    return real(url, opts);
  };
  const close = tok => real(base + '/api/v1/account/close', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok }, body: '{}' }).then(r => r.json());
  const sweep = () => real(base + '/api/v1/cron/sweep', { headers: { Authorization: 'Bearer cron-test' } }).then(r => r.json());
  try {
    const one = await login({ sub: 'uid-close', email: 'close@example.com' }), two = await login({ sub: 'uid-back', email: 'back@example.com' });
    assert.equal((await close(one.data.token)).closed, true); assert.equal((await close(two.data.token)).closed, true);
    const row = await db.one(`select login_email, auth_uid, closed_email, closed_auth_uid from customers where id = $1`, [one.data.customer.id]);
    assert.deepEqual(row, { login_email: null, auth_uid: null, closed_email: 'close@example.com', closed_auth_uid: 'uid-close' });
    assert.equal((await login({ sub: 'uid-back', email: 'back@example.com' })).data.customer.isNew, true);      // came back before the deletion
    up = true;
    assert.deepEqual((await sweep()).closed_logins, { removed: 2, waiting: 0 });
    assert.deepEqual(deleted, ['uid-close']);
  } finally { globalThis.fetch = real; delete process.env.FCM_SERVICE_ACCOUNT; }
});
