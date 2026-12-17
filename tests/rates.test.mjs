// The price sources: asked once for all server instances, and buying goes on when one of them is down.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryDb } from '../server/memory-db.mjs';
import { sharedSpot, fetchSpot, priceFrom } from '../server/rates.mjs';

let db; const real = globalThis.fetch;
before(async () => { db = await createMemoryDb(); });
after(async () => { globalThis.fetch = real; await db.close(); });
const spotAt = usd => { const updatedAt = new Date().toISOString(); return { spot: { XAU: { usd, updatedAt, source: 't' }, XAG: { usd: 43, updatedAt, source: 't' } }, fx: { rate: 280, at: Date.now(), source: 't' }, warnings: [], at: updatedAt }; };
const older = secs => db.query(`update rate_feed set fetched_at = now() - make_interval(secs => $1), claimed_at = now() - make_interval(secs => $1)`, [secs]);

test('20 server instances ask the sources once, and all get the same price', async () => {
  let asked = 0; const source = async () => { asked++; await new Promise(r => setTimeout(r, 150)); return spotAt(3600 + asked); };
  const instances = () => Array.from({ length: 20 }, () => sharedSpot(source));
  const first = await Promise.all(instances().map(i => i(db)));
  assert.equal(asked, 1); assert.deepEqual(new Set(first.map(s => s.spot.XAU.usd)), new Set([3601]));
  await Promise.all(instances().map(i => i(db))); assert.equal(asked, 1);           // within 5 s
  await older(6); await Promise.all(instances().map(i => i(db))); assert.equal(asked, 2);
});

test('when the sources fail, the last price is kept with its own time, and they are asked again only after a pause', async () => {
  let asked = 0; const broken = async () => { asked++; throw new Error('down'); };
  await older(30);
  const s = await sharedSpot(broken)(db); assert.equal(s.spot.XAU.usd, 3602); assert.equal(asked, 1);
  await sharedSpot(broken)(db); assert.equal(asked, 1);
});

test('gold-api down: the next source answers; the dollar rate survives its sources being down', async () => {
  const hit = [];
  globalThis.fetch = async url => {
    const host = new URL(url).host; hit.push(host);
    if (host === 'forex-data-feed.swissquote.com') return Response.json([{ ts: Date.now(), spreadProfilePrices: [{ bid: url.includes('XAU') ? 3680 : 43, ask: url.includes('XAU') ? 3682 : 43.1 }] }]);
    return new Response('no', { status: 403 });
  };
  const s = await fetchSpot({ fx: { rate: 281, source: 'kept', at: Date.now() - 3 * 3600e3 } });
  assert.equal(s.spot.XAU.usd, 3681); assert.equal(s.spot.XAU.source, 'swissquote.com'); assert.equal(s.fx.rate, 281);
  const d = priceFrom(s); assert.ok(d.ok && d.metals.gold.buyTola > 300000 && d.metals.gold.sellTola < d.metals.gold.buyTola && d.products['g-1g'] > 0);
  hit.length = 0; await fetchSpot(s); assert.ok(!hit.includes('api.gold-api.com'));      // left alone for a minute
  globalThis.fetch = async () => new Response('no', { status: 500 });
  await assert.rejects(fetchSpot(null), /unavailable/);
});
