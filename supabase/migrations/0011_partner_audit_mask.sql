-- Keep full syndicator / broker account numbers out of the activity log, the same as merchant bank accounts.
create or replace function public.audit_trigger() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb := case when tg_op <> 'INSERT' then to_jsonb(old) end; n jsonb := case when tg_op <> 'DELETE' then to_jsonb(new) end;
  rid uuid;
begin
  if tg_table_name in ('bank_accounts', 'partner_bank_accounts') then o := o - 'account_number'; n := n - 'account_number'; end if;
  begin rid := coalesce((n->>'id')::uuid, (o->>'id')::uuid); exception when others then rid := null; end;
  insert into public.audit_log(actor, actor_email, table_name, op, row_id, account_id, old_row, new_row)
  values (auth.uid(), (select email from public.profiles where id = auth.uid()), tg_table_name, tg_op, rid,
          case when tg_table_name = 'accounts' then rid
               else (case when coalesce(n,o) ? 'account_id' then coalesce((n->>'account_id')::uuid,(o->>'account_id')::uuid) end) end,
          o, n);
  return coalesce(new, old);
end $$;
