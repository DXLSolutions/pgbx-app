// In-app payment off: paying opens WhatsApp with PGBX staff, and staff record the payment in the admin panel. `npm test`.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createMemoryDb } from '../server/memory-db.mjs';
import { hashPassword, newTotpSecret, totp } from '../server/security.mjs';

Object.assign(process.env, { AUTH_TEST_MODE: '1', KYC_PROVIDER: 'sandbox', CRON_SECRET: 'cron-test' });
delete process.env.PAYMENT_PROVIDER;                              // unset means WhatsApp
const { handle } = await import('../server/api.mjs');

let db, server, base;
const fakeRates = async () => { const at = new Date().toISOString(); return { ok: true, usdPkr: { rate: 280 }, metals: { gold: { buyTola: 466560, sellTola: 460000, source: 'test', sourceUpdatedAt: at }, silver: { buyTola: 6400, sellTola: 6240, sourceUpdatedAt: at } } }; };
async function call(method, path, { body, token, ip = '10.0.0.1' } = {}) {
  const r = await fetch(base + path, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}), 'x-real-ip': ip }, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: r.status, data: await r.json().catch(() => null) };
}
const ok = r => { assert.equal(r.status, 200, JSON.stringify(r.data)); return r.data; };
const err = (r, status, code) => { assert.equal(r.status, status, JSON.stringify(r.data)); if (code) assert.equal(r.data.error, code); };
const key = () => 'key-' + Math.random().toString(36).slice(2);
const day = n => new Date(Date.now() + 5 * 3600e3 + n * 86400e3).toISOString().slice(0, 10);
async function verified(phone, ip) {
  const { token } = ok(await call('POST', '/api/v1/auth/login', { body: { testEmail: phone + '@test.pk', device: 'Test', cookie: false }, ip }));
  const k = ok(await call('POST', '/api/v1/kyc', { token, body: {} }));
  ok(await call('POST', `/api/v1/kyc/${k.check.id}/submit`, { token, body: { cnic: '42101' + phone.slice(-7) + '1', name: 'Ayesha Khan', dob: '1990-05-01', expiry: '2031-01-01' } }));
  return token;
}
async function staffToken(role, ip) {
  const email = role + Math.random().toString(36).slice(2, 8) + '@pgbx.test', password = 'pw-' + role + '-long', secret = newTotpSecret();
  await db.query(`insert into staff (email, name, role, password_hash, totp_secret) values ($1, $2, $3, $4, $5)`, [email, 'Staff ' + role, role, hashPassword(password), secret]);
  const { token } = ok(await call('POST', '/api/v1/staff/login', { body: { email, password, cookie: false }, ip }));
  ok(await call('POST', '/api/v1/staff/mfa', { token, body: { code: totp(secret) }, ip }));
  return token;
}
const record = (token, p, over = {}) => call('POST', '/api/v1/admin/payments/confirm', { token, body: { kind: p.kind, id: p.id, amount_pkr: p.amount_pkr, reference: 'HBL-778899', ...over } });

before(async () => {
  db = await createMemoryDb(); await db.query(`update settings set value = 'false' where key = 'rate_chat_required'`);
  server = http.createServer((req, res) => handle(req, res, { db, fetchRates: fakeRates }));
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await db.close(); });

