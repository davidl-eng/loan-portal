-- Underwriting chooses which deal documents the merchant can open (agreements and letters start shared, as before).
alter table public.account_docs add column if not exists shared boolean not null default false;
update public.account_docs set shared = true where kind in ('agreement', 'letter') and shared = false;
drop policy if exists adocs_share on public.account_docs;
create policy adocs_share on public.account_docs for update using (public.has_role('owner','accounting','underwriting')) with check (public.has_role('owner','accounting','underwriting'));

-- Staff can send new money to a merchant for confirmation: a pending draw request with the confirmation filled in,
-- which the merchant then accepts on their screen.
drop policy if exists requests_staff_insert on public.requests;
create policy requests_staff_insert on public.requests for insert with check (public.has_role('owner','accounting','underwriting') and kind = 'draw' and status = 'pending');
