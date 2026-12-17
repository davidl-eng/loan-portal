-- Debit instructions from underwriting / servicing: skip payments, change the payment amount, or a one-time extra debit,
-- optionally in answer to a bounce. Append-only: no one can edit or delete one (a cancellation is a new row naming it),
-- so the log always shows who asked for what and when. They change the payment schedule and the daily debit list.
create table public.debit_instructions (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  payment_id uuid references public.payments(id) on delete set null,   -- the bounce this answers, if any
  kind text not null check (kind in ('skip','amount','extra','cancel')),
  start_date date,
  end_date date,                    -- skip / amount: last date covered (amount: null = until further notice)
  amount numeric(14,2) check (amount is null or amount > 0),
  cancels uuid references public.debit_instructions(id),
  note text not null check (length(trim(note)) > 0),
  requested_by uuid not null default auth.uid(),
  requested_email text,
  created_at timestamptz not null default now(),
  check (kind = 'cancel' and cancels is not null or kind <> 'cancel' and start_date is not null),
  check (kind not in ('amount','extra') or amount is not null),
  check (end_date is null or start_date is null or end_date >= start_date)
);
create index debit_instructions_account on public.debit_instructions (account_id, created_at);
alter table public.debit_instructions enable row level security;
create policy dinst_read on public.debit_instructions for select using (public.is_staff());
create policy dinst_insert on public.debit_instructions for insert with check (public.has_role('owner','accounting','underwriting','servicing') and requested_by = auth.uid());

-- who asked, stamped from their login (they can't type someone else's name)
create or replace function public.debit_instruction_stamp() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.requested_by := coalesce(auth.uid(), new.requested_by);
  new.requested_email := (select email from public.profiles where id = new.requested_by);
  new.created_at := now();
  if new.kind = 'cancel' and not exists (select 1 from public.debit_instructions c where c.id = new.cancels and c.account_id = new.account_id and c.kind <> 'cancel') then
    raise exception 'That instruction is not on this deal';
  end if;
  return new;
end $$;
create trigger debit_instruction_stamp before insert on public.debit_instructions for each row execute function public.debit_instruction_stamp();

-- nothing can change or remove one, except deleting the whole deal
create or replace function public.debit_instruction_lock() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then return old; end if;   -- the deal itself is being deleted
  raise exception 'Debit instructions are permanent: add a cancellation instead of changing or deleting one';
end $$;
create trigger debit_instruction_lock before update or delete on public.debit_instructions for each row execute function public.debit_instruction_lock();

-- What the schedule needs (no notes or names), for anyone who can see the deal: staff, its customer, its syndicators and brokers.
create or replace function public.schedule_changes(accs uuid[]) returns table (id uuid, account_id uuid, kind text, start_date date, end_date date, amount numeric, cancels uuid)
language sql stable security definer set search_path = public as $$
  select i.id, i.account_id, i.kind, i.start_date, i.end_date, i.amount, i.cancels from public.debit_instructions i
   where i.account_id = any(accs) and (public.is_staff() or i.account_id = public.my_account() or i.account_id in (select public.my_deals()))
   order by i.created_at;
$$;
grant execute on function public.schedule_changes(uuid[]) to authenticated;
