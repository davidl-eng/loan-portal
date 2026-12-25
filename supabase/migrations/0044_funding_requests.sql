-- Funding requests: underwriting/owner sends a booked draw to accounting to fund, with how fast it goes out.
alter table public.draws add column if not exists fund_speed text check (fund_speed in ('run','now','wire'));
alter table public.draws add column if not exists fund_requested_at timestamptz;
alter table public.draws add column if not exists fund_requested_by text;
alter table public.draws add column if not exists fund_note text;
-- funding schedule (ET, comma separated) and extra people to email about fundings
alter table public.ach_settings add column if not exists funding_runs text default '10:00, 12:00, 14:00, 16:00';
alter table public.ach_settings add column if not exists funding_emails text;
-- funding fields are paperwork, editable after a month is closed like the funded flag
create or replace function public.draws_close_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare c date := public.books_closed_through(); od date; nd date;
  skip text[] := array['note','disbursed','disbursed_ref','batch_id','created_at','fund_speed','fund_requested_at','fund_requested_by','fund_note'];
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
