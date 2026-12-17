-- Safer corrections and month close.
-- 1. A cleared payment is never rewritten: a correction marks it 'reversed' (kept in history) and records a
--    corrected payment, both posted on the day the correction is made.
-- 2. Books can be closed through a date. Nothing dated on or before it can be added, changed or deleted, except
--    bank outcomes on items still in process at close (clear, bounce) and reversals posted after the close.
--    Only an owner can reopen (move the date back).

alter table public.payments drop constraint if exists payments_status_check;
alter table public.payments add constraint payments_status_check check (status in ('pending','cleared','returned','reversed'));
alter table public.payments
  add column if not exists reversed_on date,
  add column if not exists reversed_reason text,
  add column if not exists corrects uuid references public.payments(id) on delete set null,
  add column if not exists posted_on date;   -- accounting date when it differs from pay_date (corrections)

create table if not exists public.book_closes (
  id bigserial primary key,
  closed_through date,                       -- null = nothing closed
  note text,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.book_closes enable row level security;
drop policy if exists book_closes_read on public.book_closes;
create policy book_closes_read on public.book_closes for select using (public.is_staff());
drop policy if exists book_closes_write on public.book_closes;
create policy book_closes_write on public.book_closes for insert with check (public.has_role('owner','accounting'));

create or replace function public.books_closed_through() returns date
language sql stable security definer set search_path = public as $$
  select closed_through from public.book_closes order by id desc limit 1
$$;

-- Reopening (moving the date back, or clearing it) needs an owner.
create or replace function public.book_close_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare cur date := public.books_closed_through();
begin
  if cur is not null and (new.closed_through is null or new.closed_through < cur) and not public.has_role('owner') then
    raise exception 'Only an owner can reopen a closed month.';
  end if;
  return new;
end $$;
drop trigger if exists book_close_guard on public.book_closes;
create trigger book_close_guard before insert on public.book_closes for each row execute function public.book_close_guard();

create or replace function public.closed_msg(d date, c date) returns text language sql immutable as $$
  select 'The books are closed through ' || to_char(c, 'Mon DD, YYYY') || ', so a record dated ' || to_char(d, 'Mon DD, YYYY')
    || ' can''t be changed. Post a correction in the open month, or ask an owner to reopen the month.'
$$;

create or replace function public.payments_close_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  c date := public.books_closed_through();
  od date; nd date;
  fin text[] := array['account_id','pay_date','amount','kind','method','target','effect','posted_on'];
begin
  if c is null then return coalesce(new, old); end if;
  if tg_op = 'INSERT' then
    nd := coalesce(new.posted_on, new.pay_date);
    if nd <= c then raise exception '%', public.closed_msg(nd, c); end if;
    return new;
  end if;
  od := coalesce(old.posted_on, old.pay_date);
  if tg_op = 'DELETE' then
    if od <= c then raise exception '%', public.closed_msg(od, c); end if;
    return old;
  end if;
  nd := coalesce(new.posted_on, new.pay_date);
  if od > c and nd > c then return new; end if;
  -- closed period: the money fields must not change
  if (select jsonb_object_agg(k, to_jsonb(new) -> k) from unnest(fin) k) is distinct from
     (select jsonb_object_agg(k, to_jsonb(old) -> k) from unnest(fin) k) then
    raise exception '%', public.closed_msg(least(od, nd), c);
  end if;
  if new.status is distinct from old.status then
    if (old.status = 'pending' and new.status in ('cleared','returned'))      -- bank outcome on an item in process at close
       or (old.status = 'cleared' and new.status = 'returned')               -- late bounce (reversed in the journal on its return date)
       or (new.status = 'reversed' and new.reversed_on > c) then
      return new;
    end if;
    raise exception '%', public.closed_msg(od, c);
  end if;
  if new.reversed_on is distinct from old.reversed_on and coalesce(new.reversed_on, c) <= c then
    raise exception '%', public.closed_msg(od, c);
  end if;
  return new;   -- notes, references, batch links
end $$;
drop trigger if exists payments_close_guard on public.payments;
create trigger payments_close_guard before insert or update or delete on public.payments
  for each row execute function public.payments_close_guard();

create or replace function public.draws_close_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare c date := public.books_closed_through(); od date; nd date;
  skip text[] := array['note','disbursed','disbursed_ref','batch_id','created_at'];
begin
  if c is null then return coalesce(new, old); end if;
  od := case when tg_op <> 'INSERT' then old.draw_date end;
  nd := case when tg_op <> 'DELETE' then new.draw_date end;
  if tg_op = 'UPDATE' and od > c and nd > c then return new; end if;
  if tg_op = 'UPDATE' and (to_jsonb(new) - skip) = (to_jsonb(old) - skip) then return new; end if;
  if coalesce(od, nd) <= c or coalesce(nd, od) <= c then
    raise exception '%', public.closed_msg(least(coalesce(od, nd), coalesce(nd, od)), c);
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists draws_close_guard on public.draws;
create trigger draws_close_guard before insert or update or delete on public.draws
  for each row execute function public.draws_close_guard();

create or replace function public.fees_close_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare c date := public.books_closed_through(); od date; nd date;
begin
  if c is null then return coalesce(new, old); end if;
  od := case when tg_op <> 'INSERT' then old.fee_date end;
  nd := case when tg_op <> 'DELETE' then new.fee_date end;
  if coalesce(od, nd) <= c or coalesce(nd, od) <= c then
    raise exception '%', public.closed_msg(least(coalesce(od, nd), coalesce(nd, od)), c);
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists fees_close_guard on public.fees;
create trigger fees_close_guard before insert or update or delete on public.fees
  for each row execute function public.fees_close_guard();

-- book_closes keeps its own history (who, when, note); it isn't in audit_log, whose row ids are uuids.
drop trigger if exists audit_book_closes on public.book_closes;
