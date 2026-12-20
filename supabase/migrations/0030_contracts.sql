-- Contracts generated from a deal's details, sent to the client to sign in the portal, and the signed copy.
-- Cross-collateral (entity guarantor) list on each deal; background reports can be stored as deal documents.
alter table public.accounts add column if not exists cross_entities jsonb not null default '[]';
alter table public.accounts add column if not exists org_state text;

alter table public.account_docs drop constraint if exists account_docs_kind_check;
alter table public.account_docs add constraint account_docs_kind_check
  check (kind in ('application','agreement','bank_statement','id','voided_check','background','other'));

create table if not exists public.contracts (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  draw_id uuid references public.draws(id) on delete set null,
  kind text not null check (kind in ('loan','loan_confirmation','mca')),
  title text not null,
  status text not null default 'draft' check (status in ('draft','sent','partly_signed','signed','void')),
  file_path text not null, sha256 text not null,
  signers jsonb not null default '[]',      -- [{name,title,email}] in signing order
  signatures jsonb not null default '[]',   -- [{slot,name,title,email,typed,at,ip,ua,user_id}]
  signed_path text, signed_sha256 text, signed_at timestamptz,
  sent_at timestamptz, voided_at timestamptz, void_reason text,
  created_by text, created_at timestamptz not null default now()
);
create index if not exists contracts_account on public.contracts(account_id);
alter table public.contracts enable row level security;
create policy contracts_read on public.contracts for select
  using (public.is_staff() or (account_id = public.my_account() and status in ('sent','partly_signed','signed')));
create policy contracts_staff on public.contracts for all
  using (public.has_role('owner','accounting','underwriting','servicing')) with check (public.has_role('owner','accounting','underwriting','servicing'));
create policy scope_rs on public.contracts as restrictive for all using (public.staff_sees(account_id)) with check (public.staff_sees(account_id));
create trigger contracts_audit after insert or update or delete on public.contracts for each row execute function public.audit_trigger();

-- A signed contract can't be changed or deleted; only an owner can void it (the signed copy stays).
create or replace function public.contract_lock() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.status in ('partly_signed','signed') then raise exception 'A signed contract can''t be deleted. Void it instead.'; end if;
    return old;
  end if;
  if old.status = 'signed' and auth.uid() is not null then
    if not (new.status = 'void' and coalesce(public.my_role(),'') = 'owner') then raise exception 'A signed contract can''t be changed. An owner can void it.'; end if;
    if new.file_path is distinct from old.file_path or new.signed_path is distinct from old.signed_path or new.signatures is distinct from old.signatures then
      raise exception 'A signed contract''s files and signatures can''t be changed.'; end if;
  end if;
  if old.status = 'partly_signed' and auth.uid() is not null and new.signatures is distinct from old.signatures then
    raise exception 'Signatures are recorded by the portal only.'; end if;
  return new;
end $$;
drop trigger if exists contract_lock on public.contracts;
create trigger contract_lock before update or delete on public.contracts for each row execute function public.contract_lock();
