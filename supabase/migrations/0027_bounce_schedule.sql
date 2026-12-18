-- 8:30 bounce emails: the morning Return Item report is held here when it's loaded, then sent at the bounce time
-- (or at once, if it's loaded after that time), full report to the bounce list and each underwriter their own deals.
alter table public.ach_settings add column if not exists bounce_run text not null default '08:30';
alter table public.ach_settings add column if not exists bounce_routes text;   -- lines "Epic: a@x.com, b@y.com" by funder/brand
create table if not exists public.bounce_queue (
  report_key text primary key,
  report_date date,
  rows jsonb not null default '[]',
  loaded_by uuid default auth.uid(),
  loaded_at timestamptz not null default now(),
  sent_at timestamptz,
  result text
);
alter table public.bounce_queue enable row level security;
drop policy if exists bounce_queue_rw on public.bounce_queue;
create policy bounce_queue_rw on public.bounce_queue for all using (public.has_role('owner','accounting')) with check (public.has_role('owner','accounting'));
