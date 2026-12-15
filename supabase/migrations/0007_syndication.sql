-- Syndicators and brokers, and who is on each deal.
create table public.syndicators (
  id uuid primary key default gen_random_uuid(),
  name text not null, contact text, email text, phone text,
  fee_pct numeric(8,6) not null default 0.02,          -- servicing fee kept from what they collect
  shares_comm boolean not null default true,            -- funds their share of the broker's upfront commission
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table public.brokers (
  id uuid primary key default gen_random_uuid(),
  name text not null, contact text, email text, phone text,
  upfront_pct numeric(8,6) not null default 0,         -- of each draw amount, paid at funding
  trailing_pct numeric(8,6) not null default 0,        -- of cleared collections
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.accounts add constraint accounts_broker_fk foreign key (broker_id) references public.brokers(id) on delete set null;
alter table public.accounts add column broker_upfront_pct numeric(8,6), add column broker_trailing_pct numeric(8,6);  -- this deal's rates, if not the broker's standard

-- A share of the whole line (draw_id null: every draw, including future ones) or of one draw.
create table public.participations (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  draw_id uuid references public.draws(id) on delete cascade,
  syndicator_id uuid not null references public.syndicators(id) on delete restrict,
  share_pct numeric(8,6) not null check (share_pct > 0 and share_pct <= 1),
  created_at timestamptz not null default now()
);
create index participations_account_idx on public.participations(account_id);

alter table public.syndicators enable row level security;
alter table public.brokers enable row level security;
alter table public.participations enable row level security;
do $$ declare t text; begin
  foreach t in array array['syndicators','brokers','participations'] loop
    execute format('create policy %1$s_read on public.%1$s for select using (public.is_staff())', t);
    execute format('create policy %1$s_write on public.%1$s for all using (public.has_role(''owner'',''accounting'',''underwriting'')) with check (public.has_role(''owner'',''accounting'',''underwriting''))', t);
    execute format('create trigger %1$s_audit after insert or update or delete on public.%1$s for each row execute function public.audit_trigger()', t);
  end loop;
end $$;
