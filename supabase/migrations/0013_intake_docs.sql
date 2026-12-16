-- Business details from the application, and documents stored on each deal.
-- Owners hold name, title, ownership %, email, cell and address only: no SSN, date of birth or ID numbers.
alter table public.accounts
  add column if not exists legal_name text, add column if not exists dba text, add column if not exists ein text,
  add column if not exists entity_type text, add column if not exists industry text, add column if not exists start_date date,
  add column if not exists address text, add column if not exists city text, add column if not exists state text, add column if not exists zip text,
  add column if not exists website text, add column if not exists monthly_revenue numeric(14,2), add column if not exists requested numeric(14,2),
  add column if not exists owners jsonb not null default '[]';

create table if not exists public.account_docs (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  kind text not null default 'other' check (kind in ('application','agreement','bank_statement','id','voided_check','other')),
  file_path text not null, file_name text, uploaded_by text, created_at timestamptz not null default now()
);
alter table public.account_docs enable row level security;
create policy adocs_read on public.account_docs for select using (public.is_staff());
create policy adocs_write on public.account_docs for insert with check (public.is_staff());
create policy adocs_delete on public.account_docs for delete using (public.has_role('owner','accounting','underwriting'));
create trigger account_docs_audit after insert or update or delete on public.account_docs for each row execute function public.audit_trigger();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('deal-docs', 'deal-docs', false, 26214400, array['image/png','image/jpeg','image/webp','application/pdf'])
on conflict (id) do nothing;
create policy deal_docs_read on storage.objects for select using (bucket_id = 'deal-docs' and public.is_staff());
create policy deal_docs_write on storage.objects for insert with check (bucket_id = 'deal-docs' and public.is_staff());
create policy deal_docs_delete on storage.objects for delete using (bucket_id = 'deal-docs' and public.has_role('owner','accounting','underwriting'));
