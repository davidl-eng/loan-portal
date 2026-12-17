import test from 'node:test';
import assert from 'node:assert/strict';
import { compute } from '../lib/engine.mjs';
import { syndicationRows, totalsBy, brokerLedger } from '../lib/syndication.mjs';

test('syndicator shares, commission funded upfront, net of fee and trailing', () => {
  const a = { id: 'A', dealId: 'LOC-1', name: 'X', mode: 'loan', limit: 100000, payDay: 1, nsfFee: 35, brokers: [{ id: 'db1', brokerId: 'B', drawId: null, up: null, tr: null }],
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

import { isPayWeek, partnerGl } from '../lib/syndication.mjs';
test('fixed-rate investor paid monthly, and partner ledger balances', () => {
  assert.equal(isPayWeek('2026-12-04', 'monthly'), true); // Nov 30 inside the week
  assert.equal(isPayWeek('2026-12-11', 'monthly'), false);
  assert.equal(isPayWeek('2027-01-01', 'quarterly'), true);
  const S = [{ id: 'i1', name: 'Investor', return_type: 'fixed_rate', return_rate: 0.12, pay_freq: 'monthly', mgmt_fee_pct: 0.01 }];
  const p = payoutsFor('2026-12-04', [], S, { contributions: [{ syndicator_id: 'i1', amount: 100000, pay_date: '2026-10-01', kind: 'capital' }] })[0];
  assert.deepEqual([p.interest, p.mgmtFee, p.net], [1000, 83.33, 916.67]);
  const gl = partnerGl({ synds: S, contributions: [{ syndicator_id: 'i1', amount: 100000, pay_date: '2026-10-01' }],
    payouts: [{ syndicator_id: 'i1', status: 'paid', basis: 'fixed_rate', paid_date: '2026-12-04', interest: 1000, mgmt_fee: 83.33, net: 916.67 },
      { syndicator_id: 'i1', status: 'paid', basis: 'deal_share', paid_date: '2026-12-11', prin_share: 300, fin_share: 200, fee: 10, trailing_comm: 5, float_fee: 20, mgmt_fee: 0, withheld: 100, carry: -15, net: 350 }],
    brokerPayments: [{ broker_id: 'b', kind: 'upfront', status: 'done', amount: 2400, pay_date: '2026-11-02' }] });
  const dr = gl.reduce((s, l) => s + l[6], 0), cr = gl.reduce((s, l) => s + l[7], 0);
  assert.equal(Math.round(dr * 100), Math.round(cr * 100));
});

test('partner GL entries balance (debits = credits) for each entry type', async () => {
  const { partnerGl } = await import('../lib/syndication.mjs');
  const L = partnerGl({ synds: [{ id: 's1', name: 'Syn A', funding_account_id: 'f1' }], brokers: [{ id: 'b1', name: 'Brk' }], funding: [{ id: 'f1', name: 'Capital', gl_code: '1010' }],
    contributions: [{ syndicator_id: 's1', amount: 10000, pay_date: '2026-12-01', kind: 'capital', funding_account_id: 'f1' }, { syndicator_id: 's1', amount: 1000, pay_date: '2026-12-10', kind: 'return_of_capital' }],
    commissionShares: [{ date: '2026-12-02', who: 'Syn A', amount: 300 }],
    payouts: [{ syndicator_id: 's1', status: 'paid', paid_date: '2026-12-12', basis: 'deal_share', prin_share: 800, fin_share: 300, carry: -20, fee: 22, trailing_comm: 11, float_fee: 5, mgmt_fee: 7, withheld: 100, net: 935 },
      { syndicator_id: 's1', status: 'paid', paid_date: '2026-12-19', basis: 'fixed_rate', interest: 100, mgmt_fee: 10, net: 90 }],
    brokerPayments: [{ broker_id: 'b1', kind: 'upfront', status: 'done', amount: 2400, pay_date: '2026-12-02' }, { broker_id: 'b1', kind: 'chargeback', status: 'approved', amount: 500, pay_date: '2026-12-20' }] });
  const by = {}; for (const l of L) { const k = l[0] + l[2]; by[k] = (by[k] || 0) + l[6] - l[7]; }
  for (const [k, v] of Object.entries(by)) assert.ok(Math.abs(v) < 0.005, k + ' out by ' + v);
  assert.ok(L.some((l) => l[4] === '1010' && l[6] === 10000));
  assert.ok(L.some((l) => l[4] === '4310' && l[7] === 5) && L.some((l) => l[4] === '5300' && l[6] === 100));
});

test('ACH credit file for payouts: credit batch, transaction code 22/32, totals', async () => {
  const { buildFile, readFile } = await import('../lib/nacha.mjs');
  const f = buildFile({ odfiRouting: '021000021', odfiName: 'TEST BANK', immOrigin: '1234567890', originName: 'TRUELINE', fileDate: '2026-12-15', hhmm: '1430', effective: '2026-12-16', addenda: false, startSeq: 5 },
    [{ companyName: 'TRUELINE', companyId: '1234567890', sec: 'CCD', desc: 'SYNDPAYOUT', credit: true, entries: [
      { routing: '021000021', account: '111222333', type: 'checking', amount: 935, name: 'Syn A', indId: 'SYN20261212' },
      { routing: '011000015', account: '999888', type: 'savings', amount: 90.5, name: 'Syn B', indId: 'SYN20261212' }] }]);
  assert.equal(f.bad, false); assert.equal(f.totals.credit, 1025.5); assert.equal(f.totals.debit, 0); assert.equal(f.nextSeq, 7);
  const six = f.lines.filter((l) => l[0] === '6'); assert.equal(six[0].slice(1, 3), '22'); assert.equal(six[1].slice(1, 3), '32');
  assert.equal(f.lines.find((l) => l[0] === '5').slice(1, 4), '220');
  assert.equal(readFile(f.text).errors.length, 0);
});

test('several brokers: whole line plus one draw, and a draw rate overriding the line rate', () => {
  const B = [{ id: 'B1', name: 'One', upfront_pct: 0.04, trailing_pct: 0.01 }, { id: 'B2', name: 'Two', upfront_pct: 0.02, trailing_pct: 0 }];
  const a = { id: 'A', dealId: 'LOC-9', name: 'X', mode: 'loan', limit: 500000, payDay: 1, nsfFee: 35,
    draws: [{ id: 'd1', date: '2026-10-05', amount: 100000, rate: 0.5, term: 26, feePct: 0 }, { id: 'd2', date: '2026-11-02', amount: 50000, rate: 0.5, term: 26, feePct: 0 }],
    payments: [], fees: [],
    brokers: [{ id: 'x1', brokerId: 'B1', drawId: null, up: null, tr: null },        // B1 on the whole line at standard rates
              { id: 'x2', brokerId: 'B1', drawId: 'd2', up: 0.03, tr: null },        // ...but 3% on draw 2
              { id: 'x3', brokerId: 'B2', drawId: 'd2', up: null, tr: null }] };     // B2 on draw 2 only
  const c = compute(a, '2026-12-15');
  const { draws } = syndicationRows([{ a, c }], [], [], B, '2026-12-15');
  const d1 = draws.find((x) => x.d.id === 'd1'), d2 = draws.find((x) => x.d.id === 'd2');
  assert.deepEqual(d1.brokers.map((b) => [b.brokerId, b.comm]), [['B1', 4000]]);
  assert.deepEqual(d2.brokers.map((b) => [b.brokerId, b.comm]).sort(), [['B1', 1500], ['B2', 1000]]);
  assert.equal(d2.comm, 2500);
  const L1 = brokerLedger(draws, [], 'B1'), L2 = brokerLedger(draws, [], 'B2');
  assert.equal(L1.upfrontDue, 5500); assert.equal(L2.upfrontDue, 1000); assert.equal(L2.rows.length, 1);
});

test('investor ledger: share of each collection, fee, payouts and a running balance', async () => {
  const { investorLedger } = await import('../lib/syndication.mjs');
  const a = { id: 'A', dealId: 'LOC-7', name: 'X', mode: 'loan', limit: 500000, payDay: 1, nsfFee: 35, brokers: [],
    draws: [{ id: 'd1', date: '2026-10-05', amount: 100000, rate: 0.5, term: 26, feePct: 0 }],
    payments: [{ id: 'p1', date: '2026-10-12', amount: 5000, status: 'cleared' }, { id: 'p2', date: '2026-10-19', amount: 5000, status: 'returned', clearDate: '2026-10-19', retDate: '2026-10-21', retCode: 'R01' }], fees: [] };
  const parts = [{ account_id: 'A', draw_id: null, syndicator_id: 'S', share_pct: 0.1 }];
  const s = { id: 'S', name: 'Syn', fee_pct: 0.02, shares_comm: true };
  const c = compute(a, '2026-12-15');
  const L = investorLedger(a, c, parts, s, {}, [{ status: 'paid', week_ending: '2026-10-16', paid_date: '2026-10-17', lines: [{ dealId: 'LOC-7', net: 400 }] }], (x) => compute(x, '2026-12-15'));
  assert.equal(L.totals.funded, 10000); assert.equal(L.totals.pctOfLine, 0.1);
  const first = L.tx.find((t) => t.what === 'Payment');
  assert.equal(first.gross, 500); assert.equal(first.fee, 10); assert.equal(first.net, 490);
  assert.ok(L.tx.find((t) => t.what.startsWith('Returned') && t.gross === -500), 'the bounce reverses its share');
  assert.equal(L.totals.withdrawals, 400);
  assert.equal(L.totals.balance, 90);   // 490 net kept, the bounced 490 in and out, less the 400 payout
});

import { payWeek, payoutByDeal } from '../lib/syndication.mjs';
test('pay week: Wednesday pay day, collections through the Friday before', () => {
  assert.deepEqual(payWeek('2026-12-17'), { pay: '2026-12-23', weekEnding: '2026-12-18' }); // Thursday -> next Wednesday
  assert.deepEqual(payWeek('2026-12-23'), { pay: '2026-12-23', weekEnding: '2026-12-18' }); // Wednesday stays
});
test('payout by deal: period net per deal', () => {
  const now = [{ syndicatorId: 'S', accountId: 'a', dealId: 'LOC-1', name: 'A', gross: 300, fee: 30, trailing: 0, net: 270 },
    { syndicatorId: 'S', accountId: 'b', dealId: 'LOC-2', name: 'B', gross: 100, fee: 10, trailing: 0, net: 90 },
    { syndicatorId: 'X', accountId: 'a', dealId: 'LOC-1', name: 'A', gross: 999, fee: 0, trailing: 0, net: 999 }];
  const before = [{ syndicatorId: 'S', accountId: 'a', dealId: 'LOC-1', name: 'A', gross: 200, fee: 20, trailing: 0, net: 180 },
    { syndicatorId: 'S', accountId: 'b', dealId: 'LOC-2', name: 'B', gross: 100, fee: 10, trailing: 0, net: 90 }];
  const r = payoutByDeal(now, before, 'S');
  assert.equal(r.length, 1); assert.equal(r[0].dealId, 'LOC-1'); assert.equal(r[0].net, 90);
});

test('broker paid on the line amount: once, with the first draw', () => {
  const a = { id: 'acc', dealId: 'LOC-9', name: 'X', limit: 300000, payments: [], draws: [{ id: 'd2', date: '2026-11-10', amount: 100000 }, { id: 'd1', date: '2026-11-09', amount: 30000 }],
    brokers: [{ id: 'r', brokerId: 'O', drawId: null, up: 0.01, tr: null, onLimit: true }] };
  const c = { perDraw: { d1: { total: 0, remaining: 0 }, d2: { total: 0, remaining: 0 } }, alloc: {} };
  const { draws } = syndicationRows([{ a, c }], [], [], [{ id: 'O', upfront_pct: 0 }]);
  const by = Object.fromEntries(draws.map((x) => [x.d.id, x.comm]));
  assert.equal(by.d1, 3000); assert.equal(by.d2, 0);
});
