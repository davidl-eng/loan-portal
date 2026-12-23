-- Where each brand's merchants wire payoffs, printed on its early payoff and payoff letters. Kept apart from brands
-- (which every login can read): staff read it, owner and accounting change it. The values are entered in the portal.
create table if not exists public.brand_payoff_wire (
  brand text primary key references public.brands(code) on update cascade on delete cascade,
  bank_name text, account_name text, holder_address text, account_number text, routing text,
  updated_by text, updated_at timestamptz not null default now()
);
alter table public.brand_payoff_wire enable row level security;
drop policy if exists bpw_read on public.brand_payoff_wire;
create policy bpw_read on public.brand_payoff_wire for select using (public.is_staff());
drop policy if exists bpw_write on public.brand_payoff_wire;
create policy bpw_write on public.brand_payoff_wire for all using (public.has_role('owner','accounting')) with check (public.has_role('owner','accounting'));
drop trigger if exists brand_payoff_wire_audit on public.brand_payoff_wire;
create trigger brand_payoff_wire_audit after insert or update or delete on public.brand_payoff_wire for each row execute function public.audit_trigger();
