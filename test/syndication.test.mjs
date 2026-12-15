import test from 'node:test';
import assert from 'node:assert/strict';
import { compute } from '../lib/engine.mjs';
import { syndicationRows, totalsBy } from '../lib/syndication.mjs';

test('syndicator shares, commission funded upfront, net of fee and trailing', () => {
  const a = { id: 'A', dealId: 'LOC-1', name: 'X', mode: 'loan', limit: 100000, payDay: 1, nsfFee: 35, brokerId: 'B', brokerUp: null, brokerTr: null,
    draws: [{ id: 'd1', date: '2026-11-02', amount: 30000, rate: 0.8952, term: 36, feePct: 0.06 }],
    payments: [{ id: 'p1', date: '2026-11-09', amount: 1000, status: 'cleared' }, { id: 'p2', date: '2026-11-16', amount: 1000, status: 'pending' }], fees: [] };
  const list = [{ a, c: compute(a, '2026-11-20') }];
  const parts = [{ account_id: 'A', draw_id: null, syndicator_id: 's1', share_pct: 0.25 }, { account_id: 'A', draw_id: 'd1', syndicator_id: 's2', share_pct: 0.1 }];
  const synds = [{ id: 's1', name: 'One', fee_pct: 0.02, shares_comm: true }, { id: 's2', name: 'Two', fee_pct: 0, shares_comm: false }];
  const { rows, draws } = syndicationRows(list, parts, synds, [{ id: 'B', upfront_pct: 0.08, trailing_pct: 0.01 }]);
  const one = rows.find((r) => r.syndicatorId === 's1'), two = rows.find((r) => r.syndicatorId === 's2');
  assert.equal(draws[0].comm, 2400); assert.equal(one.contribution, 8100); assert.equal(two.contribution, 3000);
  assert.equal(draws[0].collected, 1000); assert.equal(one.gross, 250); assert.equal(one.fee, 5); assert.equal(one.trailing, 2.5); assert.equal(one.net, 242.5);
  assert.equal(two.net, 100); assert.equal(Math.round(draws[0].ours * 100), 65);
  assert.equal(totalsBy(rows, 'syndicatorId').s1.contribution, 8100);
});

import { payoutsFor, suggestFloat } from '../lib/syndication.mjs';
test('weekly payout: float fee and withholding, then clawback carries forward', () => {
  const S = [{ id: 's1', name: 'One' }];
  const rows = [{ syndicatorId: 's1', net: 500, contribution: 8000, gross: 510, fee: 10, trailing: 0 }];
  let p = payoutsFor('2026-12-18', rows, S, { contributions: [{ syndicator_id: 's1', amount: 7800 }], floatFees: [{ id: 'f', syndicator_id: 's1', amount: 20, status: 'approved' }] })[0];
  assert.deepEqual([p.available, p.floatFee, p.contributionDue, p.withheld, p.net], [500, 20, 200, 200, 280]);
  // next week a returned payment drops cumulative net to 450: 50 owed back, nothing withheld again
  p = payoutsFor('2026-12-25', [{ ...rows[0], net: 450 }], S, { contributions: [{ syndicator_id: 's1', amount: 7800 }], payouts: [{ syndicator_id: 's1', week_ending: '2026-12-18', net: 280, float_fee: 20, withheld: 200 }] })[0];
  assert.deepEqual([p.available, p.contributionDue, p.withheld, p.net], [-50, 0, 0, -50]);
  assert.equal(suggestFloat(13000, 0.12), 30);
});
