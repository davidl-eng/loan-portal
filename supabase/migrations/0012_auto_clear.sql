-- Bank United reports only returns, not clears. A debit that went out in a sent ACH file and has no return
-- after the return window (business days after its date) is marked cleared automatically. A return that
-- arrives later still matches it and reverses it (bank activity / morning reports match cleared payments too).
alter table public.ach_settings
  add column if not exists auto_clear boolean not null default true,
  add column if not exists return_days int not null default 2 check (return_days between 1 and 10);

create or replace function public.auto_clear_ach() returns int
language plpgsql security definer set search_path = public as $$
declare s record; n int; today date := (now() at time zone 'America/New_York')::date;
begin
  select auto_clear, return_days into s from public.ach_settings where id = 1;
  if s is null or not s.auto_clear then return 0; end if;
  with c as (
    update public.payments p set status = 'cleared', clear_date = p.pay_date,
      note = concat_ws(' · ', nullif(p.note, ''), format('Auto-cleared: no return within %s business days', s.return_days))
    where p.status = 'pending' and p.method = 'ACH'
      and p.batch_id in (select id from public.ach_batches where status = 'sent')
      and (select count(*) from generate_series(p.pay_date + 1, today, interval '1 day') d where extract(isodow from d) < 6) >= s.return_days
    returning 1)
  select count(*) into n from c;
  return n;
end $$;
revoke all on function public.auto_clear_ach() from public, anon, authenticated;

-- For the "Clear now" button: owner / accounting only.
create or replace function public.run_auto_clear() returns int
language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role('owner','accounting') then raise exception 'not allowed'; end if;
  return public.auto_clear_ach();
end $$;
revoke all on function public.run_auto_clear() from public, anon;
grant execute on function public.run_auto_clear() to authenticated;

-- Runs at 7:30 AM and 1:30 PM New York time on weekdays (12:30 and 18:30 UTC; an hour later in winter clock terms is fine).
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'auto-clear-ach';
select cron.schedule('auto-clear-ach', '30 12,18 * * 1-5', 'select public.auto_clear_ach()');
