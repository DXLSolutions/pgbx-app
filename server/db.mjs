// Database access for the API. One small interface, two engines:
//   production  -> PostgreSQL via DATABASE_URL: Google Cloud SQL (public IP, SSL required, port 5432) or Supabase (pooled string, port 6543)
//   tests / dev -> PGlite (PostgreSQL compiled to WebAssembly, in memory): server/memory-db.mjs
// Business rules live in SQL functions (supabase/migrations), so both engines behave the same.
const INT8 = 20, JSON_OID = 114, JSONB_OID = 3802;
const TEXT_ARRAY = 1009, UUID_ARRAY = 2951;
const asJson = v => (typeof v === 'string' ? v : JSON.stringify(v));

// Text and uuid arrays, written and read here (the driver would otherwise look the types up on every new connection, and
// a connection cut during that lookup crashes the whole server process)
const toArray = xs => (Array.isArray(xs) ? '{' + xs.map(x => (x === null || x === undefined ? 'null' : '"' + String(x).replace(/[\\"]/g, m => '\\' + m) + '"')).join(',') + '}' : xs);
export function fromArray(s) {
  const out = [];
  for (const m of String(s).slice(1, -1).matchAll(/"((?:[^"\\]|\\.)*)"|([^,]+)/g)) out.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, '$1') : m[2] === 'NULL' ? null : m[2]);
  return out;
}

// Wraps an engine as { query(text, params) -> rows, one(text, params) -> row | null }
export function wrap(run, close) {
  const query = async (text, params = []) => run(text, params);
  return { query, one: async (text, params) => (await query(text, params))[0] || null, close };
}

let shared = null;
export function getDb() {
  if (shared) return shared;
  const url = process.env.DATABASE_URL;
  if (url) return (shared = connectPostgres(url));
  // Or the connection string is kept in Google Secret Manager (server/secrets.mjs), so no password is copied into Vercel
  const name = process.env.DATABASE_URL_SECRET;
  if (!name) return null;                                    // not connected yet: the API reports live: false
  return (shared = import('./secrets.mjs').then(m => m.readSecret(name)).then(u => (u ? connectPostgres(u) : null))
    .then(db => { if (!db) shared = null; return db; })
    .catch(e => { shared = null; console.error('Database connection string unavailable:', e.message); return null; }));   // tried again on the next request
}

export async function connectPostgres(url) {
  const { default: postgres } = await import('postgres');
  const sql = postgres(url, {
    max: 3, idle_timeout: 20, connect_timeout: 10, prepare: false,  // prepare:false for Supabase's transaction pooler
    connection: { statement_timeout: 10000 },                // no query may hold a connection for more than 10 s
    fetch_types: false,                                      // see toArray
    ssl: /localhost|127\.0\.0\.1/.test(url) ? false : 'require',
    // Parameters go to postgres.js as they are: arrays stay arrays (for any($1::uuid[]) and the like) and objects are
    // sent as JSON. Text that is already JSON passes through unchanged instead of being encoded a second time.
    types: {
      bigint: { to: INT8, from: [INT8], serialize: String, parse: Number },
      textArray: { to: TEXT_ARRAY, from: [TEXT_ARRAY], serialize: toArray, parse: fromArray },
      uuidArray: { to: UUID_ARRAY, from: [UUID_ARRAY], serialize: toArray, parse: fromArray },
      json: { to: JSON_OID, from: [JSON_OID], serialize: asJson, parse: JSON.parse },
      jsonb: { to: JSONB_OID, from: [JSONB_OID], serialize: asJson, parse: JSON.parse },
    },
  });
  return wrap(async (text, params) => {
    const rows = await sql.unsafe(text, params);
    // An answer cut off with the connection must never look like "nothing found" (it would log the customer out)
    if (!rows.command) throw Object.assign(new Error('Database connection lost'), { code: 'CONNECTION_CLOSED' });
    // The first answer after a cut can start with empty places: the driver (postgres 3.4.9) forgets to reset its row
    // counter. The rows themselves are complete, so only the empty places are dropped; otherwise one() would say
    // "nothing found" and log the customer out.
    return rows.length > rows.count ? rows.filter(() => true) : rows;
  }, () => sql.end());
}
