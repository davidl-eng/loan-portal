-- Syndicator and broker banking, documents, capital and return profiles, and partner ACH payouts.

-- Our own bank accounts that capital sits in (names and last 4 only).
create table public.funding_accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null, bank_name text, last4 text check (last4 ~ '^[0-9]{4}$'), purpose text,
  gl_code text,                                         -- cash account number in your books
  active boolean not null default true, created_at timestamptz not null default now()
);

-- Syndicator / broker bank accounts. Full numbers only through partner_bank_numbers(), which logs every read.
create table public.partner_bank_accounts (
  id uuid primary key default gen_random_uuid(),
  syndicator_id uuid references public.syndicators(id) on delete cascade,
  broker_id uuid references public.brokers(id) on delete cascade,
  holder text, bank_name text,
  routing text check (routing ~ '^[0-9]{9}$'),
  account_number text,
  last4 text generated always as (right(account_number, 4)) stored,
  acct_type text not null default 'checking' check (acct_type in ('checking','savings')),
  verified text, active boolean not null default true, created_at timestamptz not null default now(),
  check ((syndicator_id is null) <> (broker_id is null))
);
create unique index partner_bank_one_active on public.partner_bank_accounts (coalesce(syndicator_id, broker_id)) where active;

create table public.partner_docs (
  id uuid primary key default gen_random_uuid(),
  syndicator_id uuid references public.syndicators(id) on delete cascade,
  broker_id uuid references public.brokers(id) on delete cascade,
  kind text not null check (kind in ('voided_check','agreement','w9','id','other')),
  file_path text not null, file_name text, uploaded_by text, created_at timestamptz not null default now(),
  check ((syndicator_id is null) <> (broker_id is null))
);

-- Capital and return profile
alter table public.syndicators
  add column return_type text not null default 'deal_share' check (return_type in ('deal_share','fixed_rate')),
  add column return_rate numeric(8,6),                  -- annual, for fixed-rate investors
  add column pay_freq text not null default 'weekly' check (pay_freq in ('weekly','monthly','quarterly')),
  add column mgmt_fee_pct numeric(8,6) not null default 0,   -- annual % of capital, charged each pay period
  add column capital_commitment numeric(14,2),
  add column capital_date date,
  add column funding_account_id uuid references public.funding_accounts(id) on delete set null,
  add column payout_method text not null default 'ach' check (payout_method in ('ach','wire','check')),
  add column profile_notes text;
alter table public.brokers add column payout_method text not null default 'ach' check (payout_method in ('ach','wire','check'));

alter table public.contribution_payments
  add column kind text not null default 'capital' check (kind in ('capital','return_of_capital')),
  add column funding_account_id uuid references public.funding_accounts(id) on delete set null;

-- Period amounts on each payout (for the general ledger), and the ACH file it went out in.
alter table public.payouts
  add column basis text not null default 'deal_share',
  add column gross numeric(14,2) not null default 0, add column prin_share numeric(14,2) not null default 0, add column fin_share numeric(14,2) not null default 0,
  add column fee numeric(14,2) not null default 0, add column trailing_comm numeric(14,2) not null default 0, add column mgmt_fee numeric(14,2) not null default 0,
  add column interest numeric(14,2) not null default 0, add column carry numeric(14,2) not null default 0,
  add column ach_file_id uuid references public.ach_files(id) on delete set null, add column trace text;
alter table public.broker_payments add column ach_file_id uuid references public.ach_files(id) on delete set null, add column trace text;

-- Access: banking and documents owner/accounting (underwriting may read documents); funding accounts staff-read.
alter table public.funding_accounts enable row level security;
alter table public.partner_bank_accounts enable row level security;
alter table public.partner_docs enable row level security;
create policy funding_read on public.funding_accounts for select using (public.is_staff());
create policy funding_write on public.funding_accounts for all using (public.has_role('owner','accounting')) with check (public.has_role('owner','accounting'));
create policy pbank_read on public.partner_bank_accounts for select using (public.has_role('owner','accounting'));
create policy pbank_write on public.partner_bank_accounts for all using (public.has_role('owner','accounting')) with check (public.has_role('owner','accounting'));
create policy pdocs_read on public.partner_docs for select using (public.has_role('owner','accounting','underwriting'));
create policy pdocs_write on public.partner_docs for all using (public.has_role('owner','accounting','underwriting')) with check (public.has_role('owner','accounting','underwriting'));
revoke select on public.partner_bank_accounts from authenticated, anon;
grant select (id, syndicator_id, broker_id, holder, bank_name, routing, last4, acct_type, verified, active, created_at) on public.partner_bank_accounts to authenticated;
do $$ declare t text; begin
  foreach t in array array['funding_accounts','partner_bank_accounts','partner_docs'] loop
    execute format('create trigger %1$s_audit after insert or update or delete on public.%1$s for each row execute function public.audit_trigger()', t);
  end loop;
end $$;

create or replace function public.partner_bank_numbers(ids uuid[], purpose text)
returns table (id uuid, syndicator_id uuid, broker_id uuid, routing text, account_number text, acct_type text, holder text)
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('owner','accounting') then raise exception 'not allowed'; end if;
  insert into public.audit_log (actor, actor_email, table_name, op, row_id, new_row)
    select auth.uid(), (select email from public.profiles where id = auth.uid()), 'partner_bank_accounts', 'VIEW', b.id, jsonb_build_object('purpose', left(purpose, 80))
    from public.partner_bank_accounts b where b.id = any(ids);
  return query select b.id, b.syndicator_id, b.broker_id, b.routing, b.account_number, b.acct_type, b.holder from public.partner_bank_accounts b where b.id = any(ids);
end $$;
revoke all on function public.partner_bank_numbers(uuid[], text) from public, anon;
grant execute on function public.partner_bank_numbers(uuid[], text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('partner-docs', 'partner-docs', false, 15728640, array['image/png','image/jpeg','image/webp','image/gif','application/pdf'])
on conflict (id) do nothing;
create policy partner_docs_read on storage.objects for select using (bucket_id = 'partner-docs' and public.has_role('owner','accounting','underwriting'));
create policy partner_docs_write on storage.objects for insert with check (bucket_id = 'partner-docs' and public.has_role('owner','accounting','underwriting'));
create policy partner_docs_delete on storage.objects for delete using (bucket_id = 'partner-docs' and public.has_role('owner','accounting'));
