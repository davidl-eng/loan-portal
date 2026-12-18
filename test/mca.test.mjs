import test from 'node:test';
import assert from 'node:assert/strict';
import { compute } from '../lib/engine.mjs';

const mca = (over = {}) => ({ id: 'm', mode: 'mca', product: 'mca', limit: 100000, payDay: 1, payFreq: 'daily', drawFeePct: 0, origPct: 0, nsfFee: 35,
  draws: [{ id: 'd1', date: '2026-11-02', amount: 100000, rate: 0, term: 1, feePct: 0, factor: 1.35, payAmt: 1000 }], payments: [], fees: [], ...over });

test('MCA: RTR = purchase x factor, equal remittances, fixed split', () => {
  const c = compute(mca(), '2026-11-02');
  const rows = c.inst.filter((r) => r.drawId === 'd1');
  assert.equal(rows.length, 135);
  assert.equal(Math.round(rows.reduce((t, r) => t + r.due, 0) * 100) / 100, 135000);
  assert.equal(Math.round(rows.reduce((t, r) => t + r.prin, 0) * 100) / 100, 100000);
  assert.equal(rows[0].due, 1000); assert.equal(rows[0].prin, 740.74); assert.equal(rows[0].int, 259.26);
  assert.equal(rows[50].prin, 740.74);  // the split never changes
});

test('MCA: last remittance is the remainder; payments reduce RTR', () => {
  const m = mca({ draws: [{ id: 'd1', date: '2026-11-02', amount: 10000, rate: 0, term: 1, feePct: 0, factor: 1.4, payAmt: 300 }] });
  const rows = compute(m, '2026-11-02').inst;
  assert.equal(rows.length, 47); assert.equal(rows.at(-1).due, 200);
  const first = rows[0].date;
  m.payments = [{ id: 'p1', date: first, amount: 300, status: 'cleared' }];
  const c = compute(m, first);
  assert.equal(Math.round(c.inst.reduce((t, r) => t + r.pPrin + r.pInt, 0) * 100) / 100, 300);
});

test('MCA: a partial remittance keeps the fixed split (no discount-first)', () => {
  const m = mca();
  const first = compute(m, '2026-11-02').inst[0].date;
  m.payments = [{ id: 'p1', date: first, amount: 250, status: 'cleared' }];
  const r = compute(m, first).inst[0];
  assert.equal(r.pPrin, 185.19); assert.equal(r.pInt, 64.81);
});
