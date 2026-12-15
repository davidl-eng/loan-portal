-- Weekly syndicator payouts, contributions received, float fees and broker chargebacks (both need approval),
-- broker commission payments, and read access for syndicator and broker logins.

alter table public.profiles add column syndicator_id uuid references public.syndicators(id) on delete set null;
alter table public.profiles add column broker_id uuid references public.brokers(id) on delete set null;

create or replace function public.my_syndicator() returns uuid language sql stable security definer set search_path = public as $$
  select syndicator_id from public.profiles where id = auth.uid() and role = 'syndicator' $$;
create or replace function public.my_broker() returns uuid language sql stable security definer set search_path = public as $$
  select broker_id from public.profiles where id = auth.uid() and role = 'broker' $$;
-- Deals a syndicator or broker login may see (security definer, so the policies below don't loop through RLS).
create or replace function public.my_deals() returns setof uuid language sql stable security definer set search_path = public as $$
  select account_id from public.participations where syndicator_id = public.my_syndicator()
  union select id from public.accounts where broker_id is not null and broker_id = public.my_broker() $$;

create table public.syndication_settings (
  id int primary key default 1 check (id = 1),
  withhold boolean not null default true,              -- keep unpaid contributions back from payouts
  float_rate numeric(8,6) not null default 0.12,       -- annual rate used to suggest a float fee on unpaid contributions
  grace_days int not null default 7,
  updated_at timestamptz not null default now()
);
insert into public.syndication_settings default values;

create table public.contribution_payments (
  id uuid primary key default gen_random_uuid(),
  syndicator_id uuid not null references public.syndicators(id) on delete restrict,
  pay_date date not null, amount numeric(14,2) not null check (amount <> 0), ref text, note text,
  created_at timestamptz not null default now()
);
create table public.payouts (
  id uuid primary key default gen_random_uuid(),
  syndicator_id uuid not null references public.syndicators(id) on delete restrict,
  week_ending date not null,
  earned numeric(14,2) not null,       -- this payout's share of net earnings (gross - fee - trailing)
  float_fee numeric(14,2) not null default 0,
  withheld numeric(14,2) not null default 0,
  net numeric(14,2) not null,          -- sent to the syndicator
  status text not null default 'draft' check (status in ('draft','paid')),
  paid_date date, ref text, lines jsonb,
  created_at timestamptz not null default now(),
  unique (syndicator_id, week_ending)
);
create table public.float_fees (
  id uuid primary key default gen_random_uuid(),
  syndicator_id uuid not null references public.syndicators(id) on delete restrict,
  amount numeric(14,2) not null check (amount > 0), as_of date not null, note text,
  status text not null default 'pending' check (status in ('pending','approved','waived')),
  requested_by text, decided_by text, decided_at timestamptz, decision_note text,
  payout_id uuid references public.payouts(id) on delete set null,
  created_at timestamptz not null default now()
);
create table public.broker_payments (
  id uuid primary key default gen_random_uuid(),
  broker_id uuid not null references public.brokers(id) on delete restrict,
  kind text not null check (kind in ('upfront','trailing','chargeback')),
  draw_id uuid references public.draws(id) on delete set null,
  amount numeric(14,2) not null check (amount > 0), pay_date date, ref text, note text,
  status text not null default 'done' check (status in ('done','pending','approved','rejected')),  -- chargebacks start pending
  requested_by text, decided_by text, decided_at timestamptz, decision_note text,
  created_at timestamptz not null default now()
);

do $$ declare t text; begin
  foreach t in array array['syndication_settings','contribution_payments','payouts','float_fees','broker_payments'] loop
    execute format('alter table public.%1$s enable row level security', t);
    execute format('create policy %1$s_staff_read on public.%1$s for select using (public.is_staff())', t);
    execute format('create policy %1$s_write on public.%1$s for all using (public.has_role(''owner'',''accounting'',''underwriting'')) with check (public.has_role(''owner'',''accounting'',''underwriting''))', t);
    execute format('create trigger %1$s_audit after insert or update or delete on public.%1$s for each row execute function public.audit_trigger()', t);
  end loop;
end $$;

-- Syndicators see their own records; approved float fees only. Brokers see their own payments, approved chargebacks only.
create policy synd_self on public.syndicators for select using (id = public.my_syndicator());
create policy broker_self on public.brokers for select using (id = public.my_broker());
create policy parts_synd on public.participations for select using (syndicator_id = public.my_syndicator());
create policy contrib_synd on public.contribution_payments for select using (syndicator_id = public.my_syndicator());
create policy payouts_synd on public.payouts for select using (syndicator_id = public.my_syndicator() and status = 'paid');
create policy float_synd on public.float_fees for select using (syndicator_id = public.my_syndicator() and status = 'approved');
create policy settings_synd on public.syndication_settings for select using (public.my_syndicator() is not null);
create policy bpay_broker on public.broker_payments for select using (broker_id = public.my_broker() and status in ('done','approved'));
-- The deals they're on: account, draws, payments and fees (never bank accounts or customer requests).
create policy accounts_partner on public.accounts for select using (id in (select public.my_deals()));
do $$ declare t text; begin
  foreach t in array array['draws','payments','fees'] loop
    execute format('create policy %1$s_partner on public.%1$s for select using (account_id in (select public.my_deals()))', t);
  end loop;
end $$;
