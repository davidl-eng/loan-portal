-- Bank file layout settings and one row per originator (funder) batch, matching the bank's master ACH file.
alter table public.ach_settings add column if not exists file_ref text not null default '00000000';
alter table public.ach_settings add column if not exists addenda boolean not null default true;
alter table public.ach_settings add column if not exists next_trace int not null default 1 check (next_trace between 1 and 9999999);

create table if not exists public.ach_originators (
  code text primary key check (code ~ '^[A-Za-z0-9 ]{1,10}$'),   -- the batch description, e.g. OrngPmt
  company_name text not null, company_id text not null, sec text not null default 'CCD',
  active boolean not null default true, updated_at timestamptz not null default now()
);
-- Files built from the daily debit spreadsheet: totals only, never account numbers.
create table if not exists public.ach_files (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(), created_by uuid references auth.users(id) default auth.uid(),
  source text, effective date not null, entries int not null, debit_total numeric(14,2) not null, credit_total numeric(14,2) not null default 0,
  first_trace int, last_trace int, batches jsonb not null default '[]'
);
alter table public.ach_originators enable row level security;
alter table public.ach_files enable row level security;
do $$ declare t text; begin
  foreach t in array array['ach_originators','ach_files'] loop
    execute format('create policy %1$s_read on public.%1$s for select using (public.has_role(''owner'',''accounting''))', t);
    execute format('create policy %1$s_write on public.%1$s for all using (public.has_role(''owner'',''accounting'')) with check (public.has_role(''owner'',''accounting''))', t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$s for each row execute function public.audit_trigger()', t);
  end loop;
end $$;
-- audit_trigger keys rows by uuid "id"; originators use a text key, so give the audit a null row id for them
create or replace function public.audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end; n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  rid uuid;
begin
  if tg_table_name = 'bank_accounts' then o := o - 'account_number'; n := n - 'account_number'; end if;
  begin rid := coalesce((n->>'id')::uuid, (o->>'id')::uuid); exception when others then rid := null; end;
  insert into public.audit_log(actor, actor_email, table_name, op, row_id, account_id, old_row, new_row)
  values (auth.uid(), (select email from public.profiles where id = auth.uid()), tg_table_name, tg_op, rid,
          case when tg_table_name = 'accounts' then rid
               else (case when coalesce(n,o) ? 'account_id' then coalesce((n->>'account_id')::uuid,(o->>'account_id')::uuid) end) end,
          o, n);
  return coalesce(new, old);
end $$;
