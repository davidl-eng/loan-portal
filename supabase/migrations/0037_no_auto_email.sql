-- A login that never gets the portal's automated emails (deal changes, bounce reports, customer requests),
-- e.g. the outside accountant. Changed on the People page.
alter table public.profiles add column if not exists no_auto_email boolean not null default false;
