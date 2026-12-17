-- Scheduled emails: a same-day ACH reminder before the bank's 11:30 same-day cut-off, and the daily cash
-- report before the regular cut-off. The database clock calls the portal every 10 minutes on weekdays; the
-- portal works out the New York time and sends each email once per business day.
create extension if not exists pg_net;

alter table public.ach_settings
  add column if not exists jobs_on boolean not null default true,
  add column if not exists sameday_run text not null default '10:30',
  add column if not exists sameday_cutoff text not null default '11:30',
  add column if not exists daily_run text not null default '14:00';

-- One-time tickets: the portal only runs the jobs for a ticket the database itself just made.
create table if not exists public.job_kicks (nonce uuid primary key default gen_random_uuid(), created_at timestamptz not null default now());
alter table public.job_kicks enable row level security;

create table if not exists public.job_runs (job text not null, run_date date not null, ran_at timestamptz not null default now(), result text,
  primary key (job, run_date));
alter table public.job_runs enable row level security;
drop policy if exists job_runs_read on public.job_runs;
create policy job_runs_read on public.job_runs for select using (public.has_role('owner', 'accounting'));

create or replace function public.kick_jobs() returns void language plpgsql security definer set search_path = public as $$
declare n uuid;
begin
  if not coalesce((select jobs_on from public.ach_settings where id = 1), false) then return; end if;
  delete from public.job_kicks where created_at < now() - interval '1 hour';
  insert into public.job_kicks default values returning nonce into n;
  perform net.http_post(url := 'https://portal.trueline.capital/api/jobs/daily', body := jsonb_build_object('nonce', n),
    headers := '{"Content-Type":"application/json"}'::jsonb, timeout_milliseconds := 60000);
end $$;
revoke all on function public.kick_jobs() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'portal-daily-jobs';
select cron.schedule('portal-daily-jobs', '*/10 12-21 * * 1-5', 'select public.kick_jobs()');
