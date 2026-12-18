-- MCA product: a deal is either a line of credit ('loc') or a merchant cash advance ('mca').
-- An MCA is one purchase (one draw row) with a factor and a fixed remittance; it never redraws.
alter table public.accounts add column if not exists product text not null default 'loc' check (product in ('loc','mca'));
alter table public.draws add column if not exists factor numeric(8,4) check (factor is null or factor >= 1);
alter table public.draws add column if not exists pay_amount numeric(14,2) check (pay_amount is null or pay_amount > 0);
create index if not exists accounts_product_idx on public.accounts(product);

-- MCA deals are numbered MCA-#### from the same sequence as LOC-####.
create or replace function public.mca_deal_id() returns trigger language plpgsql as $$
begin
  if new.product = 'mca' and new.deal_id like 'LOC-%' then new.deal_id := 'MCA-' || substr(new.deal_id, 5); end if;
  return new;
end $$;
drop trigger if exists accounts_mca_deal_id on public.accounts;
create trigger accounts_mca_deal_id before insert on public.accounts for each row execute function public.mca_deal_id();
