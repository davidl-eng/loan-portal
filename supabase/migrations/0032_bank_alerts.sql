-- Bank alerts: the monitoring options (one row) and the review log (who looked at which alert, append-only).
create table public.monitor_rules (
  id int primary key default 1 check (id = 1),
  rules jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(), updated_by text
);
insert into public.monitor_rules default values;
alter table public.monitor_rules enable row level security;
create policy monitor_rules_read on public.monitor_rules for select using (public.has_role('owner','accounting','underwriting','servicing'));
create policy monitor_rules_write on public.monitor_rules for update using (public.has_role('owner','accounting','underwriting')) with check (public.has_role('owner','accounting','underwriting'));
create trigger monitor_rules_audit after insert or update or delete on public.monitor_rules for each row execute function public.audit_trigger();

create table public.bank_alert_reviews (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  alert_key text not null,
  action text not null check (action in ('reviewed', 'reopened')),
  note text,
  created_by uuid not null default auth.uid() references auth.users(id),
  created_by_email text,
  created_at timestamptz not null default now()
);
create index on public.bank_alert_reviews (account_id, alert_key, created_at desc);
alter table public.bank_alert_reviews enable row level security;
create policy bank_alert_reviews_read on public.bank_alert_reviews for select using (public.has_role('owner','accounting','underwriting','servicing'));
create policy bank_alert_reviews_add on public.bank_alert_reviews for insert with check (public.has_role('owner','accounting','underwriting','servicing') and created_by = auth.uid());
create trigger bank_alert_reviews_audit after insert or update or delete on public.bank_alert_reviews for each row execute function public.audit_trigger();

-- Staff limited to a product or brand only see reviews for their deals (same rule as payments, draws, …).
create policy scope_rs on public.bank_alert_reviews as restrictive for all using (public.staff_sees(account_id)) with check (public.staff_sees(account_id));
