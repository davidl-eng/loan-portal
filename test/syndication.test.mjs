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
