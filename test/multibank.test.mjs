import test from 'node:test';
import assert from 'node:assert/strict';
import { compute } from '../lib/engine.mjs';
import { bankMap, bankOn, dailyData } from '../lib/ach.mjs';
import { stepText, instructionEmail } from '../lib/instrtext.mjs';

const banks = bankMap([
  { id: 'b1', account_id: 'A', bank_name: 'First Bank', routing: '011000015', last4: '2333', is_primary: true },
  { id: 'b2', account_id: 'A', bank_name: 'Second Bank', routing: '011000015', last4: '5666', is_primary: false, nickname: 'Payroll' }]);
const deal = (changes) => ({ id: 'A', dealId: 'MCA-9', name: 'Test', status: 'open', product: 'mca', mode: 'mca', payFreq: 'daily', payDay: 1,
  draws: [{ id: 'd1', date: '2026-12-01', amount: 10000, factor: 1.4, payAmt: 500, term: 28, rate: 0, fee: 0, orig: 0, disbursed: true }],
  payments: [], fees: [], changes });

test('primary account unless an instruction names another for that date', () => {
  assert.equal(banks.A.id, 'b1');
  const a = deal([{ kind: 'account', start: '2026-12-22', end: '2027-01-06', bankId: 'b2' }]);
  assert.equal(bankOn(a, '2026-12-21', banks).id, 'b1');
  assert.equal(bankOn(a, '2026-12-22', banks).id, 'b2');
  assert.equal(bankOn(a, '2027-01-06', banks).label, 'Payroll · Second Bank ••5666');
  assert.equal(bankOn(a, '2027-01-07', banks).id, 'b1');
});

test('daily debit list: $25 Monday from the primary, then $500 from the other account', () => {
  const a = deal([{ kind: 'amount', start: '2026-12-21', end: '2026-12-21', amount: 25 },
    { kind: 'account', start: '2026-12-22', end: '2027-01-06', bankId: 'b2' }, { kind: 'amount', start: '2026-12-22', end: '2027-01-06', amount: 500, bankId: 'b2' }]);
  const run = (D) => dailyData([{ a }], D, false, banks, compute).deals[0];
  const mon = run('2026-12-18'), tue = run('2026-12-21');
  assert.equal(mon.debit, 25); assert.equal(mon.bankId, 'b1');
  assert.equal(tue.debit, 500); assert.equal(tue.bankId, 'b2'); assert.match(tue.instr, /from Payroll · Second Bank ••5666 by instruction/);
});

test('step wording and the email list every step', () => {
  const steps = [{ kind: 'amount', start_date: '2026-12-21', end_date: '2026-12-21', amount: 25 }, { kind: 'account', start_date: '2026-12-22', end_date: '2027-01-06', bank_account_id: 'b2' }];
  const bank = { b2: 'Payroll · Second Bank ••5666' };
  assert.equal(stepText(steps[1], bank), 'Debit from Payroll · Second Bank ••5666 Dec 22, 2026 to Jan 6, 2027. After Jan 6, 2027 debits go back to the primary account.');
  const m = instructionEmail({ dealId: 'MCA-9', name: 'Test', steps, bank, by: 'uw@example.com', when: 'now', note: 'Merchant called' });
  assert.match(m.subject, /2 steps/); assert.match(m.html, /Debit another account/); assert.match(m.text, /1\. Change the payment: Debit \$25\.00/);
});

