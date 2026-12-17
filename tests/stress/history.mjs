// Records of n earlier customers, so the stress test runs on a database the size PGBX will have after some months
export const history = n => `
  insert into customers (auth_uid, login_email, email, name, phone, cnic, kyc_status, kyc_at, terms_version)
    select 'old:' || i, 'old' || i || '@example.com', 'old' || i || '@example.com', 'Customer ' || i, '3' || lpad(i::text, 9, '0'), '42101-' || lpad(i::text, 7, '0') || '-1', 'verified', now(), '1.0' from generate_series(1, ${n}) i;
  create temp table o as select id cid, row_number() over () n from customers;
  insert into rate_snapshots (gold_buy_tola, gold_sell_tola, silver_buy_tola, silver_sell_tola, source, usd_pkr, fetched_at)
    select 466560, 460000, 6400, 6240, 'old', 280, now() - i * interval '5 seconds' from generate_series(50000, 12, -1) i;
  insert into sessions (token_hash, customer_id, device, expires_at) select md5(cid::text || k), cid, 'Phone', now() + interval '20 days' from o, generate_series(1, 2) k;
  insert into price_locks (customer_id, snapshot_id, prices, created_at, expires_at) select cid, (select min(id) from rate_snapshots), '{"g-1g": 41200}', now() - interval '4 days', now() - interval '4 days' from o;
  create index tmp_lock on price_locks (customer_id);
  insert into orders (customer_id, lock_id, idempotency_key, method, total_pkr, receipt_no, status, created_at, paid_at, credited_at)
    select cid, (select id from price_locks where customer_id = cid), 'old-' || k, 'bank', 41200, 'OLD-' || n || '-' || k, 'credited', now() - (k + 1) * interval '2 days', now(), now() from o, generate_series(1, 5) k;
  drop index tmp_lock;
  insert into order_lines (order_id, product_id, units, unit_price_pkr) select id, 'g-1g', 1, 41200 from orders;
  insert into payments (order_id, provider, provider_ref, amount_pkr, status) select id, 'old', 'old-' || id, 41200, 'succeeded' from orders;
  insert into ledger (customer_id, product_id, delta, reason, ref, unit_price_pkr, created_at, created_by) select customer_id, 'g-1g', 1, 'purchase', receipt_no, 41200, created_at, 'old' from orders;
  insert into notifications (customer_id, kind, title, body, push, created_at, pushed_at)
    select cid, 'purchase', 'Purchase confirmed', 'OLD', true, now() - k * interval '1 day', now() - k * interval '1 day' from o, generate_series(1, 15) k;
  insert into audit_log (actor, action, entity, entity_id, data, at) select 'customer:' || cid, 'login', 'customer', cid::text, '{}', now() - k * interval '6 hours' from o, generate_series(1, 20) k;
  insert into kyc_checks (customer_id, provider, status, decided_at) select cid, 'old', 'passed', now() from o;
  insert into price_alerts (customer_id, metal, dir, target_pkr) select cid, 'gold', 'below', 100000 + n from o;
  insert into rate_chats (ref, customer_id, kind, details, summary, status, last_customer_at, staff_read_at, created_at, last_message_at)
    select 'OLD-C-' || n, cid, 'buy_bars', '{"lines":[{"product_id":"g-1g","units":1}]}', '1 bar', 'completed', now() - interval '3 days', now(), now() - interval '3 days', now() - interval '3 days' from o;
  insert into chat_messages (chat_id, sender, body) select id, 'customer', 'hello' from rate_chats, generate_series(1, 6);
  update dealer_stock set units = 100000;
`;
