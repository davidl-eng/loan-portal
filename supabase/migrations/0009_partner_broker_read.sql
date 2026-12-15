-- Syndicators need the broker's commission rates on their deals to see their trailing-commission share.
create policy brokers_partner on public.brokers for select using (id in (select broker_id from public.accounts where id in (select public.my_deals())));
