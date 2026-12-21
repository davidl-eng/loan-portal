-- Factors like 1.333333 (payback / purchase price) lost cents of RTR at 4 decimals.
alter table public.draws alter column factor type numeric(14,8);
