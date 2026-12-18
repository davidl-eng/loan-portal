-- More than one bank account per deal (one primary), debit instructions that switch the account being debited,
-- several steps entered together as one instruction set, and each debit remembering which account it was drawn from.
alter table public.bank_accounts add column if not exists is_primary boolean not null default true;
alter table public.bank_accounts add column if not exists nickname text;
-- before: one active row per deal. Keep the newest active one primary if there were ever more.
update public.bank_accounts b set is_primary = false where active and exists (
  select 1 from public.bank_accounts o where o.account_id = b.account_id and o.active and o.created_at > b.created_at);
create unique index if not exists bank_one_primary on public.bank_accounts (account_id) where active and is_primary;
grant select (is_primary, nickname) on public.bank_accounts to authenticated;

alter table public.payments add column if not exists bank_account_id uuid references public.bank_accounts(id) on delete set null;

alter table public.debit_instructions add column if not exists bank_account_id uuid references public.bank_accounts(id);
alter table public.debit_instructions add column if not exists set_id uuid;           -- steps entered together share one
alter table public.debit_instructions drop constraint if exists debit_instructions_kind_check;
alter table public.debit_instructions add constraint debit_instructions_kind_check check (kind in ('skip','amount','extra','account','cancel'));
alter table public.debit_instructions add constraint debit_instructions_account_bank check (kind <> 'account' or bank_account_id is not null);
create index if not exists debit_instructions_set on public.debit_instructions (set_id);

create or replace function public.debit_instruction_stamp() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.requested_by := coalesce(auth.uid(), new.requested_by);
  new.requested_email := (select email from public.profiles where id = new.requested_by);
  new.created_at := now();
  if new.kind = 'cancel' and not exists (select 1 from public.debit_instructions c where c.id = new.cancels and c.account_id = new.account_id and c.kind <> 'cancel') then
    raise exception 'That instruction is not on this deal';
  end if;
  if new.bank_account_id is not null and not exists (select 1 from public.bank_accounts b where b.id = new.bank_account_id and b.account_id = new.account_id and b.active) then
    raise exception 'That bank account is not on this deal';
  end if;
  return new;
end $$;

-- staff (underwriting included) see every active account's bank, last 4 and nickname, to pick one in an instruction;
-- customers see only their primary
drop view if exists public.account_bank_display;
create view public.account_bank_display with (security_invoker = false) as
  select id, account_id, bank_name, last4, nickname, is_primary from public.bank_accounts
  where active and (public.is_staff() or (account_id = public.my_account() and is_primary));
grant select on public.account_bank_display to authenticated;

drop function if exists public.bank_numbers(uuid[], text);
create function public.bank_numbers(ids uuid[], purpose text)
returns table (id uuid, account_id uuid, routing text, account_number text, acct_type text, holder text, is_primary boolean)
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('owner','accounting') then raise exception 'not allowed'; end if;
  insert into public.audit_log(actor, actor_email, table_name, op, account_id, new_row)
  select auth.uid(), (select email from public.profiles where id = auth.uid()), 'bank_accounts', 'VIEW', x, jsonb_build_object('purpose', left(purpose, 80))
  from unnest(ids) x;
  return query select b.id, b.account_id, b.routing, b.account_number, b.acct_type, b.holder, b.is_primary
    from public.bank_accounts b where b.active and b.account_id = any(ids);
end $$;
revoke all on function public.bank_numbers(uuid[], text) from public, anon;
grant execute on function public.bank_numbers(uuid[], text) to authenticated;

drop function if exists public.schedule_changes(uuid[]);
create function public.schedule_changes(accs uuid[]) returns table (id uuid, account_id uuid, kind text, start_date date, end_date date, amount numeric, cancels uuid, bank_account_id uuid)
language sql stable security definer set search_path = public as $$
  select i.id, i.account_id, i.kind, i.start_date, i.end_date, i.amount, i.cancels, i.bank_account_id from public.debit_instructions i
   where i.account_id = any(accs) and (public.is_staff() or i.account_id = public.my_account() or i.account_id in (select public.my_deals()))
   order by i.created_at;
$$;
grant execute on function public.schedule_changes(uuid[]) to authenticated;
