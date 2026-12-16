-- Internal minimum return profile for the discount & return planner (lender side only).
create table public.return_targets (
  id int primary key default 1 check (id = 1),
  min_multiple numeric(8,4) not null default 1.20,   -- cash back / cash out, our share, after broker commission
  min_annual numeric(8,4) not null default 0.40,     -- simple annualized return
  updated_at timestamptz not null default now(), updated_by text
);
insert into public.return_targets default values;
alter table public.return_targets enable row level security;
create policy return_targets_read on public.return_targets for select using (public.has_role('owner','accounting','underwriting'));
create policy return_targets_write on public.return_targets for update using (public.has_role('owner')) with check (public.has_role('owner'));
create trigger return_targets_audit after insert or update or delete on public.return_targets for each row execute function public.audit_trigger();