test('every purchase opens WhatsApp with its reference, and staff recording it credits the account', async () => {
  assert.equal(ok(await call('GET', '/api/v1/config')).payments.provider, 'whatsapp');
  const t = await verified('3002220001', '10.1.0.1');
  const ops = await staffToken('ops', '10.1.9.1');

  // gold bar order
  const l = ok(await call('POST', '/api/v1/locks', { token: t, body: { products: ['g-1g'] } }));
  const o = ok(await call('POST', '/api/v1/orders', { token: t, body: { lockId: l.lock.id, lines: [{ productId: 'g-1g', units: 1 }], method: 'bank', idempotencyKey: key() } }));
  assert.equal(o.order.status, 'pending_payment');
  assert.equal(o.payment.action.type, 'redirect');
  const url = new URL(o.payment.action.url);
  assert.equal(url.origin + url.pathname, 'https://wa.me/923033521555');
  assert.ok(url.searchParams.get('text').includes(o.order.receipt_no) && url.searchParams.get('text').includes(o.order.total_pkr.toLocaleString('en-US')));

  // $1 gold, appraisal, gift
  const m = ok(await call('POST', '/api/v1/micro/buy', { token: t, body: { units: 3, idempotencyKey: key() } }));
  assert.ok(decodeURIComponent(m.payment.action.url).includes(m.order.ref));
  const a = ok(await call('POST', '/api/v1/appraisals', { token: t, body: { city: 'Karachi', area: 'DHA', address: 'House 1, Street 2, Phase 6', phone: '03001234567', date: day(3), slot: '10:00-12:00', items: [{ metal: 'gold', karat: '22K', approx_g: 10 }] } }));
  assert.ok(decodeURIComponent(a.payment.action.url).includes(a.appraisal.ref));
  const g = ok(await call('POST', '/api/v1/gifts', { token: t, body: { item: 'gg-1g', shape: 'coin', design: 'wedding', engraving: '', message: '', packaging: 'standard', recipientName: 'Sara Ahmed', recipientPhone: '03211234567', recipientCity: 'Lahore', recipientAddress: 'House 9, Model Town, Lahore', deliverBy: day(8) } }));
  assert.ok(decodeURIComponent(g.payment.action.url).includes(g.gift.ref));

  const list = ok(await call('GET', '/api/v1/admin/payments', { token: ops }));
  assert.equal(list.whatsapp, '+923033521555');
  assert.equal(list.payments.length, 4);
  assert.ok(list.payments.every(p => p.waiting));
  assert.equal(ok(await call('GET', '/api/v1/admin/overview', { token: ops })).payments_waiting, 4);
  const find = id => list.payments.find(p => p.id === id);

  err(await record(ops, find(o.order.id), { reference: '' }), 400, 'BAD_REFERENCE');
  err(await record(ops, find(o.order.id), { amount_pkr: 0 }), 400, 'BAD_AMOUNT');
  err(await record(ops, { ...find(o.order.id), kind: 'nope' }), 400, 'BAD_ACTION');
  assert.equal(ok(await record(ops, find(o.order.id))).status, 'credited');
  assert.equal(ok(await record(ops, find(o.order.id))).status, 'credited');      // a second click changes nothing
  assert.equal(ok(await record(ops, find(m.order.id))).status, 'credited');
  assert.equal(ok(await record(ops, find(a.appraisal.id))).status, 'booked');
  assert.equal(ok(await record(ops, find(g.gift.id))).status, 'placed');

  // the customer sees it
  const wallet = ok(await call('GET', '/api/v1/orders', { token: t })).orders.find(x => x.id === o.order.id);
  assert.equal(wallet.status, 'credited');
  assert.equal((await db.one(`select count(*)::int n from ledger where ref = $1`, [o.order.receipt_no])).n, 1);   // credited once
  assert.ok(ok(await call('GET', '/api/v1/micro', { token: t })).gold.grams > 0);
  assert.ok(ok(await call('GET', '/api/v1/notifications', { token: t })).notifications.some(n => n.title === 'Purchase confirmed'));
  assert.equal(ok(await call('GET', '/api/v1/admin/payments', { token: ops })).payments.length, 0);
  // who recorded what is in the audit log
  assert.equal((await db.one(`select count(*)::int n from audit_log where action = 'payment.recorded'`)).n, 5);
});

test('a wrong amount or a late payment is held for operations, never credited', async () => {
  const t = await verified('3002220002', '10.1.0.2');
  const ops = await staffToken('ops', '10.1.9.2');
  const order = async () => {
    const l = ok(await call('POST', '/api/v1/locks', { token: t, body: { products: ['g-1g'] } }));
    return ok(await call('POST', '/api/v1/orders', { token: t, body: { lockId: l.lock.id, lines: [{ productId: 'g-1g', units: 1 }], method: 'bank', idempotencyKey: key() } })).order;
  };
  const short = await order();
  assert.equal(ok(await record(ops, { kind: 'order', id: short.id, amount_pkr: short.total_pkr - 1000 })).status, 'flagged');

  const late = await order();
  await db.query(`update orders set created_at = now() - interval '2 hours' where id = $1`, [late.id]);
  await db.query(`select fn_expire_orders()`);
  const p = ok(await call('GET', '/api/v1/admin/payments', { token: ops })).payments.find(x => x.id === late.id);
  assert.equal(p.status, 'expired'); assert.equal(p.waiting, false);         // lapsed ones stay listed for a day
  assert.equal(ok(await record(ops, p)).status, 'flagged');
  assert.equal((await db.one(`select count(*)::int n from ledger where ref in ($1, $2)`, [short.receipt_no, late.receipt_no])).n, 0);
});

test('only administrators and operations can record payments', async () => {
  const support = await staffToken('support', '10.1.9.3');
  err(await call('GET', '/api/v1/admin/payments', { token: support }), 403, 'FORBIDDEN');
  err(await call('POST', '/api/v1/admin/payments/confirm', { token: support, body: { kind: 'order', id: '00000000-0000-0000-0000-000000000000', amount_pkr: 1, reference: 'abc' } }), 403, 'FORBIDDEN');
  const t = await verified('3002220003', '10.1.0.3');
  err(await call('GET', '/api/v1/admin/payments', { token: t }), 401);
  const ops = await staffToken('ops', '10.1.9.4');
  err(await call('POST', '/api/v1/admin/payments/confirm', { token: ops, body: { kind: 'order', id: '00000000-0000-0000-0000-000000000000', amount_pkr: 1, reference: 'abc' } }), 404, 'NOT_FOUND');
});
