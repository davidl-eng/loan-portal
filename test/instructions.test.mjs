import test from 'node:test';
import assert from 'node:assert/strict';
import { compute } from '../lib/engine.mjs';
const base = (changes = [], freq = 'weekly') => ({ id: 'x', limit: 100000, payDay: 1, payFreq: freq, mode: 'loan', nsfFee: 35,
  draws: [{ id: 'd', date: '2026-09-14', amount: 40000, rate: 0.8952, term: 36, feePct: 0.06 }], payments: [], fees: [], changes });
const dates = (c) => c.inst.map((i) => i.date);

test('skip: that payment and every later one move back one payment date; total owed unchanged', () => {
  const c0 = compute(base(), '2026-09-01'), c1 = compute(base([{ kind: 'skip', start: '2026-09-28', end: '2026-09-28' }]), '2026-09-01');
  assert.equal(dates(c1)[0], '2026-09-21'); assert.equal(dates(c1)[1], '2026-10-05');
  assert.equal(c1.inst.length, c0.inst.length); assert.equal(c1.totalRepay, c0.totalRepay);
  assert.equal(dates(c1).at(-1) > dates(c0).at(-1), true);
});
test('skip a range of daily payments: next 3 business days', () => {
  const c0 = compute(base([], 'daily'), '2026-09-01'), c1 = compute(base([{ kind: 'skip', start: '2026-09-21', end: '2026-09-23' }], 'daily'), '2026-09-01');
  assert.ok(!dates(c1).some((d) => d >= '2026-09-21' && d <= '2026-09-23'));
  assert.equal(c1.inst.length, c0.inst.length); assert.equal(c1.totalRepay, c0.totalRepay);
});
test('a skipped bounce is no longer past due', () => {
  const a = base(); a.payments = [{ id: 'p', date: '2026-09-21', amount: 1500, status: 'returned', retDate: '2026-09-23', kind: 'regular' }];
  assert.ok(compute(a, '2026-09-25').pastDue > 1500);
  a.changes = [{ kind: 'skip', start: '2026-09-21', end: '2026-09-21' }];
  assert.equal(compute(a, '2026-09-25').pastDue, 35); // only the returned-payment fee is left
});
test('lower amount: capped on those dates, shortfall added at the end; total owed unchanged', () => {
  const c0 = compute(base(), '2026-09-01'), c1 = compute(base([{ kind: 'amount', start: '2026-09-21', end: '2026-10-05', amount: 500 }]), '2026-09-01');
  for (const d of ['2026-09-21', '2026-09-28', '2026-10-05']) assert.equal(c1.inst.find((i) => i.date === d).due, 500);
  assert.equal(c1.inst.length, c0.inst.length + 3); assert.equal(c1.totalRepay, c0.totalRepay);
  assert.equal(c1.inst.find((i) => i.date === '2026-10-12').due, c0.inst.find((i) => i.date === '2026-10-12').due);
});
test('until further notice: every later payment is capped', () => {
  const c = compute(base([{ kind: 'amount', start: '2026-09-21', end: null, amount: 1000 }]), '2026-09-01');
  assert.ok(c.inst.every((i) => i.due <= 1000.004)); assert.equal(c.totalRepay, compute(base(), '2026-09-01').totalRepay);
});

import { dailyData } from '../lib/ach.mjs';
test('daily debit list follows instructions: skip, raise, one-time debit', () => {
  const run = (changes) => { const a = base(changes); a.status = 'active'; a.dealId = 'T-1'; a.name = 'T'; return dailyData([{ a }], '2026-10-02', false, {}, compute).deals[0]; };
  // the debit for effective Mon 2026-10-05 (report date Fri 10/02)
  assert.equal(run([]).debit, 1500);
  assert.equal(run([{ kind: 'skip', start: '2026-10-05', end: '2026-10-05' }]).debit, 0);
  assert.equal(run([{ kind: 'amount', start: '2026-10-05', end: null, amount: 2000 }]).debit, 2000);
  assert.equal(run([{ kind: 'amount', start: '2026-10-05', end: null, amount: 500 }]).debit, 500);
  assert.equal(run([{ kind: 'extra', start: '2026-10-05', amount: 750 }]).debit, 2250);
  assert.match(run([{ kind: 'extra', start: '2026-10-05', amount: 750 }]).instr, /one-time debit/);
});
