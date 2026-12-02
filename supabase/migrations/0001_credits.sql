-- Aplymac credits: AI upscaling is paid for with credits.
--
-- Safety rules built into the database itself:
--   * A balance can never go below zero.
--   * Every change is written to an append-only ledger.
--   * Spending is one atomic step, so two taps at once cannot spend the same credit twice.
--   * The same payment or refund can only ever be applied once (idempotency key).
--   * People can read their own balance and history, but can never change them directly.
--     Only the server (service role) can add credits.

create table if not exists public.credit_accounts (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  balance    integer not null default 0 check (balance >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.credit_ledger (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  delta      integer not null check (delta <> 0),
  reason     text not null check (reason in ('welcome', 'purchase', 'spend', 'refund', 'adjustment')),
  ref        text not null,
  balance_after integer not null check (balance_after >= 0),
  created_at timestamptz not null default now(),
  -- The same payment / job / refund can only be recorded once.
  unique (reason, ref)
);

create index if not exists credit_ledger_user_idx on public.credit_ledger (user_id, created_at desc);

create table if not exists public.payments (
  reference    text primary key,            -- Paystack transaction reference
  user_id      uuid not null references auth.users (id) on delete cascade,
  pack         text not null,
  credits      integer not null check (credits > 0),
  amount_kobo  integer not null check (amount_kobo > 0),
  status       text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  created_at   timestamptz not null default now(),
  paid_at      timestamptz
);

alter table public.credit_accounts enable row level security;
alter table public.credit_ledger   enable row level security;
alter table public.payments        enable row level security;

drop policy if exists "read own balance" on public.credit_accounts;
create policy "read own balance" on public.credit_accounts for select using (user_id = auth.uid());
drop policy if exists "read own ledger" on public.credit_ledger;
create policy "read own ledger" on public.credit_ledger for select using (user_id = auth.uid());
drop policy if exists "read own payments" on public.payments;
create policy "read own payments" on public.payments for select using (user_id = auth.uid());

-- No insert/update/delete policies exist, so the client cannot write to these tables at all.
revoke all on public.credit_accounts, public.credit_ledger, public.payments from anon, authenticated;
grant select on public.credit_accounts, public.credit_ledger, public.payments to authenticated;

-- Adds (or, with a negative amount, removes) credits. Server-side only.
create or replace function public.apply_credits(p_user uuid, p_delta integer, p_reason text, p_ref text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_balance integer;
  v_existing integer;
begin
  if p_delta = 0 then raise exception 'delta_must_not_be_zero'; end if;

  -- Already applied? Return the balance recorded then, without applying it twice.
  select balance_after into v_existing from credit_ledger where reason = p_reason and ref = p_ref;
  if found then
    return (select balance from credit_accounts where user_id = p_user);
  end if;

  insert into credit_accounts (user_id, balance) values (p_user, 0) on conflict (user_id) do nothing;

  -- The row lock makes concurrent spends line up one after another.
  select balance into v_balance from credit_accounts where user_id = p_user for update;

  if v_balance + p_delta < 0 then raise exception 'insufficient_credits'; end if;

  update credit_accounts set balance = v_balance + p_delta, updated_at = now() where user_id = p_user;
  insert into credit_ledger (user_id, delta, reason, ref, balance_after)
    values (p_user, p_delta, p_reason, p_ref, v_balance + p_delta);

  return v_balance + p_delta;
exception
  when unique_violation then
    -- Two identical requests raced: the other one won. Report the current balance.
    return (select balance from credit_accounts where user_id = p_user);
end;
$$;

-- The person spends their own credits. `p_ref` is the id of the upscale job, so a retry cannot charge twice.
create or replace function public.spend_credits(p_amount integer, p_ref text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'invalid_amount'; end if;
  return public.apply_credits(auth.uid(), -p_amount, 'spend', p_ref);
end;
$$;

-- Server only: credit a verified payment, a refund or a welcome gift.
create or replace function public.grant_credits(p_user uuid, p_amount integer, p_reason text, p_ref text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_amount is null or p_amount <= 0 then raise exception 'invalid_amount'; end if;
  if p_reason not in ('welcome', 'purchase', 'refund', 'adjustment') then raise exception 'invalid_reason'; end if;
  return public.apply_credits(p_user, p_amount, p_reason, p_ref);
end;
$$;

revoke all on function public.apply_credits(uuid, integer, text, text) from public, anon, authenticated;
revoke all on function public.grant_credits(uuid, integer, text, text) from public, anon, authenticated;
revoke all on function public.spend_credits(integer, text) from public, anon;
grant execute on function public.spend_credits(integer, text) to authenticated;
grant execute on function public.grant_credits(uuid, integer, text, text) to service_role;
grant select, insert, update on public.credit_accounts, public.credit_ledger, public.payments to service_role;
-- service_role (used only by our server) is the only caller of grant_credits.

-- Everyone who signs up gets a few free credits to try the AI upscaler.
create or replace function public.give_welcome_credits()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.apply_credits(new.id, 5, 'welcome', new.id::text);
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_credits on auth.users;
create trigger on_auth_user_created_credits
  after insert on auth.users
  for each row execute function public.give_welcome_credits();
