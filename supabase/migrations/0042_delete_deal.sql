-- Owner deletes a deal that never moved money: a duplicate or a mistake. A deal with any payment, bank activity,
-- funded or batched advance, or debit instruction can't be deleted (its history must stay). Logged in the audit log.
create or replace function public.delete_deal(acc uuid, reason text)
returns text language plpgsql security definer set search_path = public as $$
declare a public.accounts; why text;
begin
  if not public.has_role('owner') then raise exception 'Only an owner login can delete a deal.'; end if;
  select * into a from public.accounts where id = acc; if not found then raise exception 'Deal not found.'; end if;
  why := case
    when exists (select 1 from public.payments where account_id = acc) then 'it has payments'
    when exists (select 1 from public.bank_activity where account_id = acc) then 'it has bank activity'
    when exists (select 1 from public.draws where account_id = acc and (disbursed or batch_id is not null)) then 'its money was sent'
    when exists (select 1 from public.debit_instructions where account_id = acc) then 'it has debit instructions'
    else null end;
  if why is not null then raise exception 'This deal can''t be deleted: %. Close it instead.', why; end if;
  insert into public.audit_log(actor, actor_email, table_name, op, row_id, account_id, old_row)
    values (auth.uid(), (select email from public.profiles where id = auth.uid()), 'accounts', 'DELETE', acc, null,
            jsonb_build_object('deal_id', a.deal_id, 'name', a.name, 'brand', a.brand, 'product', a.product, 'reason', left(coalesce(reason, ''), 200)));
  delete from public.fees where account_id = acc;
  delete from public.draws where account_id = acc;
  delete from public.accounts where id = acc;
  return a.deal_id;
end $$;
revoke all on function public.delete_deal(uuid, text) from public, anon;
grant execute on function public.delete_deal(uuid, text) to authenticated;
