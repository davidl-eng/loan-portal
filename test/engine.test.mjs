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
