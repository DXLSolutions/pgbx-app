// One server process for the stress test, like one Vercel instance: the real API with the production database adapter.
// The price sources are answered here (a load test must not reach the real ones); the parent can switch them off.
import http from 'node:http';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { connectPostgres } from '../../server/db.mjs';
import { handle } from '../../server/api.mjs';

const db = await connectPostgres(process.env.STRESS_DB);
let feed = true;
let asked = 0;
globalThis.fetch = async url => {
  const u = new URL(url); if (u.host === 'api.gold-api.com' && u.pathname.endsWith('/XAU')) asked++;
  if (!feed) return new Response('', { status: 503 });
  const j = 1 + (Math.random() - 0.5) * 0.002, updatedAt = new Date().toISOString(), metal = u.pathname.split('/').pop();
  if (u.host === 'api.gold-api.com') return Response.json({ price: ({ XAU: 4500, XAG: 60 }[metal] || 100) * j, updatedAt });
  if (u.host === 'open.er-api.com') return Response.json({ rates: { PKR: 280 }, time_last_update_utc: updatedAt });
  return new Response('', { status: 503 });
};
const lag = monitorEventLoopDelay({ resolution: 10 }); lag.enable();
const server = http.createServer((req, res) => handle(req, res, { db }));
server.keepAliveTimeout = 60000;
server.listen(0, '127.0.0.1', () => process.send({ port: server.address().port }));
process.on('unhandledRejection', e => { process.send({ crash: 'unhandledRejection: ' + (e && e.stack || e) }); });
process.on('uncaughtException', e => { process.send({ crash: 'uncaughtException: ' + (e && e.stack || e) }); });
process.on('message', m => {
  if (m.feed !== undefined) feed = m.feed;
  if (m.stats) { const u = process.memoryUsage(); process.send({ stats: { asked, rssMb: Math.round(u.rss / 1e6), heapMb: Math.round(u.heapUsed / 1e6), lagP99ms: Math.round(lag.percentile(99) / 1e6), lagMaxMs: Math.round(lag.max / 1e6) } }); lag.reset(); }
});
