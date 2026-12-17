// Monkey test of the customer app: robots tap, type, go back and reload at random for minutes, on normal and tiny
// screens, with a connection that keeps failing. Reports script errors, blank screens, server errors, broken text
// ("undefined", "NaN"), sideways scrolling and growing memory. Local dev server only.
// Run: node tests/e2e/monkey.mjs [minutes=3] [shotsDir] [seed]      (needs Playwright with Chromium; not part of npm test)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MINUTES = Number(process.argv[2] || 3), SHOTS = path.resolve(process.argv[3] || path.join(ROOT, 'tests/e2e/shots')), SEED = Number(process.argv[4] || Date.now() % 1e6);
fs.mkdirSync(SHOTS, { recursive: true });
const pw = await import(process.env.PLAYWRIGHT || 'playwright').catch(() => import('/opt/node-tools/node_modules/playwright/index.mjs'));
const { chromium } = pw.default || pw;
const wait = ms => new Promise(r => setTimeout(r, ms));
console.log('seed', SEED);

const PORT = 8196;
const srv = spawn(process.execPath, ['dev/server.mjs'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), RATE_CHAT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
let out = ''; srv.stdout.on('data', d => { out += d; }); srv.stderr.on('data', d => { out += d; });
for (let i = 0; i < 150 && !out.includes('dev server'); i++) await wait(200);

const problems = new Map();
const browser = await chromium.launch();
async function robot(name, { url, width, height, flaky, seed }) {
  let s = seed; const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; }, pick = a => a[Math.floor(rnd() * a.length)];
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, serviceWorkers: 'block' });
  const page = await ctx.newPage(), trail = [], seen = new Set(); let shots = 0, actions = 0, offline = false;
  const problem = async (kind, text) => {
    const k = `[${name}] ${kind}: ${String(text).slice(0, 260)}`;
    if (!problems.has(k)) { const f = `monkey-${name}-${++shots}.png`; problems.set(k, { n: 0, trail: trail.slice(-6).join(' > '), shot: f }); await page.screenshot({ path: path.join(SHOTS, f) }).catch(() => {}); }
    problems.get(k).n++;
  };
  page.on('pageerror', e => problem('script error', e.stack || e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_|net::/.test(m.text())) problem('console error', m.text()); });
  page.on('dialog', d => d.dismiss().catch(() => {}));
  ctx.on('page', p => { if (p !== page) p.close().catch(() => {}); });
  page.on('response', r => { if (r.status() >= 500 && !offline) problem('server error', `${r.status()} ${r.request().method()} ${new URL(r.url()).pathname.replace(/[0-9a-f-]{36}/g, ':id')}`); });
  // the production build calls pgbx-exchange.vercel.app; nothing may leave this machine
  await page.route(u => !/^(127\.0\.0\.1|localhost)$/.test(u.hostname) && /^http/.test(u.protocol), async route => {
    const u = new URL(route.request().url());
    if (u.hostname !== 'pgbx-exchange.vercel.app') return route.abort();
    const r = await route.fetch({ url: `http://127.0.0.1:${PORT}${u.pathname}${u.search}` }).catch(() => null);
    return r ? route.fulfill({ response: r }) : route.abort();
  });
  if (flaky) await page.route('**/api/**', async route => { const x = rnd(); if (x < 0.15) return route.abort(); if (x < 0.4) await wait(rnd() * 3000); return route.fallback(); });
  await page.goto(`http://127.0.0.1:${PORT}${url}`); await wait(2500);
  const heap = async () => { const c = await ctx.newCDPSession(page); await c.send('HeapProfiler.collectGarbage'); const { usedSize } = await c.send('Runtime.getHeapUsage'); await c.detach(); return usedSize / 1e6; };
  const h0 = await heap(), end = Date.now() + MINUTES * 60e3;
  const fill = async el => {
    const type = await el.getAttribute('type'), mode = await el.getAttribute('inputmode');
    const v = type === 'date' ? pick(['1990-05-05', '2099-12-31', '0001-01-01']) : type === 'email' ? pick(['robot@example.com', 'x', '']) : type === 'password' ? 'gold-bar-24k'
      : mode === 'numeric' || mode === 'decimal' || type === 'tel' ? pick(['1', '0', '99999999999', '5', '0.5', '3001234567', '4210112345671']) : pick(['Robot Khan', '', 'x'.repeat(400), '<b>hi</b>', 'سونا چاندی', '😀😀', 'PK36SCBL0000001123456702', "O'Brien \\ %"]);
    await el.fill(v, { timeout: 1500 }); return v.slice(0, 20);
  };
  while (Date.now() < end) {
    actions++;
    try {
      const t = await page.evaluate(() => document.body.innerText);
      if (t.trim().length < 15) { await wait(1500); if ((await page.evaluate(() => document.body.innerText)).trim().length < 15) { await problem('blank screen', page.url()); await page.reload(); await wait(2000); } continue; }
      const odd = t.match(/.{0,40}(\bundefined\b|\bNaN\b|\[object |Invalid Date|\bInfinity\b).{0,40}/); if (odd) await problem('broken text', odd[0]);
      const h = (t.split('\n').find(x => x.trim()) || '').slice(0, 40);
      const wide = await page.evaluate(() => { const el = document.querySelector('.app, .phone-screen, #app') || document.documentElement; return document.documentElement.scrollWidth - innerWidth > 2 ? document.documentElement.scrollWidth - innerWidth : 0; });
      if (wide) await problem('wider than the screen', `${wide}px on "${h}"`);
      seen.add(h);
      // the ways in: log in, PIN
      if (/Create your account|^Log in$/m.test(t) && await page.locator('input[autocomplete$=password]').count()) {
        if (rnd() < 0.8) { await page.locator('input[type=email]').fill(`robot.${name}@example.com`); await page.locator('input[autocomplete$=password]').fill('gold-bar-24k'); await page.locator('form button[type=submit]').click({ timeout: 2000 }); trail.push('log in'); await wait(1500); continue; }
      }
      if (await page.locator('.keypad .key').count()) { for (const d of rnd() < 0.85 ? '1357' : '2468') { await page.locator('.keypad .key', { hasText: new RegExp('^' + d) }).first().click({ timeout: 1500 }); await wait(60); } trail.push('PIN'); await wait(900); continue; }
      const x = rnd();
      if (x < 0.06 && offline) continue;                       // a reload without a connection shows the browser's own error page
      if (x < 0.02) { await page.reload(); trail.push('reload'); await wait(1500); continue; }
      if (x < 0.06) { await page.goBack({ timeout: 2000 }).catch(() => {}); trail.push('back'); await wait(300); if (!page.url().includes(`:${PORT}`)) { await page.goto(`http://127.0.0.1:${PORT}${url}`); await wait(2000); } continue; }
      if (flaky && x < 0.09) { offline = !offline; await ctx.setOffline(offline); trail.push(offline ? 'offline' : 'online'); continue; }
      if (offline && x < 0.25) { offline = false; await ctx.setOffline(false); trail.push('online'); }
      if (x < 0.13) { await page.mouse.move(width / 2, height / 2); await page.mouse.wheel(0, pick([600, -600, 3000])); await wait(150); continue; }
      const inputs = await page.locator('input:visible:not([type=file]):not([type=checkbox]):not([type=radio]), textarea:visible').all();
      if (inputs.length && rnd() < 0.45) { const v = await fill(pick(inputs)); trail.push(`type "${v}"`); continue; }
      const taps = await page.locator('button:visible:enabled, [role=button]:visible, [role=tab]:visible, label:visible:has(input[type=checkbox]), label:visible:has(input[type=radio]), select:visible').all();
      if (!taps.length) { await wait(300); continue; }
      const el = pick(taps), label = ((await el.innerText({ timeout: 1000 }).catch(() => '')) || (await el.getAttribute('aria-label').catch(() => '')) || '?').replace(/\s+/g, ' ').slice(0, 30);
      if (/Close account|Delete|Reset demo/.test(label) && rnd() < 0.9) continue;
      trail.push(label);
      if (rnd() < 0.15) { await el.click({ timeout: 1500, clickCount: 2, delay: 5 }); } else await el.click({ timeout: 1500 });   // sometimes a double tap
      await wait(80 + rnd() * 350);
    } catch (e) { if (/Target (page|closed)|has been closed/.test(e.message)) { await problem('page died', e.message); break; } }   // an element that moved away: the robot tries something else
  }
  if (offline) { offline = false; await ctx.setOffline(false); }
  const h1 = await heap().catch(() => 0);
  if (h1 - h0 > 40) await problem('memory grows', `${h0.toFixed(0)} → ${h1.toFixed(0)} MB`);
  console.log(`${name}: ${actions} actions, ${seen.size} different screens, memory ${h0.toFixed(0)} → ${h1.toFixed(0)} MB`);
  await ctx.close();
}
await Promise.all([
  robot('phone', { url: '/live/', width: 390, height: 844, seed: SEED + 1 }),
  robot('phone2', { url: '/live/', width: 412, height: 915, seed: SEED + 2 }),
  robot('tiny', { url: '/live/', width: 320, height: 568, seed: SEED + 3 }),
  robot('badnet', { url: '/live/', width: 360, height: 740, flaky: true, seed: SEED + 4 }),
]);
await browser.close(); srv.kill();
for (const l of new Set(out.split('\n').filter(l => /API error|Error:|unmapped/.test(l)))) console.log('server log:', l.slice(0, 250));
for (const [k, v] of problems) console.log(`FAIL ${v.n} × ${k}\n       after: ${v.trail}\n       ${v.shot}`);
console.log(problems.size ? `\n${problems.size} problems` : '\nNo problems');
process.exit(problems.size ? 1 : 0);
