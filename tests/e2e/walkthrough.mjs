// Customer walkthrough of the production app (/live) on a phone-sized screen, against the local dev server.
// Run: node tests/e2e/walkthrough.mjs [shotsDir]     (needs Playwright with Chromium; not part of npm test)
// The production build calls https://pgbx-exchange.vercel.app; those calls are sent to the local server instead.
// Two runs: login switched on (test mode: any email) and login not switched on (no Firebase settings), where the app must say
// so plainly instead of blaming the customer's connection.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHOTS = path.resolve(process.argv[2] || path.join(ROOT, 'tests/e2e/shots'));
fs.mkdirSync(SHOTS, { recursive: true });
const pw = await import(process.env.PLAYWRIGHT || 'playwright').catch(() => import('/opt/node-tools/node_modules/playwright/index.mjs'));
const { chromium } = pw.default || pw;

const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`); };
const wait = ms => new Promise(r => setTimeout(r, ms));

async function server(port, env) {
  const p = spawn(process.execPath, ['dev/server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(port), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
  for (let i = 0; i < 100 && !out.includes('dev server'); i++) await wait(200);
  if (!out.includes('dev server')) throw new Error('dev server did not start:\n' + out);
  return p;
}

async function phone(browser, port) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  await page.route(/^https:\/\/pgbx-app\.vercel\.app\//, async route => {
    const u = new URL(route.request().url());
    const r = await route.fetch({ url: `http://127.0.0.1:${port}${u.pathname}${u.search}` });
    await route.fulfill({ response: r });
  });
  return { ctx, page, errors };
}

const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, name + '.png') });
const text = page => page.evaluate(() => document.body.innerText);
async function tapText(page, t, opts = {}) { await page.getByText(t, { exact: false }).first().click(opts); await wait(500); }
async function pin(page, digits) { for (const d of digits) { await page.locator('.keypad .key', { hasText: new RegExp('^' + d) }).first().click(); await wait(120); } await wait(700); }

const browser = await chromium.launch({ executablePath: fs.existsSync('/opt/pw-browsers/chromium') ? undefined : undefined });

// ---------- 1. login switched on ----------
{
  const port = 8197;
  const srv = await server(port, {});
  const { ctx, page, errors } = await phone(browser, port);
  try {
    // the splash takes about 2.9 s; wait for what follows it rather than a fixed time (a fixed 2.5 s only passed while
    // screenshots were slow enough to make up the difference)
    await page.goto(`http://127.0.0.1:${port}/live/`);
    await page.waitForFunction(() => !document.querySelector('.splash'), null, { timeout: 10000 }).catch(() => {});
    await shot(page, '01-first-screen');
    const button = name => page.getByRole('button', { name, exact: true });
    const email = page.locator('input[type=email]'), password = page.locator('input[autocomplete$=password]');
    let t = await text(page);
    check('a new phone starts with creating an account, with Google', /Create your account/.test(t) && /Continue with Google/.test(t));
    check('no mobile number is asked', !(await page.locator('input[type=tel]').count()) && !/\+92|SMS/.test(t));
    await email.fill('not-an-email'); await password.fill('short'); await button('Create account').click(); await wait(300);
    t = await text(page);
    check('a bad email and a weak password are explained', /Enter a valid email/.test(t) && /Use at least 8 characters/.test(t));
    await shot(page, '02-errors');
    await email.fill('Walk.Through@example.com'); await password.fill('gold-bar-24k');
    await button('Show password').click(); check('the password can be shown', (await password.getAttribute('type')) === 'text');
    await button('I already have an account').click(); await wait(400); await shot(page, '02-login');
    await button('Forgot password?').click(); await wait(400); await shot(page, '02-reset');
    await button('Send link').click(); await wait(600); check('password reset answers the same for any address', /If there.s an account for walk\.through@example\.com/.test(await text(page)));
    await button('Back to log in').click(); await wait(400); await button('Create an account').click(); await wait(400);
    await password.fill('gold-bar-24k'); await button('Create account').click(); await wait(800);
    t = await text(page);
    check('the email has to be confirmed', /Confirm your email/.test(t) && /walk\.through@example\.com/.test(t), t.match(/Can.t reach[^\n]*|isn.t available[^\n]*/)?.[0] || '');
    await shot(page, '03-confirm-email');
    await button('I’ve confirmed my email').click(); await wait(2500);
    t = await text(page);
    if (/I accept/.test(t)) { await tapText(page, 'I accept'); }
    await shot(page, '04-after-login');
    t = await text(page);
    const createPin = /Create|choose|PIN/i.test(t);
    check('logged in, PIN step shown', createPin, t.slice(0, 80).replace(/\n/g, ' | '));
    await pin(page, '1357'); await pin(page, '1357'); await wait(2500);
    t = await text(page);
    if (/Not now/.test(t)) await tapText(page, 'Not now');
    await shot(page, '05-home');
    t = await text(page);
    check('home screen after login', /Gold|Silver|tola/i.test(t), t.slice(0, 80).replace(/\n/g, ' | '));

    for (const [tab, name] of [['Buy', '06-buy'], ['Wallet', '07-wallet'], ['Services', '08-services'], ['Account', '09-account']]) {
      const b = page.locator('.tabbar .tab', { hasText: tab });
      if (await b.count()) { await b.first().click(); await wait(1500); await shot(page, name); check(`${tab} tab opens`, true); }
      else check(`${tab} tab opens`, false, 'tab not found');
    }
    check('account shows the login email', /walk\.through@example\.com/.test(await text(page)));
    await tapText(page, 'Personal details'); await wait(800);
    await page.locator('input[type=tel]').fill('03001234567'); await page.locator('input[autocomplete=name]').fill('Walk Through'); await wait(300); await shot(page, '09-profile');
    await button('Save changes').click(); await wait(1500);
    check('an optional contact number is saved', /Changes saved/.test(await text(page)));
    await page.getByText('Log out', { exact: true }).first().click(); await wait(600); await page.getByRole('alertdialog').getByText('Log out', { exact: true }).click(); await wait(1500);
    t = await text(page);
    check('after logging out: log in, email filled in', /Log in/.test(t) && (await email.inputValue()) === 'walk.through@example.com');
    await shot(page, '09-logged-out');
    await button('Continue with Google').click(); await wait(2500); await pin(page, '1357'); await pin(page, '1357'); await wait(2500);
    await page.locator('.tabbar .tab', { hasText: 'Account' }).first().click(); await wait(1500);
    t = await text(page);
    check('Google login opens its own account', /google\.customer@pgbx\.test/.test(t) && !/Walk Through/.test(t));
    await page.locator('.tabbar .tab', { hasText: 'Buy' }).first().click(); await wait(1200);
    const firstProduct = page.locator('.row', { hasText: /gram|tola|mg/ }).first();
    if (await firstProduct.count()) {
      await firstProduct.click(); await wait(1500); await shot(page, '10-product');
      t = await text(page);
      check('product page shows a price or final-rate button', /Rs|final rate/i.test(t));
      const rate = page.getByRole('button', { name: /final rate/i });
      if (await rate.count()) {
        await rate.first().click(); await wait(1500);
        t = await text(page);
        if (/Continue|I understand|Got it/i.test(t) && !/Final rate/.test(t.slice(0, 40))) for (const l of ['I understand', 'Continue', 'Got it']) if ((await page.getByText(l).count()) > 0) { await tapText(page, l); break; }
        await wait(2000); await shot(page, '11-rate-chat');
        t = await text(page);
        check('rate chat opens', /Final rate|Message|support/i.test(t));
      }
    }
    check('no script errors (login on)', errors.length === 0, errors.slice(0, 3).join(' / '));
  } catch (e) { check('walkthrough (login on) ran to the end', false, e.message.split('\n')[0]); await shot(page, 'zz-failure'); }
  await ctx.close(); srv.kill();
}

