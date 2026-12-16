-- Paydown offers agreed with the client off platform: which draw, what they pay, the discount, and how it's applied.
-- Staff write them; the client sees them in the portal and confirms. Applying one posts a discount credit (no cash).
create table public.offers (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  target text not null default 'prorata',            -- a draw id, or 'prorata' for the whole line
  cash_amount numeric(14,2) not null check (cash_amount >= 0),
  discount numeric(14,2) not null default 0 check (discount >= 0),
  effect text not null default 'reamortize' check (effect in ('reamortize','shorten')),
  pay_by date, note text,
  status text not null default 'offered' check (status in ('offered','accepted','applied','cancelled')),
  created_by text, created_at timestamptz not null default now(),
  accepted_at timestamptz, accepted_by text, accept_method text,
  applied_at timestamptz, discount_payment_id uuid references public.payments(id) on delete set null
);
alter table public.offers enable row level security;
create policy offers_read on public.offers for select using (public.is_staff() or (account_id = public.my_account() and status <> 'cancelled'));
create policy offers_staff on public.offers for all using (public.has_role('owner','accounting','underwriting','servicing')) with check (public.has_role('owner','accounting','underwriting','servicing'));
create trigger offers_audit after insert or update or delete on public.offers for each row execute function public.audit_trigger();

-- The client confirms an offer on their own account (only that, nothing else about it).
create or replace function public.accept_offer(oid uuid, how text) returns void language plpgsql security definer set search_path = public as $$
begin
  if how not in ('wire','ach_push','ach_debit') then raise exception 'unknown payment method'; end if;
  update public.offers set status = 'accepted', accepted_at = now(), accept_method = how,
    accepted_by = (select email from public.profiles where id = auth.uid())
  where id = oid and account_id = public.my_account() and status = 'offered' and public.my_role() = 'customer';
  if not found then raise exception 'offer not found or already confirmed'; end if;
end $$;
revoke all on function public.accept_offer(uuid, text) from public;
grant execute on function public.accept_offer(uuid, text) to authenticated;
