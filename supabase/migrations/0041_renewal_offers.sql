-- More funding for an existing client: a note that they're eligible, or a renewal with terms (and, optionally, a
-- pre-filled contract). Staff write them; the client sees and answers them in their portal.
create table if not exists public.renewal_offers (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  kind text not null check (kind in ('available', 'terms')),
  amount numeric(14,2), factor numeric(8,4), rate numeric(8,6), payments int, pay_amount numeric(14,2), pay_freq text,
  payoff numeric(14,2) not null default 0, fee numeric(14,2) not null default 0, net numeric(14,2),
  expires date, note text, broker_emails text[] not null default '{}',
  contract_id uuid references public.contracts(id) on delete set null,
  status text not null default 'sent' check (status in ('sent', 'interested', 'declined', 'withdrawn')),
  created_by text, created_at timestamptz not null default now(), responded_at timestamptz, responded_by text
);
create index if not exists renewal_offers_account on public.renewal_offers(account_id, created_at desc);
alter table public.renewal_offers enable row level security;
drop policy if exists renewal_read on public.renewal_offers;
create policy renewal_read on public.renewal_offers for select using (public.is_staff() or (account_id = public.my_account() and status <> 'withdrawn'));
drop policy if exists renewal_staff on public.renewal_offers;
create policy renewal_staff on public.renewal_offers for all using (public.is_staff()) with check (public.is_staff());

-- the client answers an offer on their own deal
create or replace function public.respond_renewal(oid uuid, answer text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if answer not in ('interested', 'declined') then raise exception 'bad answer'; end if;
  update public.renewal_offers set status = answer, responded_at = now(), responded_by = (select email from public.profiles where id = auth.uid())
   where id = oid and account_id = public.my_account() and status in ('sent', 'interested', 'declined') and (expires is null or expires >= current_date);
  if not found then raise exception 'That offer is no longer open.'; end if;
end $$;
revoke all on function public.respond_renewal(uuid, text) from public, anon;
grant execute on function public.respond_renewal(uuid, text) to authenticated;
