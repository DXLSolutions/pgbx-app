// Local development server: the app, admin panel and dealer app as static files plus the full API on an in-memory
// database with sample data. Providers run in their test modes (any email logs in, sandbox payments and identity checks).
//
//   npm install && npm run dev     ->  http://localhost:8080  (app)   /admin   /dealer
//
// Nothing here is used in production. Data is lost when the server stops.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMemoryDb } from '../server/memory-db.mjs';
import { hashPassword, newTotpSecret, totp } from '../server/security.mjs';
import { fetchSpot, priceFrom } from '../server/rates.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT || 8080);
Object.assign(process.env, { NODE_ENV: 'development', AUTH_TEST_MODE: '1', PAYMENT_PROVIDER: 'sandbox', KYC_PROVIDER: 'sandbox', CRON_SECRET: 'dev-cron', ...process.env });
const { handle } = await import('../server/api.mjs');
const { default: ratesHandler } = await import('../api/rates.mjs');
// The demo's own endpoints, so the demo at / works locally without reaching the deployed site
const { default: historyHandler } = await import('../api/history.mjs');

const db = await createMemoryDb();
// Live prices when the rate sources are reachable; otherwise clearly marked sample prices so buying can still be tried.
// The live sources are asked every 15 s at most (they block whoever asks too often); sample prices start from the last
// live ones, because the server refuses sudden jumps.
let warned = false, last = null, asked = 0;
const fetchRates = async opts => {
  if (Date.now() - asked > 15000) { asked = Date.now(); const s = await fetchSpot(last).catch(() => null); if (s) last = s; }
  if (last && Date.now() - asked < 15000 && Date.now() - Date.parse(last.at) < 20000) return priceFrom(last, opts);
  if (!warned) { console.log('Live rate sources unreachable: using SAMPLE prices for development.'); warned = true; }
  const at = new Date().toISOString(), q = usd => ({ usd: usd * (1 + (Math.random() - 0.5) * 0.002), updatedAt: at, source: 'sample (dev)' });
  return priceFrom({ spot: { XAU: q(last ? last.spot.XAU.usd : 3680), XAG: q(last ? last.spot.XAG.usd : 43) }, fx: last ? last.fx : { rate: 280, updatedAt: at, source: 'sample (dev)' }, warnings: [], at }, opts);
};
// Sample staff for trying the admin panel and dealer app. Passwords and authenticator secrets are printed below.
const staff = [
  { email: 'admin@pgbx.test', name: 'Sample Admin', role: 'admin', dealer: null },
  { email: 'ops@pgbx.test', name: 'Sample Operations', role: 'ops', dealer: null },
  { email: 'dealer@pgbx.test', name: 'Sample Dealer (Saddar)', role: 'dealer', dealer: 'd1' },
  { email: 'support@pgbx.test', name: 'Sample Support', role: 'support', dealer: null },
];
// RATE_CHAT=0: instant prices without the final-rate chat (the PGBX setting rate_chat_required, normally on)
if (process.env.RATE_CHAT === '0') await db.query(`update settings set value = 'false' where key = 'rate_chat_required'`);
for (const s of staff) {
  s.password = 'dev-' + s.role;
  s.secret = newTotpSecret();
  await db.query(`insert into staff (email, name, role, dealer_id, password_hash, totp_secret) values ($1, $2, $3, $4, $5, $6)`, [s.email, s.name, s.role, s.dealer, hashPassword(s.password), s.secret]);
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
const BLOCKED = /^\/(server|dev|tests|supabase|node_modules|mobile|scripts|api|\.git|\.[^/]*)(\/|$)|^\/package|\.(md|mjs|sql|sh)$/i;

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/v1')) return handle(req, res, { db, fetchRates });
  if (url.pathname.startsWith('/api/demo/v1')) return (await import('../api/demo.mjs')).default(req, res);   // the clickable staff demo
  if (url.pathname === '/api/rates') return ratesHandler(req, res);
  if (url.pathname === '/api/history') return historyHandler(req, res);
  let decoded; try { decoded = decodeURIComponent(url.pathname); } catch { res.statusCode = 400; return res.end(); }
  if (BLOCKED.test(decoded) || decoded.includes('\0')) { res.statusCode = 404; return res.end('Not found'); }   // checked after decoding
  let file = path.join(ROOT, decoded);
  if (file !== ROOT && !file.startsWith(ROOT + path.sep)) { res.statusCode = 400; return res.end(); }
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  else if (!path.extname(file) && fs.existsSync(file + '.html')) file += '.html';
  if (!fs.existsSync(file)) { res.statusCode = 404; return res.end('Not found'); }
  res.setHeader('Content-Type', TYPES[path.extname(file)] || 'application/octet-stream');
  res.setHeader('Cache-Control', 'no-store');
  fs.createReadStream(file).pipe(res);
}).listen(PORT, process.env.HOST || '127.0.0.1', () => {   // this machine only, unless HOST is set
  console.log(`PGBX dev server  http://localhost:${PORT}   admin: /admin   dealer: /dealer`);
  console.log('Customer login: any email and password, or Google (test mode; nothing is sent). Payments and identity checks: sandbox.');
  console.log('Sample staff (authenticator code changes every 30 s; current code shown, or add the secret to an authenticator app):');
  for (const s of staff) console.log(`  ${s.email.padEnd(18)} password ${s.password.padEnd(11)} secret ${s.secret}  code now ${totp(s.secret)}`);
});
