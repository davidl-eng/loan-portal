import test from 'node:test';
import assert from 'node:assert/strict';
import { renewalTerms } from '../lib/renewal.mjs';
test('renewal: payback, payment, fee and payoff come out of the new amount', () => {
  const t = renewalTerms({ amount: 50000, factor: 1.4, payments: 140, feePct: 0.03, payoff: 12000 });
  assert.deepEqual(t, { amount: 50000, factor: 1.4, payback: 70000, payments: 140, pay: 500, fee: 1500, payoff: 12000, net: 36500 });
  assert.equal(renewalTerms({ amount: 50000, factor: 1.4, payAmount: 600 }).payments, 117);
  assert.equal(renewalTerms({ amount: 0 }), null);
});
