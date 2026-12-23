-- The date of each deal's signed master agreement (named in every draw confirmation), and the confirmation a customer
-- accepted with a draw request: a saved copy of the exact text and figures, who accepted it, when and from where.
alter table public.accounts add column if not exists agreement_date date;
alter table public.requests add column if not exists confirmation jsonb;
