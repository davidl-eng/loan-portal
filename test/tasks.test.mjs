import test from 'node:test';
import assert from 'node:assert/strict';
import { compute } from '../lib/engine.mjs';
import { taskRows, currentDebit } from '../lib/tasks.mjs';

const a = { id: 'A', dealId: 'MCA-9', name: 'Test Diner', brand: 'trueline', status: 'open', product: 'mca', mode: 'mca', payFreq: 'daily', payDay: 1,
  draws: [{ id: 'd1', date: '2026-12-01', amount: 10000, factor: 1.4, payAmt: 500, term: 28, rate: 0, fee: 0, orig: 0, disbursed: true }], payments: [], fees: [], changes: [] };
const deals = { A: { a, c: compute(a, '2026-12-18') } };

test('tasks from instructions, with the restart when a step ends', () => {
  const steps = [
    { id: 1, account_id: 'A', kind: 'amount', start_date: '2026-12-22', end_date: '2026-12-24', amount: 300, bank_account_id: 'b2', created_at: '2026-12-18T15:00:00Z', requested_email: 'uw@x.com' },
    { id: 2, account_id: 'A', kind: 'skip', start_date: '2026-12-21', end_date: '2026-12-21', created_at: '2026-12-18T15:00:00Z' },
    { id: 3, account_id: 'A', kind: 'extra', start_date: '2026-12-23', amount: 750, created_at: '2026-12-18T15:00:00Z' }];
  const t = taskRows(steps, deals, { b2: 'Payroll · Bank ••2222' }, () => 500);
  assert.deepEqual(t.map((x) => [x.due, x.text]), [
    ['2026-12-21', 'Pause debit on Dec 21, 2026'],
    ['2026-12-22', 'Change debits to $300.00 through Dec 24, 2026 from ••2222'],
    ['2026-12-22', 'Restart debits at $500.00'],
    ['2026-12-23', 'One-time debit $750.00'],
    ['2026-12-28', 'Raise debits back to full amount ($500.00)']]);
  assert.equal(currentDebit(a, 500), 'Trueline Daily $500.00');
  assert.equal(currentDebit({ brand: 'orange', payFreq: 'weekly', payDay: 4 }, 3181.82), 'Orange Weekly Thursday $3,181.82');
});
