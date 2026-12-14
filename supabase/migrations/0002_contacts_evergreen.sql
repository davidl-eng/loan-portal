-- Business and cell phone numbers, and evergreen lines (no expiration date).
alter table public.accounts add column if not exists phone text;
alter table public.accounts add column if not exists cell text;
alter table public.accounts add column if not exists evergreen boolean not null default false;
