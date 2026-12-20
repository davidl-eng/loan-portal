import test from 'node:test';
import assert from 'node:assert/strict';
import { compute } from '../lib/engine.mjs';
import { bankMap, dailyData, buildNacha, instrBankId } from '../lib/ach.mjs';

// End to end: a "debit from another account" instruction (with a lower amount) flows into the daily cash report,
// the debit created from it, and the NACHA file; when it ends, debits go back to the primary account and regular amount.
const S = { odfi_name: 'Test Bank', odfi_routing: '021000021', imm_origin: '1234567890', origin_name: 'Trueline Capital', company_id: '1234567890', sec: 'CCD', debit_desc: 'MCA PMT', credit_desc: 'DRAW' };
const banks = bankMap([
  { id: 'b1', account_id: 'A', bank_name: 'First Bank', routing: '011000015', last4: '1111', is_primary: true },
  { id: 'b2', account_id: 'A', bank_name: 'Second Bank', routing: '021000021', last4: '2222', is_primary: false, nickname: 'Payroll' }]);
const numbers = { b1: { routing: '011000015', account_number: '99991111', acct_type: 'checking' }, b2: { routing: '021000021', account_number: '88882222', acct_type: 'checking' } };
const a = { id: 'A', dealId: 'MCA-9', name: 'Test Diner', status: 'open', product: 'mca', mode: 'mca', payFreq: 'daily', payDay: 1,
  draws: [{ id: 'd1', date: '2026-12-01', amount: 10000, factor: 1.4, payAmt: 500, term: 28, rate: 0, fee: 0, orig: 0, disbursed: true }], payments: [], fees: [],
  changes: [{ kind: 'account', start: '2026-12-22', end: '2026-12-24', bankId: 'b2' }, { kind: 'amount', start: '2026-12-22', end: '2026-12-24', amount: 300, bankId: 'b2' }] };

// what initiateDebits saves, then what the ACH file build picks (saved account, else the instruction's, else primary)
const fileFor = (D) => {
  const d = dailyData([{ a }], D, false, banks, compute);
  const row = d.deals[0];
  const saved = { amount: row.debit, bankId: row.bankId };
  const id = saved.bankId || 'b1', n = numbers[id];
  const f = buildNacha([{ credit: false, ...n, routing: n.routing, account: n.account_number, type: n.acct_type, amount: saved.amount, name: a.name, indId: a.dealId }], '2026-12-22', S, '2026-12-21', '1430');
  return { row, f, line: f.text.split('\r\n').find((l) => l.startsWith('6')) };
};

test('during the switch: lower amount from the other account, all the way into the NACHA file', () => {
  const { row, f, line } = fileFor('2026-12-21');           // builds Tuesday Dec 22's debit
  assert.equal(row.debit, 300); assert.equal(row.bankId, 'b2'); assert.match(row.instr, /Payroll · Second Bank ••2222 by instruction/);
  assert.equal(f.bad, false); assert.equal(f.totD, 300);
  assert.equal(line.slice(3, 11), '02100002');                // other account's routing
  assert.equal(line.slice(12, 29).trim(), '88882222');         // other account's number
});

test('after the switch ends: back to the primary account and the regular amount', () => {
  const { row, line } = fileFor('2026-12-24');               // Dec 25 is a bank holiday, so this builds Monday Dec 28's debit
  assert.equal(row.bankId, 'b1'); assert.equal(row.debit, 500); assert.doesNotMatch(row.instr, /by instruction/);
  assert.equal(line.slice(3, 11), '01100001'); assert.equal(line.slice(12, 29).trim(), '99991111');
});

test('a debit entered by hand during the switch also goes to the other account; outside it, the primary', () => {
  assert.equal(instrBankId(a, '2026-12-23'), 'b2');
  assert.equal(instrBankId(a, '2026-12-28'), null);
});

test('the next banking day skips Christmas and New Year', async () => {
  const { nextBizDay } = await import('../lib/ach.mjs');
  assert.equal(nextBizDay('2026-12-24'), '2026-12-28');
  assert.equal(nextBizDay('2026-12-31'), '2027-01-04');
  assert.equal(nextBizDay('2026-12-21'), '2026-12-22');
});
