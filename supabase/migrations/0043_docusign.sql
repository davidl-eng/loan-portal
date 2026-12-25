-- Contracts sent through DocuSign instead of portal signing.
alter table public.contracts add column if not exists docusign_envelope_id text;
alter table public.contracts add column if not exists docusign_status text;
create unique index if not exists contracts_docusign_envelope on public.contracts (docusign_envelope_id) where docusign_envelope_id is not null;
