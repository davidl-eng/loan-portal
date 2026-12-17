-- A whole-line broker can be paid on the line amount (credit limit) instead of on each draw:
-- upfront % x credit limit, earned once with the line's first draw.
alter table public.deal_brokers add column on_limit boolean not null default false;
alter table public.deal_brokers add constraint deal_brokers_on_limit_line check (not on_limit or draw_id is null);
-- Hester (LOC-1003): Orange is 1% of the $300,000 line.
update public.deal_brokers db set on_limit = true
  from public.accounts a, public.brokers b
 where a.id = db.account_id and b.id = db.broker_id and a.deal_id = 'LOC-1003' and b.name = 'Orange' and db.draw_id is null;
