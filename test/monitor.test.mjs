import test from 'node:test';
import assert from 'node:assert/strict';
import { monitor } from '../lib/monitor.mjs';

const deal = (id, payments, c = {}, changes = []) => ({ a: { id, dealId: id, name: id, product: 'mca', status: 'active', payments, changes, payFreq: 'daily' },
  c: { payoff: 1000, pastDue: 0, dpd: 0, weeklyNow: 100, ...c } });
const ret = (d, code) => ({ status: 'returned', retDate: d, date: d, retCode: code });

test('bank monitor ranks deals by risk', () => {
  const { rows, counts } = monitor([
    deal('ok', [{ status: 'cleared', date: '2026-12-10' }]),
    deal('one', [ret('2026-12-10', 'R01')]),
    deal('two', [ret('2026-12-10', 'R01'), ret('2026-12-14', 'R01')]),
    deal('closed', [ret('2026-12-15', 'R02 Account Closed')]),
    deal('old', [ret('2026-10-01', 'R01')]),
    deal('mod', [], {}, [{ kind: 'skip', start: '2026-12-21', end: '2026-12-21' }]),
    deal('paid', [ret('2026-12-10', 'R01')], { payoff: 0 }),
  ], '2026-12-18');
  assert.deepEqual(counts, { look: 2, watch: 2, ok: 2 });
  assert.deepEqual(rows.map((r) => r.id).slice(0, 2), ['two', 'closed']);
  assert.match(rows.find((r) => r.id === 'closed').why[0], /R02/);
  assert.equal(rows.find((r) => r.id === 'one').nsf, 1);
  assert.equal(rows.find((r) => r.id === 'one').perWeek, 500);
  assert.ok(!rows.some((r) => r.id === 'paid'));
});
