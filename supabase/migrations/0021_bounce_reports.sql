-- Automatic bounce report: emailed when the bank's ACH Return Item report is loaded on Morning bank reports.
alter table public.accounts add column if not exists underwriter_email text;   -- gets bounces on this deal
alter table public.ach_settings add column if not exists bounce_emails text;   -- full report; blank = underwriting + accounting logins
create table public.bounce_reports (
  id bigserial primary key,
  report_key text not null unique,          -- report date + items + total, so the same report is sent once
  report_date date,
  items int not null default 0,
  total numeric(14,2) not null default 0,
  sent_to text[] not null default '{}',
  manual boolean not null default false,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.bounce_reports enable row level security;
create policy bounce_reports_read on public.bounce_reports for select using (public.has_role('owner','accounting'));
create policy bounce_reports_write on public.bounce_reports for insert with check (public.has_role('owner','accounting'));
