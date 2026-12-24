-- Brand paper made from the contracts team's document package: every document keeps what it was made from.
-- notes: what the person reviewing must check; inputs: the deal facts used; template_sha: the blank form's SHA-256;
-- run_id: documents made together (contract, Connecticut contract, early payoff); attachments: the state disclosure
-- (Word) and disclosure calculator (Excel) made with it, as [{ name, path, kind }].
alter table public.contracts add column if not exists notes jsonb;
alter table public.contracts add column if not exists inputs jsonb;
alter table public.contracts add column if not exists template_sha text;
alter table public.contracts add column if not exists run_id uuid;
alter table public.contracts add column if not exists attachments jsonb;

-- the disclosure (Word) and calculator (Excel) files are stored with the deal's documents
update storage.buckets set allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
where id = 'deal-docs';
