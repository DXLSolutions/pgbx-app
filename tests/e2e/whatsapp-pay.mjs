// In-app payment off, end to end in a browser against the local dev server (production app at /live, admin panel):
// the customer gets a final rate in chat, taps Pay and lands on WhatsApp with the reference; operations record the
// payment in the admin panel; the bar shows in the customer's wallet.
// Run: node tests/e2e/whatsapp-pay.mjs [shotsDir]     (needs Playwright with Chromium; not part of npm test)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { totp } from '../../server/security.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOTS = path.resolve(process.argv[2] || path.join(ROOT, 'tests/e2e/shots'));
fs.mkdirSync(SHOTS, { recursive: true });
const pw = await import(process.env.PLAYWRIGHT || 'playwright');
const { chromium } = pw.default || pw;
const results = [];
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`); };
const wait = ms => new Promise(r => setTimeout(r, ms));
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, 'wa-' + name + '.png') });
const text = page => page.evaluate(() => document.body.innerText);

const port = 8198, base = `http://127.0.0.1:${port}`;
const srv = spawn(process.execPath, ['dev/server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port), PAYMENT_PROVIDER: 'whatsapp' }, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
for (let i = 0; i < 100 && !/ops@pgbx\.test.*secret/.test(out); i++) await wait(200);
const opsSecret = /ops@pgbx\.test\s+password \S+\s+secret (\S+)/.exec(out)[1];
const supSecret = /support@pgbx\.test\s+password \S+\s+secret (\S+)/.exec(out)[1];
async function staffApi(email, password, secret) {
  const j = async (p, body, token) => (await fetch(base + '/api/v1' + p, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'x-real-ip': '10.5.5.' + Math.floor(Math.random() * 200), ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body && JSON.stringify(body) })).json();
  const { token } = await j('/staff/login', { email, password, cookie: false });
  await j('/staff/mfa', { code: totp(secret) }, token);
  return (p, body) => j(p, body, token);
}

const browser = await chromium.launch();
try {
  // ---------- customer: account, identity check, final rate ----------
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const opened = [];
  ctx.on('page', p => opened.push(p));
  await page.goto(base + '/live/'); await wait(2500);
  await page.locator('input[type=email]').fill('wa.buyer@example.com'); await page.locator('input[autocomplete$=password]').fill('gold-bar-24k');
  await page.getByRole('button', { name: 'Create account', exact: true }).click(); await wait(800);
  await page.getByRole('button', { name: 'I’ve confirmed my email', exact: true }).click(); await wait(2500);
  if (/I accept/.test(await text(page))) { await page.getByText('I accept').first().click(); await wait(500); }
  for (let k = 0; k < 2; k++) { for (const d of '2468') { await page.locator('.keypad .key', { hasText: new RegExp('^' + d) }).first().click(); await wait(120); } await wait(900); }
  await wait(2000);
  if (/Not now/.test(await text(page))) { await page.getByText('Not now').first().click(); await wait(500); }
  // identity check through the API with the app's own session (sandbox passes it)
  const kyc = await page.evaluate(async () => {
    const k = await (await fetch('/api/v1/kyc', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
    return (await (await fetch(`/api/v1/kyc/${k.check.id}/submit`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cnic: '4210177788991', name: 'Wa Buyer', dob: '1990-05-01', expiry: '2031-01-01' }) })).json()).status;
  });
  check('customer verified', kyc === 'verified', kyc);
  await page.reload(); await wait(3000);
  if (/PIN/.test(await text(page))) { for (const d of '2468') { await page.locator('.keypad .key', { hasText: new RegExp('^' + d) }).first().click(); await wait(120); } await wait(2000); }

  await page.locator('.tabbar .tab', { hasText: 'Buy' }).first().click(); await wait(1500);
  await page.locator('.row', { hasText: /gram|tola/ }).first().click(); await wait(1500);
  await page.getByRole('button', { name: /final rate/i }).first().click(); await wait(2000);
  for (const l of ['I understand', 'Continue', 'Got it']) if (await page.getByRole('button', { name: l, exact: true }).count()) { await page.getByRole('button', { name: l, exact: true }).first().click(); await wait(1200); }
  await shot(page, '01-chat');

  // support confirms the rate (the existing rate-chat feature, through its API)
  const sup = await staffApi('support@pgbx.test', 'dev-support', supSecret);
  const chats = await sup('/support/chats');
  const chat = (chats.chats || [])[0];
  check('rate chat reached support', !!chat, JSON.stringify(chats).slice(0, 120));
  const detail = await sup('/support/chats/' + chat.id);
  const conf = await sup(`/support/chats/${chat.id}/confirm`, { prices: detail.suggested.prices, minutes: 15, note: 'e2e' });
  check('support confirmed a final rate', !!(conf.confirmation && conf.confirmation.total_pkr), JSON.stringify(conf).slice(0, 160));
  await wait(6000);
  await shot(page, '02-confirmed');
  let t = await text(page);
  const payBtn = page.getByRole('button', { name: /on WhatsApp/ });
  check('the pay button says WhatsApp', (await payBtn.count()) > 0, t.match(/Pay[^\n]*/g)?.join(' / '));

  // ---------- paying: WhatsApp opens with the reference ----------
  await payBtn.first().click(); await wait(2000);                 // the chat's button opens the payment screen
  await shot(page, '02b-payment');
  check('the payment screen explains paying on WhatsApp', /Pay PGBX staff on WhatsApp/.test(await text(page)) && !/Mobile wallet/.test(await text(page)));
  await page.getByRole('button', { name: /on WhatsApp/ }).first().click(); await wait(4000);
  const waUrl = opened.length ? opened[0].url() : '';
  const msg = waUrl ? decodeURIComponent(new URL(waUrl).searchParams.get('text') || '') : '';
  check('WhatsApp opens with the PGBX number', /^https:\/\/(wa\.me\/923033521555|api\.whatsapp\.com\/send)/.test(waUrl), waUrl.slice(0, 60));
  const receipt = (msg.match(/PGBX-[A-Z0-9-]+/) || [])[0];
  check('the message carries the receipt and amount', !!receipt && /Rs [\d,]+/.test(msg), msg);
  for (const p of opened) await p.close();
  await page.bringToFront(); await wait(2000);
  await shot(page, '03-waiting');
  t = await text(page);
  check('the receipt screen says to pay staff on WhatsApp', /Waiting for your payment/.test(t) && /WhatsApp/.test(t), t.slice(0, 200).replace(/\n/g, ' | '));

  // ---------- operations record it in the admin panel ----------
  const admin = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const ap = await admin.newPage();
  ap.on('pageerror', e => errors.push('admin: ' + e.message));
  await ap.goto(base + '/admin/'); await wait(1500);
  await ap.locator('input[type=email]').fill('ops@pgbx.test'); await ap.locator('input[type=password]').fill('dev-ops');
  await ap.getByRole('button', { name: 'Continue' }).click(); await wait(1200);
  await ap.locator('input').first().fill(totp(opsSecret)); await ap.keyboard.press('Enter'); await wait(2000);
  await shot(ap, '04-admin-overview');
  check('overview counts the payment waiting', /WhatsApp payments to record\s*1/.test(await text(ap)));
  await ap.goto(base + '/admin/#payments'); await wait(2000);
  await shot(ap, '05-admin-payments');
  t = await text(ap);
  check('the payment is listed with its receipt', t.includes(receipt), t.slice(0, 300).replace(/\n/g, ' | '));
  await ap.getByRole('button', { name: 'Record payment' }).first().click(); await wait(600);
  await ap.getByLabel('Bank or wallet transaction reference').fill('HBL-TRX-445566');
  await shot(ap, '06-admin-record');
  await ap.locator('.modal').getByRole('button', { name: 'Record payment' }).click(); await wait(2000);
  t = await text(ap);
  check('recording credits the customer', /Payment recorded\. The customer’s account is updated/.test(t) && /No payments waiting/.test(t), t.slice(0, 200).replace(/\n/g, ' | '));
  await shot(ap, '07-admin-done');

  // ---------- the customer sees the bar ----------
  await page.reload(); await wait(3000);
  if (/PIN/.test(await text(page))) { for (const d of '2468') { await page.locator('.keypad .key', { hasText: new RegExp('^' + d) }).first().click(); await wait(120); } await wait(2500); }
  await page.locator('.tabbar .tab', { hasText: 'Wallet' }).first().click(); await wait(2000);
  await shot(page, '08-wallet');
  t = await text(page);
  check('the bar is in the customer’s wallet', /1 gram|1 g\b|Gold/i.test(t) && !/Your wallet is empty/i.test(t), t.slice(0, 200).replace(/\n/g, ' | '));
  const n = await page.evaluate(async () => (await (await fetch('/api/v1/notifications')).json()).notifications.map(x => x.title));
  check('the customer is told the purchase is confirmed', n.includes('Purchase confirmed'), n.join(', '));
  check('no script errors', !errors.length, errors.join(' / '));
} finally {
  await browser.close(); srv.kill();
}
const failed = results.filter(x => !x).length;
console.log(`\n${results.length - failed} passed, ${failed} failed. Screenshots: ${SHOTS}`);
process.exit(failed ? 1 : 0);
