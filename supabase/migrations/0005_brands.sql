-- Brands: each deal belongs to one company (Trueline, Orange Advance, Epic Advance, ...). The brand decides the name
-- customers see, and which ACH company/batch its debits go out under. The funder is who owns or participates in the deal,
-- which can differ from the brand that collects (e.g. collected by Fundova, funded by "Fantastic Funding-Montium").
create table public.brands (
  code text primary key check (code ~ '^[a-z0-9-]{2,30}$'),
  name text not null,
  legal_name text,
  originator text references public.ach_originators(code) on update cascade on delete set null,
  support_email text,
  support_phone text,
  active boolean not null default true,
  sort int not null default 100,
  created_at timestamptz not null default now()
);
alter table public.brands enable row level security;
-- Everyone signed in may read brands (customers see their own brand's name); only owners change them.
create policy brands_read on public.brands for select to authenticated using (true);
create policy brands_write on public.brands for all to authenticated using (public.has_role('owner')) with check (public.has_role('owner'));
create trigger brands_audit after insert or update or delete on public.brands for each row execute function public.audit_trigger();

insert into public.brands (code, name, originator, sort) values
  ('trueline', 'Trueline Capital', null, 1),
  ('orange', 'Orange Advance', 'OrngPmt', 10),
  ('epic', 'Epic Advance', 'EpicPmt', 20),
  ('fantastic', 'Fantastic Funding', 'FantPmt', 30),
  ('fundova', 'Fundova', 'FndvPmt', 40),
  ('montium', 'Montium Advance', 'MontPmt', 50),
  ('capital-assist', 'Capital Assist', null, 60),
  ('swift', 'Swift', null, 70),
  ('camb', 'Camb Advance', null, 80);

alter table public.accounts add column brand text not null default 'trueline' references public.brands(code) on update cascade;
alter table public.accounts add column funder text;
create index accounts_brand_idx on public.accounts(brand);
