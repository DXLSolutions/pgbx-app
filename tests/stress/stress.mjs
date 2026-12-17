// Stress test of the whole server: many customers, support staff and dealers at once, against a real PostgreSQL and
// several server processes. Checks speed, that nothing crashes, and above all that no gold or money is ever created,
// lost or counted twice. LOCAL ONLY: it refuses any database that isn't on this machine.
// Run: TEST_POSTGRES_URL=postgres://user@127.0.0.1:5432/postgres node tests/stress/stress.mjs [users=150] [history=20000]
import { fork } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { hashPassword, hashToken, newTotpSecret, totp, sign } from '../../server/security.mjs';
import { history } from './history.mjs';

const PG = process.env.TEST_POSTGRES_URL || '';
if (!/@(127\.0\.0\.1|localhost)[:/]/.test(PG)) { console.error('Set TEST_POSTGRES_URL to a PostgreSQL on this machine.'); process.exit(2); }
const arg = (k, d) => Number((process.argv.find(a => a.startsWith(k + '=')) || '').split('=')[1] || d);
const USERS = arg('users', 150), HISTORY = arg('history', 20000), INSTANCES = arg('instances', 6);
Object.assign(process.env, { AUTH_TEST_MODE: '1', PAYMENT_PROVIDER: 'sandbox', KYC_PROVIDER: 'sandbox', PAYMENT_WEBHOOK_SECRET: 'whsec-stress', CRON_SECRET: 'cron-stress' });
const { createMemoryDb } = await import('../../server/memory-db.mjs');