import { regularOf } from '../lib/instrtext.mjs';
test('each step says what happens after it ends', () => {
  const a = deal([{ kind: 'amount', start: '2026-12-18', end: '2026-12-25', amount: 250 }]);
  const ctx = regularOf(a, '2026-12-18');
  assert.deepEqual({ normal: ctx.normal, per: ctx.per }, { normal: 500, per: 'a day' });
  assert.ok(!ctx.dates.includes('2026-12-25') && !ctx.dates.includes('2026-12-19'), 'payment dates skip the holiday and weekends');
  assert.equal(stepText({ kind: 'amount', start_date: '2026-12-18', end_date: '2026-12-25', amount: 250 }, {}, ctx),
    'Debit $250.00 per payment Dec 18, 2026 to Dec 25, 2026. After Dec 25, 2026 debits go back to the regular $500.00 a day.');
  assert.match(stepText({ kind: 'skip', start_date: '2026-12-21', end_date: '2026-12-22' }, {}, ctx), /Payments resume after Dec 22, 2026 at the regular \$500\.00 a day; the skipped payments are added to the end/);
  assert.match(stepText({ kind: 'amount', start_date: '2026-12-21', amount: 300 }, {}, ctx), /Stays at \$300\.00 until the instruction is cancelled/);
});

import { effectiveChanges } from '../lib/changes.mjs';
test('resume ends what is still running; an open stop runs until resumed; cancelled ones drop out', () => {
  const ch = effectiveChanges([
    { id: '1', kind: 'skip', start: '2026-12-21', end: null },
    { id: '2', kind: 'amount', start: '2026-12-21', end: null, amount: 300 },
    { id: '3', kind: 'account', start: '2026-12-21', end: '2027-02-01', bankId: 'b2' },
    { id: '4', kind: 'extra', start: '2026-12-23', amount: 50 },
    { id: '5', kind: 'resume', start: '2027-01-04' },
    { id: '6', kind: 'amount', start: '2027-01-11', end: '2027-01-11', amount: 100 },
    { id: '7', kind: 'cancel', cancels: '6' }]);
  const g = (id) => ch.find((x) => x.id === id);
  assert.equal(g('1').end, '2027-01-03'); assert.equal(g('2').end, '2027-01-03'); assert.equal(g('3').end, '2027-01-03');
  assert.equal(g('4').start, '2026-12-23'); assert.equal(g('6'), undefined);
  assert.equal(effectiveChanges([{ id: 'a', kind: 'skip', start: '2026-12-21', end: null }])[0].end, '2028-12-20');
  // daily deal: a stop until further notice, then resume Jan 4 -> no debits Dec 21 - Jan 1, $500 again Jan 4
  const a = deal(effectiveChanges([{ id: '1', kind: 'skip', start: '2026-12-21', end: null }, { id: '5', kind: 'resume', start: '2027-01-04' }]));
  const run = (D) => dailyData([{ a }], D, false, banks, compute).deals[0];
  assert.equal(run('2026-12-18').debit, 0); assert.equal(run('2027-01-01').debit, 500);
});

import { conflicts, effectiveRows } from '../lib/changes.mjs';
test('instructions entered at different times for the same payment are flagged; the last one is used', () => {
  const r = (id, set, t, o) => ({ id, set_id: set, created_at: t, ...o });
  const rows = [
    r('a', 's1', '2026-12-18T10:00', { kind: 'amount', start_date: '2026-12-22', end_date: '2027-01-06', amount: 500, bank_account_id: 'b2' }),
    r('b', 's2', '2026-12-23T10:00', { kind: 'amount', start_date: '2026-12-23', end_date: '2026-12-28', amount: 125, bank_account_id: 'b1' }),
    r('c', 's2', '2026-12-23T10:00', { kind: 'amount', start_date: '2026-12-30', end_date: null, amount: 650 }),
    r('d', 's2', '2026-12-23T10:00', { kind: 'resume', start_date: '2026-12-31', end_date: null }),
  ];
  const k = conflicts(rows, ['2026-12-23', '2026-12-24', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-04']);
  const pay = k.filter((x) => x.dim === 'pay');
  assert.deepEqual(pay.map((x) => [x.from, x.to, x.wins.id]), [['2026-12-23', '2026-12-28', 'b'], ['2026-12-30', '2026-12-30', 'c']]);
  // the resume on Dec 31 ends the Dec 18 change on Dec 30, so nothing is flagged after it
  assert.equal(effectiveRows(rows).find((x) => x.id === 'a').end_date, '2026-12-30');
  assert.ok(!k.some((x) => x.to > '2026-12-30'));
});
