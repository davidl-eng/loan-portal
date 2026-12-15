-- Accounting: ACH settings, ACH batches, bank activity imports, protected bank numbers, voided checks.

-- One row of ACH settings (from the bank's ACH agreement). Owner and accounting only.
create table public.ach_settings (
  id int primary key default 1 check (id = 1),
  odfi_name text, odfi_routing text check (odfi_routing is null or odfi_routing ~ '^[0-9]{9}$'),
  imm_origin text, origin_name text, company_id text,
  sec text not null default 'CCD' check (sec in ('CCD','PPD','WEB')),
  debit_desc text not null default 'LOC PMT', credit_desc text not null default 'LOC DRAW',
  cutoff text not null default '14:30',
  updated_at timestamptz not null default now()
);
insert into public.ach_settings (id) values (1) on conflict do nothing;

create table public.ach_batches (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) default auth.uid(),
  effective date not null,
  debit_count int not null default 0, debit_total numeric(14,2) not null default 0,
  credit_count int not null default 0, credit_total numeric(14,2) not null default 0,
  status text not null default 'created' check (status in ('created','sent','void')),
  sent_at timestamptz, note text
);
alter table public.payments add column if not exists batch_id uuid references public.ach_batches(id) on delete set null;
alter table public.draws add column if not exists batch_id uuid references public.ach_batches(id) on delete set null;

-- Every row from a bank file that was posted, and the file it came from.
create table public.bank_imports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users(id) default auth.uid(),
  file_name text, rows_total int not null default 0, rows_posted int not null default 0
);
create table public.bank_activity (
  id uuid primary key default gen_random_uuid(),
  import_id uuid references public.bank_imports(id) on delete set null,
  account_id uuid not null references public.accounts(id) on delete restrict,
  deal_id text, act_date date not null, amount numeric(14,2) not null,
  code text not null, trace text, note text,
  result text not null check (result in ('cleared','new','returned')),
  payment_id uuid references public.payments(id) on delete set null,
  applied text,
  created_at timestamptz not null default now()
);
create index on public.bank_activity(account_id, act_date);
create index on public.bank_activity(act_date);

alter table public.ach_settings enable row level security;
alter table public.ach_batches enable row level security;
alter table public.bank_imports enable row level security;
alter table public.bank_activity enable row level security;
do $$ declare t text; begin
  foreach t in array array['ach_settings','ach_batches','bank_imports','bank_activity'] loop
    execute format('create policy %1$s_read on public.%1$s for select using (public.is_staff())', t);
    execute format('create policy %1$s_write on public.%1$s for all using (public.has_role(''owner'',''accounting'')) with check (public.has_role(''owner'',''accounting''))', t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$s for each row execute function public.audit_trigger()', t);
  end loop;
end $$;

-- Full bank account numbers: nobody can select the column directly. Owner and accounting read it
-- through bank_numbers(), and every read is written to the audit log.
revoke select on public.bank_accounts from authenticated, anon;
grant select (id, account_id, holder, bank_name, routing, last4, acct_type, verified, voided_check_path, active, created_at)
  on public.bank_accounts to authenticated;

create or replace function public.bank_numbers(ids uuid[], purpose text)
returns table (account_id uuid, routing text, account_number text, acct_type text, holder text)
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('owner','accounting') then raise exception 'not allowed'; end if;
  insert into public.audit_log(actor, actor_email, table_name, op, account_id, new_row)
  select auth.uid(), (select email from public.profiles where id = auth.uid()), 'bank_accounts', 'VIEW', x, jsonb_build_object('purpose', left(purpose, 80))
  from unnest(ids) x;
  return query select b.account_id, b.routing, b.account_number, b.acct_type, b.holder
    from public.bank_accounts b where b.active and b.account_id = any(ids);
end $$;
revoke all on function public.bank_numbers(uuid[], text) from public, anon;
grant execute on function public.bank_numbers(uuid[], text) to authenticated;

-- Voided checks: private storage, owner and accounting only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('voided-checks', 'voided-checks', false, 10485760, array['image/png','image/jpeg','image/webp','image/gif','application/pdf'])
on conflict (id) do nothing;
create policy voided_checks_rw on storage.objects for all
  using (bucket_id = 'voided-checks' and public.has_role('owner','accounting'))
  with check (bucket_id = 'voided-checks' and public.has_role('owner','accounting'));
