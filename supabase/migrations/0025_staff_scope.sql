-- Per-login access by product and brand. A staff login (not owner) can be limited to line of credit and/or MCA, and to
-- certain brands. Blank = everything. Enforced in the database: every deal table gets a restrictive rule, so a limited
-- login can't read or change other deals however it asks. Customers, syndicators and brokers are not affected.
alter table public.profiles add column if not exists scope_products text[];
alter table public.profiles add column if not exists scope_brands text[];

create or replace function public.staff_sees_pb(prod text, brand text) returns boolean
language sql stable security definer set search_path = public as $$
  select case when coalesce(public.my_role(), '') not in ('accounting','underwriting','servicing') then true else
    coalesce((select (p.scope_products is null or cardinality(p.scope_products) = 0 or coalesce(prod, 'loc') = any(p.scope_products))
                 and (p.scope_brands is null or cardinality(p.scope_brands) = 0 or coalesce(brand, 'trueline') = any(p.scope_brands))
              from public.profiles p where p.id = auth.uid()), true) end
$$;
create or replace function public.staff_sees(acc uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case when acc is null or coalesce(public.my_role(), '') not in ('accounting','underwriting','servicing') then true else
    coalesce((select public.staff_sees_pb(a.product, a.brand) from public.accounts a where a.id = acc), true) end
$$;
grant execute on function public.staff_sees_pb(text, text) to authenticated;
grant execute on function public.staff_sees(uuid) to authenticated;

drop policy if exists scope_rs on public.accounts;
create policy scope_rs on public.accounts as restrictive for all using (public.staff_sees_pb(product, brand)) with check (public.staff_sees_pb(product, brand));
do $$ declare t text; begin
  foreach t in array array['account_docs','bank_accounts','bank_activity','deal_brokers','debit_instructions','draws','fees','offers','participations','payments','requests'] loop
    execute format('drop policy if exists scope_rs on public.%I', t);
    execute format('create policy scope_rs on public.%I as restrictive for all using (public.staff_sees(account_id)) with check (public.staff_sees(account_id))', t);
  end loop;
end $$;

-- only an owner may change who sees what
create or replace function public.profile_scope_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.scope_products is distinct from old.scope_products or new.scope_brands is distinct from old.scope_brands)
     and coalesce(public.my_role(), '') <> 'owner' and auth.uid() is not null then
    raise exception 'Only an owner can change which products and brands a login can see';
  end if;
  return new;
end $$;
drop trigger if exists profile_scope_guard on public.profiles;
create trigger profile_scope_guard before update on public.profiles for each row execute function public.profile_scope_guard();
