-- Several brokers per deal, each on the whole line (every draw, including future ones) or on one draw.
-- A broker's draw-specific row overrides its line row on that draw; different brokers add up.
-- Blank rates mean the broker's standard rates.
create table if not exists public.deal_brokers (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  broker_id uuid not null references public.brokers(id) on delete cascade,
  draw_id uuid references public.draws(id) on delete cascade,     -- null = whole line
  upfront_pct numeric(8,6) check (upfront_pct is null or upfront_pct between 0 and 1),
  trailing_pct numeric(8,6) check (trailing_pct is null or trailing_pct between 0 and 1),
  created_at timestamptz not null default now()
);
create unique index if not exists deal_brokers_one on public.deal_brokers(account_id, broker_id, coalesce(draw_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index if not exists deal_brokers_broker_idx on public.deal_brokers(broker_id);

alter table public.deal_brokers enable row level security;
drop policy if exists deal_brokers_read on public.deal_brokers;
create policy deal_brokers_read on public.deal_brokers for select using (public.is_staff());
drop policy if exists deal_brokers_write on public.deal_brokers;
create policy deal_brokers_write on public.deal_brokers for all
  using (public.has_role('owner','accounting','underwriting')) with check (public.has_role('owner','accounting','underwriting'));
drop trigger if exists deal_brokers_audit on public.deal_brokers;
create trigger deal_brokers_audit after insert or update or delete on public.deal_brokers for each row execute function public.audit_trigger();

-- Move the single broker each deal had.
insert into public.deal_brokers (account_id, broker_id, upfront_pct, trailing_pct)
select a.id, a.broker_id, a.broker_upfront_pct, a.broker_trailing_pct from public.accounts a
where a.broker_id is not null
  and not exists (select 1 from public.deal_brokers x where x.account_id = a.id and x.broker_id = a.broker_id and x.draw_id is null);

-- A broker's portal covers every deal it's on; syndicators and brokers see the commission rows on their deals.
create or replace function public.my_deals() returns setof uuid language sql stable security definer set search_path = public as $$
  select account_id from public.participations where syndicator_id = public.my_syndicator()
  union select account_id from public.deal_brokers where public.my_broker() is not null and broker_id = public.my_broker() $$;
drop policy if exists deal_brokers_partner on public.deal_brokers;
create policy deal_brokers_partner on public.deal_brokers for select using (account_id in (select public.my_deals()));
drop policy if exists brokers_partner on public.brokers;
create policy brokers_partner on public.brokers for select
  using (id in (select broker_id from public.deal_brokers where account_id in (select public.my_deals())));

comment on column public.accounts.broker_id is 'Replaced by deal_brokers (kept only as the pre-0019 record).';
