-- Customers can tell us about a payment: they'll wire it, send it by ACH, or want us to debit them.
alter table public.requests drop constraint if exists requests_kind_check;
alter table public.requests add constraint requests_kind_check check (kind in ('draw','paydown','reconciliation','payment'));
alter table public.requests add column if not exists method text check (method in ('wire','ach_push','ach_debit'));
alter table public.requests add column if not exists pay_date date;
alter table public.requests add column if not exists purpose text check (purpose in ('scheduled','pastdue','paydown','payoff'));
alter table public.requests add column if not exists payment_id uuid references public.payments(id) on delete set null;

-- Wire / ACH instructions customers see, and who gets emailed about requests. Customers may read the instructions only.
create table public.portal_settings (
  id int primary key default 1 check (id = 1),
  pay_instructions text,
  updated_at timestamptz not null default now()
);
insert into public.portal_settings default values;
alter table public.portal_settings enable row level security;
create policy portal_settings_read on public.portal_settings for select using (auth.uid() is not null);
create policy portal_settings_write on public.portal_settings for update using (public.has_role('owner','accounting')) with check (public.has_role('owner','accounting'));
create trigger portal_settings_audit after insert or update or delete on public.portal_settings for each row execute function public.audit_trigger();
-- Extra addresses to email about customer requests (staff only: kept with the ACH settings, not the customer-readable table).
alter table public.ach_settings add column if not exists notify_emails text;
