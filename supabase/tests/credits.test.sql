-- Runs the credit rules against a plain Postgres with a stand-in for Supabase auth.
-- Usage: psql -v ON_ERROR_STOP=1 -f supabase/tests/credits.test.sql <database>
\set ON_ERROR_STOP on
\set QUIET on
\pset tuples_only on
\pset format unaligned

drop schema if exists public cascade; create schema public;
drop schema if exists auth cascade; create schema auth;
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role bypassrls; end if;
end $$;
create table auth.users (id uuid primary key default gen_random_uuid());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid', true), '')::uuid $$;
grant usage on schema public, auth to anon, authenticated, service_role;

\i supabase/migrations/0001_credits.sql

create temp table t (name text, ok boolean);
grant all on t to public;
create or replace function pg_temp.check(n text, c boolean) returns void language plpgsql as $$ begin
  insert into t values (n, c); if not c then raise exception 'FAILED: %', n; end if; end $$;

insert into auth.users (id) values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');

-- 1. Welcome credits were granted by the trigger
select pg_temp.check('welcome 5', (select balance from credit_accounts where user_id='00000000-0000-0000-0000-00000000000a') = 5);

-- 2. Spending works as the signed-in person, and is idempotent per job
set role authenticated; set request.uid = '00000000-0000-0000-0000-00000000000a';
select pg_temp.check('spend 2 -> 3', public.spend_credits(2, 'job-1') = 3);
select pg_temp.check('retry same job charges once', public.spend_credits(2, 'job-1') = 3);
select pg_temp.check('spend 3 -> 0', public.spend_credits(3, 'job-2') = 0);

-- 3. Cannot overspend
do $$ begin
  perform public.spend_credits(1, 'job-3'); raise exception 'FAILED: overspend allowed';
exception when others then
  if sqlerrm <> 'insufficient_credits' then raise; end if;
end $$;
select pg_temp.check('balance still 0', (select balance from credit_accounts where user_id=auth.uid()) = 0);

-- 4. People cannot write balances or ledger directly, nor call server-only functions
do $$ begin
  update credit_accounts set balance = 999; raise exception 'FAILED: direct update allowed';
exception when insufficient_privilege then null; end $$;
do $$ begin
  insert into credit_ledger (user_id, delta, reason, ref, balance_after) values (auth.uid(), 5, 'purchase', 'x', 5);
  raise exception 'FAILED: direct ledger insert allowed';
exception when insufficient_privilege then null; end $$;
do $$ begin
  perform public.grant_credits(auth.uid(), 100, 'purchase', 'free-money'); raise exception 'FAILED: client granted credits';
exception when insufficient_privilege then null; end $$;
do $$ begin
  perform public.apply_credits(auth.uid(), 100, 'adjustment', 'x'); raise exception 'FAILED: client called apply_credits';
exception when insufficient_privilege then null; end $$;

-- 5. Row security: person A cannot see person B's balance
select pg_temp.check('only own balance visible', (select count(*) from credit_accounts) = 1);
reset role;

-- 6. Server grants a payment once even if the webhook is delivered twice
set role service_role;
select pg_temp.check('purchase 50', public.grant_credits('00000000-0000-0000-0000-00000000000a', 50, 'purchase', 'ref-123') = 50);
select pg_temp.check('duplicate webhook ignored', public.grant_credits('00000000-0000-0000-0000-00000000000a', 50, 'purchase', 'ref-123') = 50);
select pg_temp.check('refund once', public.grant_credits('00000000-0000-0000-0000-00000000000a', 2, 'refund', 'job-1') = 52);
select pg_temp.check('refund twice ignored', public.grant_credits('00000000-0000-0000-0000-00000000000a', 2, 'refund', 'job-1') = 52);
reset role;

-- 7. The ledger adds up to the balance, for everyone
select pg_temp.check('ledger sums to balance',
  not exists (select 1 from credit_accounts a where a.balance <> coalesce((select sum(delta) from credit_ledger l where l.user_id = a.user_id), 0)));
select pg_temp.check('balance_after never negative', not exists (select 1 from credit_ledger where balance_after < 0));

\pset tuples_only off
select name, case when ok then 'ok' else 'FAIL' end as result from t;
