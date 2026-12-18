-- "Resume the regular payment" from a date: ends any stop, amount change or account switch still running on that date
-- (they end the day before). Stops can now run until further notice (no end date) until a resume or a cancellation.
alter table public.debit_instructions drop constraint if exists debit_instructions_kind_check;
alter table public.debit_instructions add constraint debit_instructions_kind_check check (kind in ('skip','amount','extra','account','resume','cancel'));
