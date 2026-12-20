-- Contracts on each brand's own form (positions of signature lines kept with the contract), and letters on deals.
alter table public.contracts add column if not exists sign_map jsonb;
alter table public.contracts drop constraint if exists contracts_kind_check;
alter table public.contracts add constraint contracts_kind_check check (kind in ('loan','loan_confirmation','mca','orange','epic','montium','fantastic'));
alter table public.account_docs drop constraint if exists account_docs_kind_check;
alter table public.account_docs add constraint account_docs_kind_check
  check (kind in ('application','agreement','bank_statement','id','voided_check','background','letter','other'));
-- Letterhead for zero balance and payoff letters, per brand (email and phone use support_email / support_phone)
alter table public.brands add column if not exists letter_address text, add column if not exists letter_signoff text;
update public.brands set letter_address = '311 Boulevard of the Americas Suite 203, Lakewood NJ 08701', support_email = coalesce(support_email, 'Subs@epic-advance.com'), legal_name = coalesce(legal_name, 'Epic Advance LLC') where code = 'epic' and letter_address is null;
update public.brands set letter_address = '101 Chase Ave Suite 101, Lakewood, NJ 08701', legal_name = coalesce(legal_name, 'Orange Advance LLC') where code = 'orange' and letter_address is null;
update public.brands set letter_address = '10 West Broadway, 7th Floor, Salt Lake City, Utah', support_email = coalesce(support_email, 'subs@fantastic-funding.com'), legal_name = coalesce(legal_name, 'Fantastic Funding UT LLC') where code = 'fantastic' and letter_address is null;
update public.brands set legal_name = coalesce(legal_name, 'Montium Advance LLC') where code = 'montium';
update public.brands set legal_name = coalesce(legal_name, 'Trueline Capital LLC') where code = 'trueline';
