-- Owners' SSNs, kept apart from the deal so they never come back with ordinary reads. No one reads the table
-- directly: staff who make contracts (owner, accounting, underwriting) save and read them through the functions
-- below, and every save and read is written to the audit log (without the number). Other staff see the last 4 only.
create table if not exists public.owner_ssns (
  account_id uuid not null references public.accounts(id) on delete cascade,
  slot smallint not null check (slot between 1 and 4),        -- owner 1, owner 2, ... as on the deal
  ssn text not null check (ssn ~ '^\d{3}-\d{2}-\d{4}$'),
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (account_id, slot)
);
alter table public.owner_ssns enable row level security;
revoke all on public.owner_ssns from anon, authenticated;

create or replace function public.set_owner_ssn(acc uuid, owner_slot int, value text)
returns void language plpgsql security definer set search_path = public as $$
declare d text := regexp_replace(coalesce(value, ''), '\D', '', 'g'); who text := (select email from public.profiles where id = auth.uid());
begin
  if not public.has_role('owner', 'accounting', 'underwriting') then raise exception 'not allowed'; end if;
  if d = '' then
    delete from public.owner_ssns where account_id = acc and slot = owner_slot;
  else
    if length(d) <> 9 then raise exception 'An SSN has 9 digits'; end if;
    insert into public.owner_ssns(account_id, slot, ssn, updated_by) values (acc, owner_slot, substr(d, 1, 3) || '-' || substr(d, 4, 2) || '-' || substr(d, 6, 4), who)
      on conflict (account_id, slot) do update set ssn = excluded.ssn, updated_by = excluded.updated_by, updated_at = now();
  end if;
  insert into public.audit_log(actor, actor_email, table_name, op, account_id, new_row)
    values (auth.uid(), who, 'owner_ssns', case when d = '' then 'DELETE' else 'SET' end, acc, jsonb_build_object('owner', owner_slot, 'last4', right(d, 4)));
end $$;

create or replace function public.owner_ssns_for(acc uuid, purpose text)
returns table (slot smallint, ssn text) language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('owner', 'accounting', 'underwriting') then raise exception 'not allowed'; end if;
  insert into public.audit_log(actor, actor_email, table_name, op, account_id, new_row)
    values (auth.uid(), (select email from public.profiles where id = auth.uid()), 'owner_ssns', 'VIEW', acc, jsonb_build_object('purpose', left(purpose, 80)));
  return query select s.slot, s.ssn from public.owner_ssns s where s.account_id = acc order by s.slot;
end $$;

create or replace function public.owner_ssn_last4(acc uuid)
returns table (slot smallint, last4 text) language sql stable security definer set search_path = public as $$
  select s.slot, right(s.ssn, 4) from public.owner_ssns s where s.account_id = acc and public.is_staff() order by s.slot;
$$;

revoke all on function public.set_owner_ssn(uuid, int, text) from public, anon;
revoke all on function public.owner_ssns_for(uuid, text) from public, anon;
revoke all on function public.owner_ssn_last4(uuid) from public, anon;
grant execute on function public.set_owner_ssn(uuid, int, text) to authenticated;
grant execute on function public.owner_ssns_for(uuid, text) to authenticated;
grant execute on function public.owner_ssn_last4(uuid) to authenticated;
