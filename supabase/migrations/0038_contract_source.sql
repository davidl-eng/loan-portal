-- How a deal's contract is handled: 'portal' = made and sent for signing in the portal; 'signed' = already signed elsewhere
-- (DocuSign, the docs desk), so the deal is set up without the contract step.
alter table public.accounts add column if not exists contract_source text not null default 'portal' check (contract_source in ('portal', 'signed'));