// ---------- 1b. a guest goes to log in ----------
// (the guest banner's "Log in" once handed its click event to the login screen as the reason to log in, and the app
// crashed drawing it)
{
  const port = 8199;
  const srv = await server(port, {});
  const { ctx, page, errors } = await phone(browser, port);
  try {
    await page.goto(`http://127.0.0.1:${port}/live/`);
    await page.waitForFunction(() => !document.querySelector('.splash'), null, { timeout: 10000 }).catch(() => {});
    await page.getByRole('button', { name: 'Browse rates as a guest' }).click(); await wait(800);
    check('a guest sees the rates', /Browsing as a guest/.test(await text(page)));
    await page.getByRole('button', { name: 'Log in', exact: true }).first().click();
    const loginHeading = page.getByRole('heading', { name: /^(Create your account|Log in)$/ });
    await loginHeading.waitFor({ state: 'visible', timeout: 5000 });
    const t = await text(page);
    check('a guest can go to log in from the rates', await loginHeading.isVisible() && !/Something went wrong/.test(t));
    check('no script errors (guest)', errors.length === 0, errors.slice(0, 3).join(' / '));
  } catch (e) { check('walkthrough (guest) ran to the end', false, e.message.split('\n')[0]); await shot(page, 'zz-guest-failure'); }
  await ctx.close(); srv.kill();
}

// ---------- 2. login not switched on ----------
{
  const port = 8198;
  const srv = await server(port, { AUTH_TEST_MODE: '' });
  const { ctx, page, errors } = await phone(browser, port);
  try {
    await page.goto(`http://127.0.0.1:${port}/live/`); await wait(2500);
    await wait(1500);
    await shot(page, '20-login-not-ready');
    const t = await text(page);
    check('login not switched on: honest message', /isn.t available yet/.test(t), t.match(/Can.t reach[^\n]*|isn.t available[^\n]*/)?.[0] || 'no message');
    check('no script errors (login off)', errors.length === 0, errors.slice(0, 3).join(' / '));
  } catch (e) { check('walkthrough (login off) ran to the end', false, e.message.split('\n')[0]); }
  await ctx.close(); srv.kill();
}

await browser.close();
const failed = results.filter(r => !r.ok).length;
console.log(`\n${results.length - failed} passed, ${failed} failed. Screenshots: ${SHOTS}`);
process.exit(failed ? 1 : 0);