const failures = [];
const check = (name, ok, detail = '') => { if (!ok) failures.push(name); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail !== '' ? '  (' + detail + ')' : ''}`); };
const note = (...a) => console.log('      ', ...a);
const wait = ms => new Promise(r => setTimeout(r, ms));
const rand = n => Math.floor(Math.random() * n);

// ---------- database, history and servers ----------
const db = await createMemoryDb();
const DB_URL = PG.replace(/\/[^/?]*(\?|$)/, `/${(await db.one('select current_database() d')).d}$1`);
const sql = postgres(DB_URL, { max: 4, onnotice: () => {}, connection: { application_name: 'stress-control' } });
console.log(`${HISTORY} earlier customers with their records…`);
await sql.unsafe(history(HISTORY)); await sql.unsafe('analyze');
const count = async t => Number((await sql.unsafe(`select count(*) n from ${t}`))[0].n);
note(`${(await sql`select pg_size_pretty(pg_database_size(current_database())) s`)[0].s}; ${await count('ledger')} ledger lines, ${await count('audit_log')} audit lines, ${await count('notifications')} notifications`);

const crashes = [], serverErrors = new Map();
async function start() {
  const p = fork(fileURLToPath(new URL('./server.mjs', import.meta.url)), [], { env: { ...process.env, STRESS_DB: DB_URL }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
  p.stderr.on('data', d => { for (const l of String(d).split('\n')) if (l.trim()) { const k = l.replace(/[0-9a-f-]{36}/g, ':id').slice(0, 220); serverErrors.set(k, (serverErrors.get(k) || 0) + 1); } });
  p.on('message', m => { if (m.crash) crashes.push(m.crash); if (m.stats && p.onstats) p.onstats(m.stats); });
  p.on('exit', c => { if (!p.stopping) crashes.push('process exit ' + c); });
  p.port = (await new Promise(r => p.on('message', m => m.port && r(m)))).port;
  return p;
}
const servers = await Promise.all(Array.from({ length: INSTANCES }, start));
const stats = () => Promise.all(servers.map(p => new Promise(r => { p.onstats = r; p.send({ stats: 1 }); })));

// ---------- requests, timed per route ----------
let times = new Map(), statuses = new Map(), total = 0;
const bad = new Map();
async function call(method, path, { body, token, ip = '10.0.0.1', raw, headers = {} } = {}) {
  const t0 = performance.now();
  let status = 0, data = null;
  try {
    const r = await fetch(`http://127.0.0.1:${servers[rand(servers.length)].port}/api/v1${path}`, { method, signal: AbortSignal.timeout(30000),
      headers: { ...(body !== undefined || raw ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}), 'x-real-ip': ip, ...headers }, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) });
    status = r.status; data = await r.json().catch(() => null);
  } catch (e) { data = { error: 'NETWORK', message: String(e.cause || e).slice(0, 120) }; }
  const key = method + ' ' + path.split('?')[0].replace(/[0-9a-f-]{36}/g, ':id');
  if (!times.has(key)) times.set(key, []);
  times.get(key).push(performance.now() - t0);
  statuses.set(status, (statuses.get(status) || 0) + 1); total++;
  if ((status === 0 || status >= 500) && !call.expectDown) { const k = `${key} ${status} ${data && data.error}`; bad.set(k, (bad.get(k) || 0) + 1); }
  return { status, data };
}
const need = (r, what) => { if (r.status !== 200) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.data).slice(0, 160)}`); return r.data; };
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? Math.round(s[Math.min(s.length - 1, Math.floor(s.length * p))]) : 0; };
async function run(title, fn) {
  times = new Map(); statuses = new Map(); total = 0; bad.clear();
  const t = performance.now(); await fn(); const secs = (performance.now() - t) / 1000;
  const all = [...times.values()].flat();
  note(`${title}: ${total} requests in ${secs.toFixed(1)} s = ${Math.round(total / secs)}/s; median ${pct(all, 0.5)} ms, p95 ${pct(all, 0.95)} ms, p99 ${pct(all, 0.99)} ms, slowest ${pct(all, 1)} ms; statuses ${JSON.stringify(Object.fromEntries(statuses))}`);
  for (const [k, a] of [...times].filter(([, a]) => a.length > 3).sort((x, y) => pct(y[1], 0.95) - pct(x[1], 0.95)).slice(0, 7)) note(`  ${k}  n=${a.length} p50=${pct(a, 0.5)} p95=${pct(a, 0.95)} max=${pct(a, 1)} ms`);
  if (bad.size) note('  server errors:', JSON.stringify([...bad].slice(0, 20)));
  return { p95: pct(all, 0.95), bad: [...bad.values()].reduce((a, b) => a + b, 0) };
}
const hook = event => { const raw = JSON.stringify(event), ts = String(Math.floor(Date.now() / 1000)); return call('POST', '/payments/webhook', { raw, headers: { 'x-pgbx-timestamp': ts, 'x-pgbx-signature': sign(ts + '.' + raw, 'whsec-stress') } }); };

async function staff(role, dealer = null) {
  const email = `${role}${rand(1e9)}@pgbx.test`, secret = newTotpSecret(), ip = `10.9.${rand(250)}.${rand(250)}`, password = 'stress-' + role + '-password';
  await db.query(`insert into staff (email, name, role, dealer_id, password_hash, totp_secret) values ($1, $2, $3, $4, $5, $6)`, [email, 'Stress ' + role, role, dealer, hashPassword(password), secret]);
  const t = need(await call('POST', '/staff/login', { ip, body: { email, password, cookie: false } }), 'staff login').token;
  need(await call('POST', '/staff/mfa', { ip, token: t, body: { code: totp(secret) } }), 'staff mfa'); return t;
}
const began = Date.now();
const support = await Promise.all(Array.from({ length: 4 }, () => staff('support')));
const dealers = {}; for (const d of ['d1', 'd2', 'd3', 'd4']) dealers[d] = await staff('dealer', d);
const ops = await staff('ops'), admin = await staff('admin');
{ const r = await Promise.all(Array.from({ length: 40 }, () => call('GET', '/rates'))); check('40 first visitors on a cold start all get prices', r.every(x => x.status === 200), JSON.stringify([...new Set(r.map(x => x.status + ' ' + (x.data.error || 'ok')))])); }

let seq = 0;
const key = () => `k-${++seq}-${rand(1e9)}`;
const IBAN = 'PK36SCBL0000001123456702';
async function customer({ ip, verified = true } = {}) {
  const i = ++seq; ip = ip || `10.${100 + i % 100}.${rand(250)}.${rand(250)}`;
  const u = { ip, email: `user${i}-${rand(1e9)}@example.com` };
  u.call = (m, p, body) => call(m, p, { ip, token: u.token, body });
  const r = need(await call('POST', '/auth/login', { ip, body: { testEmail: u.email, cookie: false, terms: '1.0', device: 'Stress phone' } }), 'login');
  u.token = r.token; u.id = r.customer.id;
  if (verified) {
    const k = need(await u.call('POST', '/kyc', {}), 'kyc');
    const d = need(await u.call('POST', `/kyc/${k.check.id}/submit`, { cnic: '5' + String(i).padStart(11, '0') + '1', name: 'Stress User', dob: '1990-01-01', expiry: '2035-01-01' }), 'kyc submit');
    if (d.status !== 'verified') throw new Error('kyc ' + d.status);
  }
  return u;
}
// Opens a rate chat, support confirms today's suggested price, and returns the confirmation
async function confirmed(u, kind, details) {
  const c = need(await u.call('POST', '/chats', { kind, details }), 'chat ' + kind).chat;
  need(await u.call('POST', `/chats/${c.id}/messages`, { body: 'Final rate please' }), 'message');
  const token = support[rand(support.length)];
  const open = need(await call('GET', `/support/chats/${c.id}`, { token }), 'support chat');
  need(await call('POST', `/support/chats/${c.id}/confirm`, { token, body: { prices: open.suggested.prices } }), 'confirm');
  return need(await u.call('GET', `/chats/${c.id}`), 'chat').confirmation;
}
async function buyBars(u, units, product = 'g-100mg', copies = 1) {
  const conf = await confirmed(u, 'buy_bars', { lines: [{ product_id: product, units }] });
  const body = { lockId: conf.lock_id, lines: [{ productId: product, units }], method: 'bank', idempotencyKey: key() };
  const rs = await Promise.all(Array.from({ length: copies }, () => u.call('POST', '/orders', body)));
  const o = need(rs[0], 'order').order;
  if (new Set(rs.map(r => r.data && r.data.order && r.data.order.id)).size !== 1) throw new Error('a double tap gave different answers: ' + JSON.stringify(rs.map(r => r.data)).slice(0, 300));
  return o;
}
const pay = (o, ref = 'pay-' + o.id) => hook({ order_id: o.id, provider_ref: ref, amount_pkr: o.total_pkr, status: 'succeeded' });
const holding = async (u, product = 'g-100mg') => Number((await db.one(`select coalesce(sum(delta), 0)::int n from ledger where customer_id = $1 and product_id = $2`, [u.id, product])).n);
const wins = rs => rs.filter(r => r.status === 200).length;
const said = rs => JSON.stringify(rs.map(r => r.data)).slice(0, 220);

// The whole life of a customer, with double taps and repeated provider events on the way
async function journey() {
  const u = await customer();
  need(await u.call('POST', '/auth/pin', { pin: '2749' }), 'pin');
  need(await u.call('GET', '/sync'), 'sync');
  await Promise.all(['/dealers', '/products', '/services/config', '/micro/quote', '/rates', '/config'].map(p => u.call('GET', p)));
  const o = await buyBars(u, 5, 'g-100mg', 3);
  await Promise.all([1, 2, 3].map(() => pay(o)));
  if (await holding(u) !== 5) throw new Error(`paid order credited ${await holding(u)} bars, expected 5`);
  // three reservations of 3 at once: only one fits in 5 bars
  const d = ['d1', 'd2', 'd3', 'd4'][rand(4)];
  const res = await Promise.all([1, 2, 3].map(() => u.call('POST', '/redemptions', { productId: 'g-100mg', units: 3, dealerId: d })));
  if (wins(res) !== 1) throw new Error(`reserved ${wins(res)} × 3 of 5 bars: ${said(res)}`);
  const r = res.find(x => x.status === 200).data.redemption;
  need(await call('POST', `/dealer/redemptions/${r.id}/ready`, { token: dealers[d] }), 'ready');
  const hand = await Promise.all([1, 2].map(() => call('POST', `/dealer/redemptions/${r.id}/handover`, { token: dealers[d], body: { serials: [1, 2, 3].map(n => `S${r.id.slice(0, 8)}-${n}`), cnicChecked: true, code: r.code } })));
  if (wins(hand) !== 1) throw new Error(`handed over ${wins(hand)} times: ${said(hand)}`);
  // sell the last 2 three times with different keys: one confirmed rate is used once
  const sc = await confirmed(u, 'sell_bars', { lines: [{ product_id: 'g-100mg', units: 2 }] });
  const sales = await Promise.all([1, 2, 3].map(() => u.call('POST', '/bars/sell', { confirmationId: sc.id, iban: IBAN, idempotencyKey: key() })));
  if (wins(sales) !== 1) throw new Error(`one confirmed sale happened ${wins(sales)} times: ${said(sales)}`);
  if (await holding(u) !== 0) throw new Error('bars left: ' + await holding(u));
  // $1 gold: buy, pay (repeated event), sell everything in parallel
  const mc = await confirmed(u, 'buy_micro', { units: 4 }), mk = key();
  const mo = (await Promise.all([1, 2].map(() => u.call('POST', '/micro/buy', { units: 4, idempotencyKey: mk, confirmationId: mc.id })))).map(x => need(x, 'micro buy').order);
  if (mo[0].id !== mo[1].id) throw new Error('two $1 orders from one tap');
  await Promise.all([1, 2].map(() => hook({ kind: 'micro', order_id: mo[0].id, provider_ref: 'm-' + mo[0].id, amount_pkr: mo[0].total_pkr, status: 'succeeded' })));
  const grams = need(await u.call('GET', '/micro'), 'micro').gold.grams;
  const ms = await confirmed(u, 'sell_micro', { grams });
  const sold = await Promise.all([1, 2, 3].map(() => u.call('POST', '/micro/sell', { grams, iban: IBAN, idempotencyKey: key(), confirmationId: ms.id })));
  if (wins(sold) !== 1) throw new Error(`$1 gold sold ${wins(sold)} times: ${said(sold)}`);
  need(await u.call('GET', '/sync'), 'sync 2');
  need(await u.call('POST', '/auth/logout', {}), 'logout');
  if ((await u.call('GET', '/me')).status !== 401) throw new Error('logged-out session still works');
}

// ---------- 1. whole journeys at once ----------
{
  const errs = new Map(); let done = 0;
  const r = await run(`${USERS} complete customer journeys at once`, () => Promise.all(Array.from({ length: USERS }, async (_, i) => {
    await wait(i * 20);
    try { await journey(); done++; } catch (e) { const k = String(e.message).replace(/[0-9a-f-]{36}/g, ':id').slice(0, 300); errs.set(k, (errs.get(k) || 0) + 1); }
  })));
  check('every customer journey finished with the right holdings', done === USERS, `${done} of ${USERS}`);
  for (const [k, n] of [...errs].slice(0, 12)) note(`${n} × ${k}`);
  check('no server errors during journeys', r.bad === 0, r.bad);
}

// ---------- 2. everyone has the app open ----------
{
  const us = await Promise.all(Array.from({ length: 60 }, () => customer({ verified: false })));
  for (const o of await sql`select id from customers where auth_uid like 'old:%' limit 400`) {            // customers with a history
    const token = 'old-' + o.id;
    await sql`insert into sessions (token_hash, customer_id, expires_at) values (${hashToken(token)}, ${o.id}, now() + interval '1 day')`;
    us.push({ call: (m, p, body) => call(m, p, { token, body, ip: '10.50.1.' + rand(250) }) });
  }
  let parts = '';
  const r = await run(`${us.length} open apps refreshing (3 rounds)`, async () => {
    for (let k = 0; k < 3; k++) await Promise.all(us.map(async u => { await wait(rand(1500)); const s = await u.call('GET', '/sync'); if (s.status !== 200 || s.data.failed.length) parts = JSON.stringify(s.data).slice(0, 200); }));
  });
  check('refreshing: no errors, no missing parts', r.bad === 0 && !parts, parts || r.bad);
  check('refreshing: 95% answered within 2 s', r.p95 < 2000, r.p95 + ' ms');
}

// ---------- 2b. everyone unlocks with the PIN at once (after a price alert, say) ----------
{
  const us = await Promise.all(Array.from({ length: 150 }, () => customer({ verified: false })));
  const r = await run('150 customers set a PIN, then unlock 3 times', async () => {
    await Promise.all(us.map(u => u.call('POST', '/auth/pin', { pin: '2749' })));
    for (let k = 0; k < 3; k++) { const x = await Promise.all(us.map(u => u.call('POST', '/auth/unlock', { pin: '2749' }))); if (wins(x) !== x.length) bad.set('unlock ' + said(x.filter(y => y.status !== 200)), 1); }
    const guess = await Promise.all(Array.from({ length: 40 }, (_, i) => us[0].call('POST', '/auth/unlock', { pin: String(3000 + i) })));
    check('40 guessed PINs at once: at most 5 are tried', guess.filter(g => g.data.error === 'WRONG_PIN' || g.data.error === 'PIN_LOCKED_OUT' && g.status === 400).length <= 5, JSON.stringify(Object.fromEntries([...new Set(guess.map(g => g.data.error))].map(e => [e, guess.filter(g => g.data.error === e).length]))));
  });
  check('unlocking: no errors, 95% within 2 s', r.bad === 0 && r.p95 < 2000, r.p95 + ' ms');
}

// ---------- 3. many customers behind one mobile-network address ----------
{
  const r = [];
  await run('200 logins from one shared mobile-network address', async () => { for (let k = 0; k < 4; k++) r.push(...await Promise.all(Array.from({ length: 50 }, () => customer({ ip: '39.32.0.1', verified: false }).then(() => 1, () => 0)))); });
  check('customers sharing one mobile-network address can all log in', r.every(Boolean), `${r.filter(Boolean).length} of 200`);
  let open = [];
  await run('400 phones opening the app from one address', async () => { open = (await Promise.all(Array.from({ length: 400 }, () => Promise.all(['/config', '/dealers', '/products', '/services/config', '/micro/quote'].map(p => call('GET', p, { ip: '39.32.0.2' })))))).flat(); });
  check('400 phones behind one address can open the app', open.every(x => x.status === 200), `${open.filter(x => x.status === 429).length} of ${open.length} refused`);
  const same = await Promise.all(Array.from({ length: 60 }, () => call('POST', '/auth/login', { ip: `10.60.${rand(250)}.${rand(250)}`, body: { testEmail: 'one.person@example.com', cookie: false } })));
  check('one account can’t be hammered with logins', same.some(x => x.status === 429), `${same.filter(x => x.status === 200).length} of 60 accepted`);
}

// ---------- 4. scarce things: last bars, visit slots, closing during a payment ----------
{
  const us = await Promise.all(Array.from({ length: 20 }, () => customer()));
  await run('scarce things', async () => {
    for (const u of us) await pay(await buyBars(u, 1, 'g-50mg'));
    await sql`update dealer_stock set units = 5 where dealer_id = 'd1' and product_id = 'g-50mg'`;
    const rs = await Promise.all(us.map(u => u.call('POST', '/redemptions', { productId: 'g-50mg', units: 1, dealerId: 'd1' })));
    check('5 bars in stock, 20 customers: exactly 5 reservations', wins(rs) === 5, wins(rs));
    const date = new Date(Date.now() + 5 * 3600e3 + 4 * 86400e3).toISOString().slice(0, 10);
    const visit = await Promise.all(us.map(u => u.call('POST', '/appraisals', { city: 'Karachi', area: 'DHA', address: 'House 1, Street 2, Phase 6', phone: '3001234567', date, slot: '10:00-12:00', items: [{ metal: 'gold', karat: '22K', approx_g: 10 }], idempotencyKey: key() })));
    check('a visit slot with 6 places, 20 customers: exactly 6 bookings', wins(visit) === 6, wins(visit) === 6 ? 6 : said(visit));
    let stranded = 0;
    await Promise.all(us.map(async () => {
      const u = await customer(), o = await buyBars(u, 1);
      await Promise.all([u.call('POST', '/account/close', {}), pay(o)]);
      if ((await db.one(`select status from customers where id = $1`, [u.id])).status === 'closed' && await holding(u) > 0) stranded++;
    }));
    check('closing an account during a payment never strands gold', stranded === 0, stranded);
  });
}

// ---------- 5. nonsense and hostile requests on every route ----------
{
  const u = await customer(), src = fs.readFileSync(new URL('../../server/api.mjs', import.meta.url), 'utf8');
  const routes = [...src.matchAll(/^route\('(\w+)', '([^']+)'/gm)].map(m => [m[1], m[2]])
    .filter(([m, p]) => !/logout|account\/close|auth\/lock|staff\/password/.test(p) && !(m !== 'GET' && /admin\/(settings|staff|dealers|products)/.test(p)));
  const vals = [null, '', 0, -1, 1.5, 1e308, 99999999999999999999, true, [], {}, [null], 'x'.repeat(5000), '\u0000', 'a\u0000b', '\ud800', '😀'.repeat(50), "'; drop table ledger; --", '2026-02-31', 'NaN', [[[[]]]], { lines: [{ product_id: null, units: '1e9' }] }, { units: 1e20 }, { grams: 1e-30 }, [{ productId: 'g-1g', units: 1e9 }]];
  const fields = [...new Set([...src.matchAll(/body\.(\w+)/g)].map(m => m[1]))];
  const r = await run(`${routes.length} routes with nonsense`, async () => {
    const jobs = [];
    for (const [m, p] of routes) for (let k = 0; k < 30; k++) {
      const id = ['00000000-0000-0000-0000-000000000000', 'abc', '%00', '-1', "1'--", u.id][k % 6];
      const path = p.replace(/:\w+/g, id) + (m === 'GET' && k % 2 ? `?q=${encodeURIComponent(['%', '_', '\\', "'", '\u0000', 'x'.repeat(300)][(k >> 1) % 6])}&status=${k}&after=${k % 3 ? -1 : 1e20}&before=${k % 4 ? 'x' : 1e20}&from=2026-02-31&to=9999-99-99&page=-5&offset=-1&limit=1e9` : '');
      const body = {}; for (let j = 0; j < 14; j++) body[fields[rand(fields.length)]] = vals[rand(vals.length)];
      const token = /^\/admin/.test(p) ? [ops, admin][k % 2] : /^\/support\//.test(p) ? support[0] : /^\/dealer\//.test(p) ? dealers.d1 : /^\/staff/.test(p) ? admin : u.token;
      jobs.push(() => call(m, path, { token, ip: `10.77.${rand(250)}.${rand(250)}`, ...(m === 'GET' ? {} : k % 8 === 7 ? { raw: ['{', '[]', 'null', '"x"', '[1,2'][k % 5] } : { body }) }));
    }
    while (jobs.length) await Promise.all(jobs.splice(0, 60).map(j => j()));
  });
  check('nonsense never causes a server error', r.bad === 0, r.bad);
}

// ---------- 6. outages ----------
{
  const us = await Promise.all(Array.from({ length: 20 }, () => customer({ verified: false })));
  call.expectDown = true;
  // five cuts in a row while everybody is using the app, also right while new connections are being opened
  const during = Promise.all(us.flatMap(u => Array.from({ length: 40 }, async () => { await wait(rand(4000)); return u.call('GET', '/me'); })));
  for (let k = 0; k < 25; k++) { await wait(150); await sql`select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and application_name <> 'stress-control'`; }
  const d = await during, others = [...new Set(d.filter(x => x.status !== 200).map(x => x.status + ' ' + (x.data && x.data.error)))];
  note(`while the database cut every connection 25 times: ${wins(d)} of ${d.length} answered, the rest ${JSON.stringify(others)}`);
  check('a lost database connection never logs anybody out', !others.some(o => o.startsWith('401')), others.join(', '));
  await wait(500);
  const r = await Promise.all(us.map(u => u.call('GET', '/me')));
  check('after the database cut every connection the app works again by itself', wins(r) === r.length, `${wins(r)} of ${r.length}`);
  servers.forEach(s => s.send({ feed: false })); await wait(200);
  await sql`update rate_snapshots set fetched_at = fetched_at - interval '10 minutes'`;
  await sql`update rate_feed set fetched_at = fetched_at - interval '10 minutes', claimed_at = null, data = replace(data::text, '"updatedAt":', '"updatedAt": "2026-01-01T00:00:00Z", "was":')::jsonb`;
  await wait(2600);
  const v = await customer(), q = await call('GET', '/rates'), l = await v.call('POST', '/locks', { products: ['g-1g'] });
  check('price feed down: no price can be locked, with a clear message', q.status === 502 && l.data.error === 'RATES_STALE', `${q.status}, ${l.status} ${l.data.error}`);
  servers.forEach(s => s.send({ feed: true })); await wait(65000);      // the failed source is left alone for a minute
  check('price feed back: prices return by themselves', (await call('GET', '/rates')).status === 200 && (await v.call('POST', '/locks', { products: ['g-1g'] })).status === 200);
  call.expectDown = false;
}

// ---------- 7. staff screens and the daily sweep with all this data ----------
{
  const slow = [];
  const r = await run('staff screens', async () => {
    for (const [p, token] of [...['/admin/overview', '/admin/customers?q=old199', '/admin/customers', '/admin/orders', '/admin/kyc', '/admin/audit', '/admin/reconciliation', '/admin/refunds', '/admin/bar-sales', '/admin/micro/lots', '/admin/micro/payouts', '/admin/appraisals', '/admin/gifts', '/admin/support'].map(p => [p, ops]), ['/support/chats', support[0]], ['/support/counts', support[0]], ['/support/chats?status=completed&q=old7', support[0]]])
      for (let k = 0; k < 4; k++) { const t = performance.now(), x = await call('GET', p, { token }); if (x.status !== 200 || performance.now() - t > 1500) slow.push(`${p} ${x.status} ${Math.round(performance.now() - t)} ms`); }
  });
  check('every staff screen opens within 1.5 s', !slow.length && !r.bad, slow.join(', '));
  const t = performance.now(), s = await Promise.all([1, 2].map(() => call('GET', '/cron/sweep', { headers: { Authorization: 'Bearer cron-stress' } })));
  check('two daily sweeps at once finish well within Vercel’s 30 s', wins(s) === 2 && performance.now() - t < 15000, Math.round(performance.now() - t) + ' ms ' + said(s));
}

// ---------- 8. the books ----------
{
  const zero = async (name, q) => { const n = Number((await sql.unsafe(q))[0].n); check(name, n === 0, n || ''); };
  await zero('no customer holds less than zero bars', `select count(*) n from (select 1 from ledger group by customer_id, product_id having sum(delta) < 0) x`);
  await zero('every credited order is in the ledger once, for exactly its bars', `select count(*) n from orders o where status = 'credited' and (select sum(units) from order_lines where order_id = o.id) is distinct from (select sum(delta) from ledger l where l.customer_id = o.customer_id and l.reason = 'purchase' and l.ref in (o.id::text, o.receipt_no))`);
  await zero('no unpaid order has bars in the ledger', `select count(*) n from ledger l join orders o on o.customer_id = l.customer_id and l.ref in (o.id::text, o.receipt_no) where l.reason = 'purchase' and o.status <> 'credited'`);
  await zero('collected bars equal completed collections', `select abs(coalesce((select sum(units) from redemptions where status = 'completed'), 0) + coalesce((select sum(delta) from ledger where reason = 'redemption'), 0)) n`);
  await zero('sold bars equal the sales', `select abs(coalesce((select sum((l ->> 'units')::int) from bar_sales, jsonb_array_elements(lines) l), 0) + coalesce((select sum(delta) from ledger where reason = 'sale'), 0)) n`);
  await zero('nobody sold more $1 gold than they had', `select count(*) n from (select customer_id from micro_txns where side = 'buy' and status = 'credited' or side = 'sell' group by 1 having sum(case when side = 'buy' then grams else -grams end) < 0) x`);
  await zero('every gram of $1 gold is in the tola lots exactly once', `select count(*) n from micro_txns t where (side = 'sell' or status = 'credited') and grams is distinct from (select sum(grams) from lot_allocations a where a.txn_id = t.id)`);
  await zero('no tola lot is overfilled', `select count(*) n from tola_lots l where grams_filled > grams_target or grams_filled is distinct from (select coalesce(sum(grams), 0) from lot_allocations where lot_id = l.id)`);
  await zero('each confirmed rate was used at most once', `select count(*) n from (select confirmation_id from bar_sales where confirmation_id is not null group by 1 having count(*) > 1) x`);
  await zero('dealer stock never below zero', `select count(*) n from dealer_stock where units < 0`);
  await zero('no database deadlocks', `select deadlocks n from pg_stat_database where datname = current_database()`);
  const st = await stats(), asked = st.reduce((a, s) => a + s.asked, 0), secs = (Date.now() - began) / 1000;
  note('server processes:', JSON.stringify(st));
  check(`${INSTANCES} servers together ask the price source at most every 5 s`, asked <= secs / 5 + 3, `${asked} times in ${Math.round(secs)} s`);
  check('no server process crashed', crashes.length === 0, crashes.slice(0, 3).join(' | ').slice(0, 500));
  for (const [k, n] of [...serverErrors].sort((a, b) => b[1] - a[1]).slice(0, 25)) note(`log ${n} × ${k}`);
  const scans = await sql`select relname, seq_scan::int, (seq_tup_read / greatest(seq_scan, 1))::int rows from pg_stat_user_tables where seq_tup_read / greatest(seq_scan, 1) > 5000 order by seq_tup_read desc limit 12`;
  note('big tables read in full:', JSON.stringify(scans));
}
servers.forEach(s => { s.stopping = true; s.kill(); });
await sql.end(); await db.close();
console.log(failures.length ? `\n${failures.length} FAILED:\n- ${failures.join('\n- ')}` : '\nAll passed');
process.exit(failures.length ? 1 : 0);
