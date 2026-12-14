-- Core servicing tables for the Trueline line of credit portal.
-- Access is enforced in the database (row level security), not only in the app:
--   * staff (owner, accounting, underwriting, servicing) must be signed in with two-factor (aal2)
--   * customers see only their own account
--   * bank account numbers are visible only to owner and accounting
--   * every change is written to audit_log by trigger; audit_log cannot be edited

create extension if not exists pgcrypto;

-- ---------- people ----------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  -- null role = no access until the owner assigns one
  role text check (role in ('owner','accounting','underwriting','servicing','customer','syndicator','broker')),
  account_id uuid,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email) on conflict do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid()
$$;
create or replace function public.my_account() returns uuid
language sql stable security definer set search_path = public as $$
  select account_id from public.profiles where id = auth.uid()
$$;
create or replace function public.mfa_ok() returns boolean
language sql stable as $$ select coalesce(auth.jwt()->>'aal','') = 'aal2' $$;
create or replace function public.is_staff() returns boolean
language sql stable as $$ select public.my_role() in ('owner','accounting','underwriting','servicing') and public.mfa_ok() $$;
create or replace function public.has_role(variadic roles text[]) returns boolean
language sql stable as $$ select public.my_role() = any(roles) and public.mfa_ok() $$;

-- ---------- accounts (one per line of credit / deal) ----------
create sequence public.deal_seq start 1001;
create table public.accounts (
  id uuid primary key default gen_random_uuid(),
  deal_id text unique not null default ('LOC-' || nextval('public.deal_seq')),
  name text not null,
  contact text,
  email text,
  mode text not null default 'loan' check (mode in ('loan','mca')),
  credit_limit numeric(14,2) not null check (credit_limit >= 0),
  pay_day int not null default 1 check (pay_day between 0 and 6),
  def_rate numeric(10,6) not null default 0.8952,
  def_term int not null default 36,
  draw_fee_pct numeric(8,6) not null default 0.06,
  orig_pct numeric(8,6) not null default 0,
  nsf_fee numeric(10,2) not null default 35,
  early_payoff_disc numeric(8,6) not null default 0,
  paydown_target text not null default 'oldest',
  paydown_effect text not null default 'reamortize' check (paydown_effect in ('reamortize','shorten')),
  expires date,
  status text not null default 'active' check (status in ('active','frozen','closed')),
  broker_id uuid,
  created_at timestamptz not null default now()
);
alter table public.profiles add constraint profiles_account_fk foreign key (account_id) references public.accounts(id) on delete set null;

create table public.bank_accounts (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  holder text, bank_name text,
  routing text check (routing ~ '^[0-9]{9}$'),
  account_number text,
  last4 text generated always as (right(account_number, 4)) stored,
  acct_type text default 'checking',
  verified text,
  voided_check_path text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.draws (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete restrict,
  draw_date date not null,
  amount numeric(14,2) not null check (amount > 0),
  rate numeric(10,6) not null,
  term int not null check (term > 0),
  fee_pct numeric(8,6) not null default 0,
  note text,
  disbursed boolean not null default false,
  disbursed_ref text,
  created_at timestamptz not null default now()
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete restrict,
  pay_date date not null,
  amount numeric(14,2) not null check (amount > 0),
  status text not null default 'pending' check (status in ('pending','cleared','returned')),
  method text not null default 'ACH',
  kind text not null default 'regular' check (kind in ('regular','paydown')),
  target text, effect text,
  ref text, bank_ref text, trace text,
  clear_date date, ret_code text, ret_date date,
  note text,
  created_at timestamptz not null default now()
);

create table public.fees (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete restrict,
  fee_date date not null,
  amount numeric(14,2) not null check (amount > 0),
  description text not null,
  created_at timestamptz not null default now()
);

create table public.requests (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  kind text not null check (kind in ('draw','paydown','reconciliation')),
  req_date date not null default current_date,
  amount numeric(14,2) not null default 0,
  target text, note text,
  status text not null default 'pending' check (status in ('pending','approved','declined')),
  decided_by uuid references auth.users(id), decided_at timestamptz,
  created_by uuid references auth.users(id) default auth.uid(),
  created_at timestamptz not null default now()
);

create index on public.draws(account_id);
create index on public.payments(account_id, pay_date);
create index on public.fees(account_id);
create index on public.requests(account_id, status);
create index on public.bank_accounts(account_id);

-- ---------- audit log (append-only) ----------
create table public.audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor uuid default auth.uid(),
  actor_email text,
  table_name text not null,
  op text not null,
  row_id uuid,
  account_id uuid,
  old_row jsonb,
  new_row jsonb
);
create index on public.audit_log(account_id, at desc);

