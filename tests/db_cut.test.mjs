// A database connection cut in the middle of an answer must not spoil the next answer on it. The postgres driver keeps
// its row counter, so the next rows arrive after an empty place: the first row looked missing, and /me told a logged-in
// customer that the session had expired. A small stand-in for PostgreSQL makes the cut happen at exactly that moment.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { connectPostgres } from '../server/db.mjs';

const msg = (type, ...parts) => { const body = Buffer.concat(parts), head = Buffer.alloc(5); head.write(type); head.writeInt32BE(body.length + 4, 1); return Buffer.concat([head, body]); };
const i16 = n => { const b = Buffer.alloc(2); b.writeInt16BE(n); return b; };
const i32 = n => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; };
const TEXT = 25, READY = msg('Z', Buffer.from('I'));
const COLUMNS = msg('T', i16(1), Buffer.from('email\0'), i32(0), i16(0), i32(TEXT), i16(-1), i32(-1), i16(0));
const row = s => msg('D', i16(1), i32(Buffer.byteLength(s)), Buffer.from(s));

// Answers every query with `rows`; the first `cuts` connections break after the first row
async function fakePostgres({ cuts, rows }) {
  let connections = 0; const sockets = new Set();
  const server = net.createServer(socket => {
    const cut = ++connections <= cuts; sockets.add(socket);
    let buf = Buffer.alloc(0), started = false;
    socket.on('error', () => {});
    socket.on('data', d => {
      buf = Buffer.concat([buf, d]);
      if (!started && buf.length >= 4 && buf.length >= buf.readInt32BE(0)) { buf = buf.subarray(buf.readInt32BE(0)); started = true; socket.write(Buffer.concat([msg('R', i32(0)), READY])); }
      while (started && buf.length >= 5 && buf.length > buf.readInt32BE(1)) {
        const type = String.fromCharCode(buf[0]); buf = buf.subarray(buf.readInt32BE(1) + 1);
        if (type === 'P') socket.write(msg('1'));
        if (type === 'D') socket.write(Buffer.concat([msg('t', i16(1), i32(TEXT)), COLUMNS]));
        if (type === 'B') socket.write(msg('2'));
        if (type === 'E') { if (cut) return socket.end(row(rows[0])); socket.write(Buffer.concat([...rows.map(row), msg('C', Buffer.from(`SELECT ${rows.length}\0`))])); }
        if (type === 'S') socket.write(READY);
      }
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { url: `postgres://u@127.0.0.1:${server.address().port}/x`, close: () => { server.close(); for (const s of sockets) s.destroy(); } };
}

test('after a connection is cut in the middle of an answer, the next answers are complete', { timeout: 20000 }, async t => {
  const pg = await fakePostgres({ cuts: 3, rows: ['a@example.com', 'b@example.com'] });
  const db = await connectPostgres(pg.url);
  t.after(() => { db.close(); pg.close(); });
  let lost = 0, right = 0;
  for (let i = 0; i < 9; i++) {
    let rows;
    try { rows = await db.query('select email from customers where name = $1', ['x']); } catch { lost++; continue; }
    assert.deepEqual(Array.from(rows, r => r && r.email), ['a@example.com', 'b@example.com']);
    assert.equal((await db.one('select email from customers where name = $1', ['x']))?.email, 'a@example.com');
    right++;
  }
  assert.equal(lost, 3, 'the cut answers themselves are errors');
  assert.equal(right, 6);
});
