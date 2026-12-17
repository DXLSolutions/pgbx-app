-- Customers log in with a verified email (email and password, or Google) instead of a mobile number.
--   auth_uid      the Firebase user behind the login
--   login_email   the verified address, lower case; empty for accounts opened with a mobile number before this change
--   phone         now an optional contact number. It proves nothing, so it no longer has to be unique (otherwise anyone
--                 could claim someone else's number first)
alter table customers add column auth_uid text unique;
alter table customers add column login_email text unique check (login_email = lower(login_email) and login_email like '%_@_%');
alter table customers add column closed_email text;            -- kept until purge for records, like closed_phone
alter table customers add column closed_auth_uid text;         -- the Firebase login still to be deleted after closing
alter table customers drop constraint customers_phone_key;
create index customers_phone on customers (phone) where phone is not null;

-- Closing frees the email, so the person can open a new account later, and queues the login itself for deletion
alter function fn_close_account(uuid) rename to fn_close_account_base;
create function fn_close_account(p_customer uuid) returns jsonb language plpgsql as $$
declare r jsonb;
begin
  r := fn_close_account_base(p_customer);
  if (r ->> 'closed')::boolean then
    update customers set closed_email = login_email, login_email = null, closed_auth_uid = auth_uid, auth_uid = null where id = p_customer;
  end if;
  return r;
end $$;

create or replace function fn_purge_closed() returns int language plpgsql as $$
declare n int;
begin
  n := fn_purge_closed_base();
  update customers set closed_email = null where purged_at is not null and closed_email is not null;
  update chat_messages m set body = '[removed]' from rate_chats c, customers u
    where c.id = m.chat_id and u.id = c.customer_id and u.purged_at is not null and m.body <> '[removed]' and m.sender <> 'system';
  update chat_attachments a set data = null, name = '[removed]' from rate_chats c, customers u
    where c.id = a.chat_id and u.id = c.customer_id and u.purged_at is not null and a.data is not null;
  update rate_confirmations r set note = null from rate_chats c, customers u
    where c.id = r.chat_id and u.id = c.customer_id and u.purged_at is not null and r.note is not null;
  update bar_sales b set payout_to = '[removed]' from customers u
    where u.id = b.customer_id and u.purged_at is not null and b.status = 'paid_out' and b.payout_to <> '[removed]';
  return n;
end $$;

-- ---------- hardening, as for every function ----------
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f' loop
    execute format('alter function %s set search_path = public, pg_temp', f);
  end loop;
end $$;
revoke execute on all functions in schema public from public;
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = r) then
      execute format('revoke all on all functions in schema public from %I', r);
    end if;
  end loop;
end $$;
