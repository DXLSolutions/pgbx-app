-- Found by the stress test (tests/stress): these were read in full on every refresh, chat or staff screen
create index price_alerts_customer on price_alerts (customer_id);                                   -- every app refresh
create index price_locks_confirmation on price_locks (confirmation_id) where confirmation_id is not null;   -- every open chat
create index notifications_to_push on notifications (id) where push and pushed_at is null;          -- sending phone notifications
create index orders_credited_at on orders (credited_at) where status = 'credited';                  -- today's sales
create index payments_created_at on payments (created_at);                                          -- reconciliation
create index ledger_product on ledger (product_id) include (delta);                                 -- reconciliation
create index kyc_checks_open on kyc_checks (status, created_at) where status in ('review', 'submitted', 'started');

-- The latest answer of the price sources, shared by every server instance (server/rates.mjs)
create table rate_feed (
  id int primary key check (id = 1),
  data jsonb,
  fetched_at timestamptz,
  claimed_at timestamptz
);
insert into rate_feed (id) values (1);
alter table rate_feed enable row level security;
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on rate_feed from %I', r); end if;
  end loop;
end $$;