create or replace function public.audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end;
        n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
begin
  -- never copy full bank account numbers into the log
  if tg_table_name = 'bank_accounts' then
    o := o - 'account_number'; n := n - 'account_number';
  end if;
  insert into public.audit_log(actor, actor_email, table_name, op, row_id, account_id, old_row, new_row)
  values (auth.uid(), (select email from public.profiles where id = auth.uid()), tg_table_name, tg_op,
          coalesce((n->>'id')::uuid, (o->>'id')::uuid),
          case when tg_table_name = 'accounts' then coalesce((n->>'id')::uuid,(o->>'id')::uuid)
               else coalesce((n->>'account_id')::uuid,(o->>'account_id')::uuid) end,
          o, n);
  return coalesce(new, old);
end $$;

do $$ declare t text; begin
  foreach t in array array['accounts','bank_accounts','draws','payments','fees','requests','profiles'] loop
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$s for each row execute function public.audit_trigger()', t);
  end loop;
end $$;

-- ---------- row level security ----------
alter table public.profiles enable row level security;
alter table public.accounts enable row level security;
alter table public.bank_accounts enable row level security;
alter table public.draws enable row level security;
alter table public.payments enable row level security;
alter table public.fees enable row level security;
alter table public.requests enable row level security;
alter table public.audit_log enable row level security;

-- profiles: everyone reads their own; staff read all; only the owner changes roles
create policy profiles_self on public.profiles for select using (id = auth.uid() or public.is_staff());
create policy profiles_owner_update on public.profiles for update using (public.has_role('owner')) with check (public.has_role('owner'));

-- accounts and their activity: staff read and write; customers read their own account
create policy accounts_read on public.accounts for select using (public.is_staff() or id = public.my_account());
create policy accounts_write on public.accounts for all using (public.has_role('owner','underwriting','servicing','accounting')) with check (public.has_role('owner','underwriting','servicing','accounting'));

do $$ declare t text; begin
  foreach t in array array['draws','payments','fees'] loop
    execute format('create policy %1$s_read on public.%1$s for select using (public.is_staff() or account_id = public.my_account())', t);
    execute format('create policy %1$s_write on public.%1$s for all using (public.is_staff()) with check (public.is_staff())', t);
  end loop;
end $$;

-- requests: customers can read and create pending requests for their own account
create policy requests_read on public.requests for select using (public.is_staff() or account_id = public.my_account());
create policy requests_customer_insert on public.requests for insert
  with check (account_id = public.my_account() and status = 'pending' and public.my_role() = 'customer');
create policy requests_staff_write on public.requests for update using (public.is_staff()) with check (public.is_staff());

-- bank accounts: owner and accounting only (customers never see full numbers)
create policy bank_read on public.bank_accounts for select using (public.has_role('owner','accounting'));
create policy bank_write on public.bank_accounts for all using (public.has_role('owner','accounting')) with check (public.has_role('owner','accounting'));

-- audit log: staff read; nobody updates or deletes (no policies for those)
create policy audit_read on public.audit_log for select using (public.is_staff());

-- customers need the last 4 digits of their bank account for display, without the full number
create view public.account_bank_display with (security_invoker = false) as
  select account_id, bank_name, last4 from public.bank_accounts
  where active and (public.is_staff() or account_id = public.my_account());
grant select on public.account_bank_display to authenticated;
