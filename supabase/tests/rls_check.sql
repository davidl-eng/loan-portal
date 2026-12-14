-- Access-rule check. Runs inside a transaction that is never committed, so it leaves no data.
-- Run through the Supabase SQL editor or management API; every row should match the comment beside it.
-- Expected: 0, 2, 1, 1, 0, 1, 0, 4, 0
begin;
insert into auth.users (id, email, instance_id, aud, role) values
 ('11111111-1111-1111-1111-111111111111','staff@test.invalid','00000000-0000-0000-0000-000000000000','authenticated','authenticated'),
 ('22222222-2222-2222-2222-222222222222','cust@test.invalid','00000000-0000-0000-0000-000000000000','authenticated','authenticated');
insert into accounts (id,name,credit_limit) values ('aaaaaaaa-0000-0000-0000-000000000001','Test A',100000),('aaaaaaaa-0000-0000-0000-000000000002','Test B',50000);
insert into bank_accounts (account_id,routing,account_number) values ('aaaaaaaa-0000-0000-0000-000000000001','011000015','000123452350');
update profiles set role='accounting' where id='11111111-1111-1111-1111-111111111111';
update profiles set role='customer', account_id='aaaaaaaa-0000-0000-0000-000000000001' where id='22222222-2222-2222-2222-222222222222';
create temp table r(test text, n int) on commit drop; grant all on r to authenticated;
set local role authenticated;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","aal":"aal1"}';
insert into r select 'staff without 2FA sees accounts', count(*) from accounts;
set local request.jwt.claims = '{"sub":"11111111-1111-1111-1111-111111111111","aal":"aal2"}';
insert into r select 'staff with 2FA sees accounts', count(*) from accounts;
insert into r select 'accounting sees bank numbers', count(*) from bank_accounts;
set local request.jwt.claims = '{"sub":"22222222-2222-2222-2222-222222222222","aal":"aal1"}';
insert into r select 'customer sees accounts', count(*) from accounts;
insert into r select 'customer sees bank numbers', count(*) from bank_accounts;
insert into r select 'customer sees last4 view', count(*) from account_bank_display;
insert into r select 'customer can read audit', count(*) from audit_log;
reset role;
insert into r select 'audit rows written', count(*) from audit_log where account_id in ('aaaaaaaa-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000002');
insert into r select 'audit rows with full bank number', count(*) from audit_log where new_row::text like '%000123452350%';
select * from r;
rollback;
