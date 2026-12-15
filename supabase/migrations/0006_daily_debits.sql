-- Payment frequency per account: weekly on the payment weekday, or daily on business days (bank holidays skipped).
alter table public.accounts add column pay_freq text not null default 'weekly' check (pay_freq in ('weekly','daily'));
