-- Fix: "column reference id is ambiguous" when building ACH files (the functions return a column named id).
CREATE OR REPLACE FUNCTION public.bank_numbers(ids uuid[], purpose text)
 RETURNS TABLE(id uuid, account_id uuid, routing text, account_number text, acct_type text, holder text, is_primary boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.has_role('owner','accounting') then raise exception 'not allowed'; end if;
  insert into public.audit_log(actor, actor_email, table_name, op, account_id, new_row)
  select auth.uid(), (select pr.email from public.profiles pr where pr.id = auth.uid()), 'bank_accounts', 'VIEW', x, jsonb_build_object('purpose', left(purpose, 80))
  from unnest(ids) x;
  return query select b.id, b.account_id, b.routing, b.account_number, b.acct_type, b.holder, b.is_primary
    from public.bank_accounts b where b.active and b.account_id = any(ids);
end $function$;

CREATE OR REPLACE FUNCTION public.partner_bank_numbers(ids uuid[], purpose text)
 RETURNS TABLE(id uuid, syndicator_id uuid, broker_id uuid, routing text, account_number text, acct_type text, holder text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if not public.has_role('owner','accounting') then raise exception 'not allowed'; end if;
  insert into public.audit_log (actor, actor_email, table_name, op, row_id, new_row)
    select auth.uid(), (select pr.email from public.profiles pr where pr.id = auth.uid()), 'partner_bank_accounts', 'VIEW', b.id, jsonb_build_object('purpose', left(purpose, 80))
    from public.partner_bank_accounts b where b.id = any(ids);
  return query select b.id, b.syndicator_id, b.broker_id, b.routing, b.account_number, b.acct_type, b.holder from public.partner_bank_accounts b where b.id = any(ids);
end $function$;
