// Checks the engine against the figures from the Trueline spreadsheet and the Ned screenshots.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compute, r2 } from '../lib/engine.mjs';

const harbor = () => ({
  id: 'h', mode: 'loan', limit: 300000, payDay: 1, defRate: .8952, defTerm: 36, drawFeePct: .06, origPct: 0, nsfFee: 35,
  draws: [
    { id: 'd1', date: '2026-11-09', amount: 30000, rate: .8952, term: 36, feePct: .06 },
    { id: 'd2', date: '2026-11-10', amount: 100000, rate: .895205, term: 36, feePct: .06 },
    { id: 'd3', date: '2026-12-07', amount: 129000, rate: .89521, term: 36, feePct: .06 },
  ],
  payments: [['2026-11-16', 'cleared'], ['2026-11-23', 'cleared'], ['2026-11-30', 'cleared'], ['2026-12-07', 'pending']]
    .map(([date, status], i) => ({ id: 'p' + i, date, amount: 4875, status, method: 'ACH' })),
  fees: [], requests: [],
});

test('outstanding and availability match Ned', () => {
  const c = compute(harbor(), '2026-12-10');
  assert.equal(c.outstanding, 250952.07);
  assert.equal(c.available, 49047.93);
});

test('first payment splits $2,636.99 principal / $2,238.01 interest', () => {
  const c = compute(harbor(), '2026-12-10');
  const al = c.alloc.p0;
  const prin = r2(al.filter(x => x.k === 'prin').reduce((s, x) => s + x.amt, 0));
  const int = r2(al.filter(x => x.k === 'int').reduce((s, x) => s + x.amt, 0));
  assert.equal(prin, 2636.99);
  assert.equal(int, 2238.01);
});

test('weekly payment and full payoff (RTR)', () => {
  const c = compute(harbor(), '2026-12-10');
  assert.equal(c.weeklyNow, 9712.51);
  assert.equal(c.payoff, 335025.26);
});

test('a returned payment is not applied and adds the NSF fee', () => {
  const a = harbor(); a.payments[2].status = 'returned'; a.payments[2].retDate = '2026-12-02';
  const c = compute(a, '2026-12-10');
  assert.ok(c.outstanding > 250952.07);
  assert.equal(c.fees.find(f => f.id === 'nsfp2').amount, 35);
});

import { compute as compute2, fedHolidays, d2n as d2n2, n2d as n2d2 } from '../lib/engine.mjs';
test('daily debits: business days only, skipping bank holidays, rate / 260', () => {
  const a = { id: 'x', mode: 'loan', payFreq: 'daily', limit: 50000, payDay: 1, nsfFee: 35, draws: [{ id: 'd1', date: '2026-12-21', amount: 10000, rate: 0.5, term: 120, feePct: 0 }], payments: [], fees: [] };
  const c = compute2(a, '2026-12-21'); const rows = c.sched.d1.rows;
  assert.equal(rows.length, 120);
  assert.deepEqual(rows.slice(0, 4).map((r) => r.date), ['2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28']); // 12/25 holiday, weekend skipped
  assert.ok(!rows.some((r) => r.date === '2027-01-01' || r.date === '2027-01-18')); // New Year, MLK day
  const w = 0.5 / 260, pmt = Math.round((10000 * w / (1 - Math.pow(1 + w, -120))) * 100) / 100;
  assert.equal(rows[0].due, pmt);
  assert.equal(Math.round(rows.reduce((s, r) => s + r.prin, 0) * 100) / 100, 10000);
  assert.ok([...fedHolidays(2027)].map(n2d2).includes('2027-07-05')); // July 4 on Sunday -> Monday
  assert.equal(d2n2('2027-01-01') > 0, true);
});
