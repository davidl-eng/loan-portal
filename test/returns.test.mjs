import test from 'node:test';
import assert from 'node:assert/strict';
import { scenario, combine, maxDiscount } from '../lib/returns.mjs';
const d = { date: '2026-01-01', amount: 30000, fee: 1800, R: 27000, F: 7000, pmt: 1125, left: 24, collected: 13500, ours: 1, commOurs: 900, trBear: 0, synFee: 0 };
test('full payoff with 50% of the finance charge waived', () => {
  const s = scenario(d, { disc: 0.5, asOf: '2026-04-01' });
  assert.equal(s.payoff, 23500); assert.equal(s.future, 0); assert.equal(s.out, 29100); assert.equal(s.inn, 37000); assert.equal(s.profit, 7900);
});
test('bulk paydown lowers the payment or shortens the term', () => {
  const l = scenario(d, { disc: 0, cash: 9000, effect: 'lower', asOf: '2026-04-01' }), sh = scenario(d, { disc: 0, cash: 9000, effect: 'shorter', asOf: '2026-04-01' });
  assert.equal(l.future, 18000); assert.equal(l.newPmt, 750); assert.equal(l.newLeft, 24);
  assert.equal(sh.newPmt, 1125); assert.equal(sh.newLeft, 16);
  const disc = scenario(d, { disc: 0.5, cash: 9000, asOf: '2026-04-01' });
  assert.ok(disc.retired > 9000 && disc.future < 18000);
});
test('broker trailing and syndication reduce our return; max discount meets the target', () => {
  const syn = { ...d, ours: 0.5, commOurs: 450, trBear: 0.01, synFee: 0.01 };
  const s = scenario(syn, { asOf: '2026-04-01' });
  assert.equal(s.out, 14550); assert.equal(s.inn, 20250);
  const run = (x) => combine([scenario(d, { disc: x, asOf: '2026-04-01' })]);
  const m = maxDiscount(run, { minMultiple: 1.25 });
  assert.ok(Math.abs(run(m).multiple - 1.25) < 0.001);
  assert.equal(maxDiscount(run, { minMultiple: 2 }), null);
});
import { repriceDisc, minFactor } from '../lib/returns.mjs';
test('re-price from 1.35 to 1.17 if paid within 30 days', () => {
  const x = { ...d, total: 40500 };
  const k = repriceDisc(x, 1.17); assert.ok(Math.abs(k - 5400 / 7000) < 1e-9);
  const s = scenario(x, { disc: k, asOf: '2026-04-01', payBy: '2026-05-01' });
  assert.equal(s.payoff, 21600); assert.equal(s.end, '2026-05-01'); assert.equal(s.inn, 35100);
  const run = (f) => combine([scenario(x, { disc: repriceDisc(x, f), asOf: '2026-04-01', payBy: '2026-05-01' })]);
  const f = minFactor(run, { minMultiple: 1.25 }, 1.35); assert.ok(Math.abs(run(f).multiple - 1.25) < 0.001);
});
