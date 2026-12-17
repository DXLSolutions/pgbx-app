// No login before the email is confirmed: the production app (/live) with its real Firebase code against a stand-in for
// Firebase's servers, and the real server checking the tokens. No account is created and no email is sent anywhere.
// Run: node tests/e2e/verified-email.mjs [shotsDir]     (needs Playwright with Chromium and openssl; not part of npm test)
import { spawn, execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOTS = path.resolve(process.argv[2] || path.join(ROOT, 'tests/e2e/shots'));
fs.mkdirSync(SHOTS, { recursive: true });
const pw = await import(process.env.PLAYWRIGHT || 'playwright').catch(() => import('/opt/node-tools/node_modules/playwright/index.mjs'));
const { chromium } = pw.default || pw;
let failed = 0;
const check = (name, ok, detail = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`); };
const wait = ms => new Promise(r => setTimeout(r, ms));

// A key pair standing in for Google's signing keys, and a server that trusts it
const PROJECT = 'pgbx-test', PORT = 8198;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-e2e-'));
const at = f => path.join(dir, f);
fs.writeFileSync(at('o.cnf'), '[req]\ndistinguished_name=dn\n[dn]\n');
execFileSync('openssl', ['req', '-x509', '-config', at('o.cnf'), '-newkey', 'rsa:2048', '-nodes', '-keyout', at('k.pem'), '-out', at('c.pem'), '-days', '1', '-subj', '/CN=test'], { stdio: 'ignore' });
const KEY = fs.readFileSync(at('k.pem'), 'utf8');
fs.writeFileSync(at('keys.mjs'), `import { firebaseKeys } from ${JSON.stringify(pathToFileURL(path.join(ROOT, 'server/providers.mjs')).href)};
firebaseKeys.fetch = async () => ({ keys: { kid1: ${JSON.stringify(fs.readFileSync(at('c.pem'), 'utf8'))} }, maxAge: 3600 });`);
const srv = spawn(process.execPath, ['--import', pathToFileURL(at('keys.mjs')).href, 'dev/server.mjs'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, PORT: String(PORT), FIREBASE_WEB_CONFIG: JSON.stringify({ apiKey: 'AIza-test', authDomain: PROJECT + '.firebaseapp.com', projectId: PROJECT, appId: '1:1:web:1' }) } });
let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
for (let i = 0; i < 100 && !out.includes('dev server'); i++) await wait(200);

// The stand-in for Firebase
const users = new Map(); let emails = 0;
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
function idToken(u) {
  const now = Math.floor(Date.now() / 1000);
  const t = b64({ alg: 'RS256', kid: 'kid1', typ: 'JWT' }) + '.' + b64({ iss: 'https://securetoken.google.com/' + PROJECT, aud: PROJECT, auth_time: now, iat: now, exp: now + 3600, sub: u.uid, user_id: u.uid,
    email: u.email, email_verified: u.verified, firebase: { sign_in_provider: 'password' } });
  return t + '.' + crypto.sign('RSA-SHA256', Buffer.from(t), KEY).toString('base64url');
}
function firebase(method, b) {
  const no = message => [400, { error: { code: 400, message } }];
  const session = u => [200, { localId: u.uid, email: u.email, idToken: idToken(u), refreshToken: 'r-' + u.uid, expiresIn: '3600' }];
  const byToken = t => [...users.values()].find(u => u.uid === JSON.parse(Buffer.from(t.split('.')[1], 'base64url')).sub);
  if (method === 'signUp') { if (users.has(b.email)) return no('EMAIL_EXISTS'); const u = { uid: 'u' + (users.size + 1), email: b.email, password: b.password, verified: false }; users.set(b.email, u); return session(u); }
  if (method === 'signInWithPassword') { const u = users.get(b.email); return u && u.password === b.password ? session(u) : no('INVALID_LOGIN_CREDENTIALS'); }
  if (method === 'lookup') { const u = byToken(b.idToken); return [200, { users: [{ localId: u.uid, email: u.email, emailVerified: u.verified, providerUserInfo: [{ providerId: 'password', email: u.email, federatedId: u.email, rawId: u.email }] }] }]; }
  if (method === 'sendOobCode') { emails++; return [200, { email: b.email }]; }
  return no('UNEXPECTED_' + method);
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
const page = await ctx.newPage(); const errors = []; const logins = [];
page.on('pageerror', e => errors.push(e.message));
page.on('response', r => { if (r.url().endsWith('/auth/login')) logins.push(r.status()); });   // every login the server was asked for
await page.route(/^https:\/\/pgbx-exchange\.vercel\.app\//, async route => {
  const u = new URL(route.request().url());
  const r = await route.fetch({ url: `http://127.0.0.1:${PORT}${u.pathname}${u.search}` });
  await route.fulfill({ response: r });
});
await page.route(/^https:\/\/identitytoolkit\.googleapis\.com\//, async route => {
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
  const [status, body] = firebase(new URL(route.request().url()).pathname.split(':').pop(), route.request().postDataJSON() || {});
  await route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) });
});
const text = () => page.evaluate(() => document.body.innerText);
const button = name => page.getByRole('button', { name, exact: true });
const email = page.locator('input[type=email]'), password = page.locator('input[autocomplete$=password]');
const ADDRESS = 'new.customer@example.com', PASSWORD = 'gold-bar-24k';
try {
  await page.goto(`http://127.0.0.1:${PORT}/live/`); await wait(2500);
  await email.fill(ADDRESS); await password.fill(PASSWORD); await button('Create account').click(); await wait(1500);
  check('signing up sends the link and opens nothing', /Confirm your email/.test(await text()) && emails === 1 && !logins.length, `${emails} email(s)`);
  await button('I’ve confirmed my email').click(); await wait(1200);
  check('the button doesn’t let an unconfirmed email in', /isn’t confirmed yet/.test(await text()) && !logins.length && emails === 1);
  await page.screenshot({ path: path.join(SHOTS, '20-not-confirmed.png') });

  await page.reload(); await wait(2500);                                       // the app was closed in between
  if (await button('I already have an account').count()) { await button('I already have an account').click(); await wait(400); }
  await email.fill(ADDRESS); await password.fill('wrong-pass-1'); await button('Log in').click(); await wait(1200);
  check('a wrong password is refused', /email or password is incorrect/.test(await text()));
  await password.fill(PASSWORD); await button('Log in').click(); await wait(1500);
  check('logging in unconfirmed: no way in, a fresh link instead', /Confirm your email/.test(await text()) && emails === 2 && !logins.length, `${emails} emails`);
  const direct = await fetch(`http://127.0.0.1:${PORT}/api/v1/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ firebaseToken: idToken(users.get(ADDRESS)), cookie: false }) });
  check('the server itself refuses it too, without the app', direct.status === 403 && (await direct.json()).error === 'EMAIL_NOT_VERIFIED');
  await wait(6000);
  check('waiting alone doesn’t open it', /Confirm your email/.test(await text()) && !logins.length);

  users.get(ADDRESS).verified = true;                                          // the customer opens the link
  await page.getByText('Create your PIN').waitFor({ timeout: 15000 });
  check('once the link is opened the app logs in by itself', logins.length === 1 && logins[0] === 200, logins.join());
  await page.screenshot({ path: path.join(SHOTS, '21-confirmed.png') });
  check('no script errors', !errors.length, errors.join(' | ').slice(0, 300));
} catch (e) { check('ran to the end', false, e.message.split('\n')[0]); await page.screenshot({ path: path.join(SHOTS, 'zz-failure.png') }); console.log((await text()).slice(0, 400)); }
await browser.close(); srv.kill(); fs.rmSync(dir, { recursive: true, force: true });
console.log(failed ? `\n${failed} failed` : '\nAll passed');
process.exit(failed ? 1 : 0);
